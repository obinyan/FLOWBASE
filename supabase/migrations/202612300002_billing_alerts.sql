-- Flowbase: trial and renewal alerts.
-- Run after 202612240001_pricing.sql and 202612300001_push_reminders.sql. Safe to run more than once.
--
-- Workspace owners get a notification (in the app, and on their phone or computer if they turned that on):
--   * 3 days before a free trial ends, on its last day, and when it has ended
--   * 5 days before a paid plan's paid-until date, and when it has passed
-- PlugNet gets an email (to flowbase_settings.contact) when an owner starts a trial, asks for a paid plan,
-- or a trial is 3 days from ending. The email includes the SQL line to switch the workspace over after payment.
-- The scheduled job (/api/campaigns/run-due, every 30 minutes) runs this and sends the emails.

-- ---------------------------------------------------------------- what PlugNet is told about
create table if not exists public.billing_events (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind         text not null check (kind in ('trial_started', 'plan_requested', 'trial_ending')),
  plan_code    text,
  cycle        text,
  event_key    text not null unique,
  created_at   timestamptz not null default now(),
  emailed_at   timestamptz
);
create index if not exists billing_events_to_email on public.billing_events (created_at) where emailed_at is null;
alter table public.billing_events enable row level security;
-- no policies: only the server (service role) reads or writes these
revoke all on public.billing_events from anon, authenticated;

create or replace function private.billing_event_on_plan_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.on_trial and not coalesce(old.on_trial, false) then
    insert into public.billing_events (workspace_id, kind, plan_code, event_key)
    values (new.workspace_id, 'trial_started', new.plan_code, 'trial_started:' || new.workspace_id || ':' || coalesce(new.paid_until::text, ''))
    on conflict (event_key) do nothing;
  end if;
  if new.requested_plan is not null and new.requested_plan <> 'solo'
     and (new.requested_plan is distinct from old.requested_plan or new.requested_at is distinct from old.requested_at) then
    insert into public.billing_events (workspace_id, kind, plan_code, cycle, event_key)
    values (new.workspace_id, 'plan_requested', new.requested_plan, new.requested_cycle,
            'plan_requested:' || new.workspace_id || ':' || coalesce(new.requested_at::text, now()::text))
    on conflict (event_key) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists billing_event_on_plan_change on public.workspace_plans;
create trigger billing_event_on_plan_change after update on public.workspace_plans
  for each row execute function private.billing_event_on_plan_change();

-- request_plan_cycle sets the cycle just after request_plan; keep the event's cycle in step.
create or replace function private.billing_event_cycle() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.requested_cycle is distinct from old.requested_cycle and new.requested_plan is not null then
    update public.billing_events set cycle = new.requested_cycle
    where workspace_id = new.workspace_id and kind = 'plan_requested' and emailed_at is null;
  end if;
  return new;
end $$;
drop trigger if exists billing_event_cycle on public.workspace_plans;
create trigger billing_event_cycle after update of requested_cycle on public.workspace_plans
  for each row execute function private.billing_event_cycle();

