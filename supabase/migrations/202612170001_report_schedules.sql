-- Flowbase: scheduled reports by email.
--
-- One schedule per workspace, set by owners and admins on the Reports page:
-- weekly or monthly, which day and hour (in the workspace's time zone), which team members get it,
-- and what it includes. Each person can still turn the emails off for themselves
-- (Settings > Notifications > Scheduled reports, stored as profiles.weekly_digest).
--
-- Emails are sent by the server (app/api/campaigns/run-due, every 30 minutes) through Resend.
-- Safe to run more than once.

create table if not exists public.report_schedules (
  workspace_id  uuid primary key references public.workspaces(id) on delete cascade,
  enabled       boolean not null default false,
  frequency     text not null default 'weekly' check (frequency in ('weekly', 'monthly')),
  weekday       smallint not null default 1 check (weekday between 1 and 7),      -- 1 = Monday
  month_day     smallint not null default 1 check (month_day between 1 and 28),
  send_hour     smallint not null default 8 check (send_hour between 0 and 23),   -- workspace time zone
  recipients    uuid[] not null default '{}',                                       -- workspace member ids
  include       jsonb not null default '{"sales": true, "payments": true, "tasks": true}'::jsonb,
  next_run_at   timestamptz,
  last_sent_at  timestamptz,
  last_error    text,
  updated_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists report_schedules_due_idx on public.report_schedules (next_run_at) where enabled;

drop trigger if exists report_schedules_updated_at on public.report_schedules;
create trigger report_schedules_updated_at before update on public.report_schedules
  for each row execute function private.set_updated_at();

alter table public.report_schedules enable row level security;

drop policy if exists "report schedules: members read" on public.report_schedules;
create policy "report schedules: members read" on public.report_schedules
  for select to authenticated using (private.is_member(workspace_id));

drop policy if exists "report schedules: admins insert" on public.report_schedules;
create policy "report schedules: admins insert" on public.report_schedules
  for insert to authenticated with check (private.is_admin(workspace_id));

drop policy if exists "report schedules: admins update" on public.report_schedules;
create policy "report schedules: admins update" on public.report_schedules
  for update to authenticated using (private.is_admin(workspace_id)) with check (private.is_admin(workspace_id));

drop policy if exists "report schedules: admins delete" on public.report_schedules;
create policy "report schedules: admins delete" on public.report_schedules
  for delete to authenticated using (private.is_admin(workspace_id));

grant select, insert, update, delete on public.report_schedules to authenticated;

comment on column public.profiles.weekly_digest is 'When false, this person gets no scheduled report emails from any workspace.';
