-- Notifications that reach people outside Flowbase (phone and computer), plus time-based reminders.
-- Safe to run again.
--
--   push_subscriptions   one row per device that allowed notifications (the browser's push address)
--   profiles             reminders_enabled (on by default) and reminder_hour (morning summary, 8 by default)
--   notifications        pushed_at: when it was sent to the person's devices
--   run_due_reminders()  creates reminder notifications; the scheduled job calls it every 30 minutes:
--                          * a morning summary: follow-ups due, tasks due today and overdue
--                          * "task due now" at a task's due time (tasks with a time set)
--                          * "starting soon" about 30 minutes before a calendar event
-- Reminders appear in the bell inside Flowbase, and the scheduled job then pushes every new
-- notification (reminders and the existing ones: assignments, automations, requests) to the person's devices.

create schema if not exists private;

-- ---------------------------------------------------------------- settings and devices
alter table public.profiles add column if not exists reminders_enabled boolean not null default true;
alter table public.profiles add column if not exists reminder_hour int not null default 8;
do $$ begin
  alter table public.profiles add constraint profiles_reminder_hour_range check (reminder_hour between 5 and 12);
exception when duplicate_object then null; end $$;
grant update (reminders_enabled, reminder_hour) on public.profiles to authenticated;

create table if not exists public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  endpoint     text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh       text not null check (char_length(p256dh) <= 200),
  auth         text not null check (char_length(auth) <= 100),
  device       text check (device is null or char_length(device) <= 120),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  failures     int not null default 0
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);

alter table public.notifications add column if not exists pushed_at timestamptz;
-- Don't push anything created before this feature existed.
update public.notifications set pushed_at = coalesce(pushed_at, created_at) where pushed_at is null and created_at < now();
create index if not exists notifications_to_push on public.notifications (created_at) where pushed_at is null;
-- One reminder per thing per person (the reminder job can run many times a day).
create unique index if not exists notifications_reminder_once
  on public.notifications (user_id, (payload->>'reminder_key')) where type = 'reminder';

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
drop policy if exists "push: own devices" on public.push_subscriptions;
create policy "push: own devices" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "push: remove own devices" on public.push_subscriptions;
create policy "push: remove own devices" on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

-- Saves this device for the signed-in person. If the same browser was used by someone else before, it moves to this person.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_device text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid := (select auth.uid()); v_id uuid;
begin
  if v_user is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, device)
  values (v_user, p_endpoint, p_p256dh, p_auth, left(p_device, 120))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        device = excluded.device, failures = 0, created_at = now()
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = (select auth.uid());
$$;

revoke all on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text) to authenticated;

-- ---------------------------------------------------------------- the reminder job
create or replace function public.run_due_reminders()
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_count int := 0; v_n int;
begin
  -- 1. Morning summary, once a day per person per workspace, at their reminder hour (workspace time zone).
  with members as (
    select m.workspace_id, m.user_id, w.timezone, p.reminder_hour,
           (now() at time zone w.timezone)::date as today
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    join public.profiles p on p.id = m.user_id
    where m.status = 'active' and p.reminders_enabled
      and extract(hour from (now() at time zone w.timezone)) >= p.reminder_hour
  ), counts as (
    select mb.*,
      (select count(*) from public.leads l where l.workspace_id = mb.workspace_id and l.record_type = 'lead'
         and l.follow_up_date <= mb.today and coalesce(l.owner_id, l.created_by) = mb.user_id) as follow_ups,
      (select count(*) from public.tasks t where t.workspace_id = mb.workspace_id and t.completed_at is null
         and t.due_date = mb.today and coalesce(t.owner_id, t.created_by) = mb.user_id) as due_today,
      (select count(*) from public.tasks t where t.workspace_id = mb.workspace_id and t.completed_at is null
         and t.due_date < mb.today and coalesce(t.owner_id, t.created_by) = mb.user_id) as overdue
    from members mb
  )
  insert into public.notifications (workspace_id, user_id, type, title, detail, href, payload)
  select c.workspace_id, c.user_id, 'reminder', 'Today in Flowbase',
         concat_ws(', ',
           case when c.follow_ups > 0 then c.follow_ups || ' follow-up' || case when c.follow_ups = 1 then '' else 's' end || ' due' end,
           case when c.due_today > 0 then c.due_today || ' task' || case when c.due_today = 1 then '' else 's' end || ' due today' end,
           case when c.overdue > 0 then c.overdue || ' overdue' end),
         '/dashboard#today',
         jsonb_build_object('kind', 'summary', 'reminder_key', 'summary:' || c.workspace_id || ':' || c.today)
  from counts c
  where c.follow_ups + c.due_today + c.overdue > 0
  on conflict do nothing;
  get diagnostics v_n = row_count; v_count := v_count + v_n;

  -- 2. Task due now: tasks with a time, from their due time until 2 hours after.
  insert into public.notifications (workspace_id, user_id, type, title, detail, href, payload)
  select t.workspace_id, coalesce(t.owner_id, t.created_by), 'reminder', 'Task due now', t.title, '/tasks',
         jsonb_build_object('kind', 'task', 'task_id', t.id,
                            'reminder_key', 'task:' || t.id || ':' || t.due_date || ' ' || t.due_time)
  from public.tasks t
  join public.workspaces w on w.id = t.workspace_id
  join public.profiles p on p.id = coalesce(t.owner_id, t.created_by)
  where t.completed_at is null and t.due_date is not null and t.due_time is not null and p.reminders_enabled
    and ((t.due_date + t.due_time) at time zone w.timezone) between now() - interval '2 hours' and now()
  on conflict do nothing;
  get diagnostics v_n = row_count; v_count := v_count + v_n;

  -- 3. Calendar events starting in the next 40 minutes (the job runs every 30).
  insert into public.notifications (workspace_id, user_id, type, title, detail, href, payload)
  select e.workspace_id, coalesce(e.owner_id, e.created_by), 'reminder',
         'Starting at ' || to_char(e.starts_at at time zone w.timezone, 'HH24:MI'), e.title, '/calendar',
         jsonb_build_object('kind', 'event', 'event_id', e.id, 'reminder_key', 'event:' || e.id || ':' || e.starts_at)
  from public.calendar_events e
  join public.workspaces w on w.id = e.workspace_id
  join public.profiles p on p.id = coalesce(e.owner_id, e.created_by)
  where e.starts_at between now() and now() + interval '40 minutes' and p.reminders_enabled
  on conflict do nothing;
  get diagnostics v_n = row_count; v_count := v_count + v_n;

  return v_count;
end
$$;

revoke all on function public.run_due_reminders() from public, anon, authenticated;
grant execute on function public.run_due_reminders() to service_role;