-- ---------------------------------------------------------------- the alert job
create or replace function public.run_billing_alerts()
returns int language plpgsql security definer set search_path = '' as $$
declare v_count int := 0; v_n int;
begin
  with plans as (
    select wp.workspace_id, wp.plan_code, wp.paid_until, wp.on_trial, p.name as plan_name, p.price_kobo,
           m.user_id as owner_id, w.timezone,
           wp.paid_until - now() as left_time
    from public.workspace_plans wp
    join public.flowbase_plans p on p.code = wp.plan_code
    join public.workspaces w on w.id = wp.workspace_id
    join public.workspace_members m on m.workspace_id = wp.workspace_id and m.role = 'owner' and m.status = 'active'
    where wp.plan_code in ('team', 'business') and wp.paid_until is not null
  ), alerts as (
    select pl.*,
      case
        when pl.on_trial and pl.left_time between interval '0' and interval '1 day' then 'trial_last_day'
        when pl.on_trial and pl.left_time between interval '1 day' and interval '3 days' then 'trial_3_days'
        when pl.on_trial and pl.left_time between interval '-2 days' and interval '0' then 'trial_ended'
        when not pl.on_trial and pl.left_time between interval '0' and interval '5 days' then 'renewal_due'
        when not pl.on_trial and pl.left_time between interval '-7 days' and interval '0' then 'renewal_overdue'
      end as alert
    from plans pl
  )
  insert into public.notifications (workspace_id, user_id, type, title, detail, href, payload)
  select a.workspace_id, a.owner_id, 'reminder',
    case a.alert
      when 'trial_3_days' then 'Your ' || a.plan_name || ' trial ends in 3 days'
      when 'trial_last_day' then 'Your ' || a.plan_name || ' trial ends today'
      when 'trial_ended' then 'Your ' || a.plan_name || ' trial has ended'
      when 'renewal_due' then 'Your ' || a.plan_name || ' plan renews on ' || to_char(a.paid_until at time zone a.timezone, 'DD Mon')
      when 'renewal_overdue' then 'Your ' || a.plan_name || ' payment is due'
    end,
    case a.alert
      when 'trial_ended' then 'This workspace is back on Solo. Pay for ' || a.plan_name || ' any time in Settings → Billing to switch it back on.'
      when 'renewal_overdue' then 'It keeps working for 7 days after ' || to_char(a.paid_until at time zone a.timezone, 'DD Mon') || ', then goes back to Solo. Pay in Settings → Billing.'
      else 'Keep ' || a.plan_name || ' for ₦' || to_char(a.price_kobo / 100, 'FM999,999,999') || ' a month. Payment details are in Settings → Billing.'
    end,
    '/settings#billing',
    jsonb_build_object('kind', 'billing', 'reminder_key', a.alert || ':' || a.workspace_id || ':' || (a.paid_until::date))
  from alerts a
  where a.alert is not null
  on conflict do nothing;
  get diagnostics v_n = row_count; v_count := v_count + v_n;

  -- tell PlugNet 3 days before a trial ends, so there's time to follow up personally
  insert into public.billing_events (workspace_id, kind, plan_code, event_key)
  select wp.workspace_id, 'trial_ending', wp.plan_code, 'trial_ending:' || wp.workspace_id
  from public.workspace_plans wp
  where wp.on_trial and wp.plan_code in ('team', 'business') and wp.paid_until between now() and now() + interval '3 days'
  on conflict (event_key) do nothing;
  get diagnostics v_n = row_count; v_count := v_count + v_n;

  return v_count;
end $$;
revoke all on function public.run_billing_alerts() from public, anon, authenticated;
grant execute on function public.run_billing_alerts() to service_role;

-- What the email to PlugNet lists. Only the server calls this.
create or replace function public.pending_billing_events()
returns table (id uuid, workspace_id uuid, workspace_name text, kind text, plan_name text, plan_code text, cycle text,
               price_kobo bigint, yearly_price_kobo bigint, paid_until timestamptz, owner_name text, owner_email text,
               owner_phone text, people int, leads int, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id, e.workspace_id, w.name, e.kind, p.name, e.plan_code, e.cycle, p.price_kobo, p.yearly_price_kobo, wp.paid_until,
         nullif(trim(concat_ws(' ', pr.first_name, pr.last_name)), ''), pr.email, pr.phone,
         (select count(*) from public.workspace_members m where m.workspace_id = e.workspace_id and m.status = 'active')::int,
         (select count(*) from public.leads l where l.workspace_id = e.workspace_id)::int,
         e.created_at
  from public.billing_events e
  join public.workspaces w on w.id = e.workspace_id
  left join public.flowbase_plans p on p.code = e.plan_code
  left join public.workspace_plans wp on wp.workspace_id = e.workspace_id
  left join public.workspace_members om on om.workspace_id = e.workspace_id and om.role = 'owner' and om.status = 'active'
  left join public.profiles pr on pr.id = om.user_id
  where e.emailed_at is null
  order by e.created_at
  limit 50
$$;
revoke all on function public.pending_billing_events() from public, anon, authenticated;
grant execute on function public.pending_billing_events() to service_role;
grant select, update on public.billing_events to service_role;
