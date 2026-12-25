-- Flowbase: new prices, yearly plans, 14-day free trial and Plug AI allowances.
-- Run after 202612170002_plans.sql. Safe to run more than once.
--
--   Solo      free, 1 person, 100 clients
--   Team      ₦15,000 a month, or ₦150,000 a year (12 months for the price of 10)
--   Business  ₦45,000 a month, or ₦450,000 a year
--   Enterprise agreed per customer
--
-- Team and Business come with one 14-day free trial per workspace. When a trial ends
-- without payment the workspace goes back to Solo straight away (no grace period).
-- A paid plan that isn't renewed keeps working for 7 days after its paid-until date.
--
-- After a transfer arrives, PlugNet switches the workspace over from the SQL editor:
--   select public.admin_set_workspace_plan('<workspace id>', 'team', 1, 0);   -- monthly
--   select public.admin_set_workspace_plan('<workspace id>', 'team', 12, 0);  -- yearly (paid for 10)

-- ---------------------------------------------------------------- plan prices
alter table public.flowbase_plans add column if not exists yearly_price_kobo bigint;          -- 12 months; null = no yearly price
alter table public.flowbase_plans add column if not exists trial_days integer not null default 0;

update public.flowbase_plans set price_kobo = 0, yearly_price_kobo = null, trial_days = 0,
  features = features || '{"plug_ai_daily": 20, "plug_ai_topups": true}'::jsonb where code = 'solo';
update public.flowbase_plans set price_kobo = 1500000, yearly_price_kobo = 15000000, trial_days = 14,
  features = features || '{"plug_ai_daily": 100, "plug_ai_topups": true}'::jsonb where code = 'team';
update public.flowbase_plans set price_kobo = 4500000, yearly_price_kobo = 45000000, trial_days = 14,
  features = features || '{"plug_ai_daily": 300, "plug_ai_topups": true}'::jsonb where code = 'business';
update public.flowbase_plans set price_kobo = null, yearly_price_kobo = null, trial_days = 0,
  features = features || '{"plug_ai_daily": null, "plug_ai_topups": true}'::jsonb where code = 'enterprise';

-- ---------------------------------------------------------------- each workspace: trial and billing cycle
alter table public.workspace_plans add column if not exists on_trial boolean not null default false;
alter table public.workspace_plans add column if not exists trial_used boolean not null default false;
alter table public.workspace_plans add column if not exists requested_cycle text;
alter table public.workspace_plans drop constraint if exists workspace_plans_requested_cycle_check;
alter table public.workspace_plans add constraint workspace_plans_requested_cycle_check check (requested_cycle is null or requested_cycle in ('monthly', 'yearly'));

-- The plan a workspace is on now. A trial that has ended falls back to Solo at once;
-- a paid plan falls back 7 days after its paid-until date.
create or replace function private.effective_plan(ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when wp.plan_code is null then 'solo'
    when wp.plan_code in ('team', 'business') and wp.on_trial and wp.paid_until is not null and wp.paid_until < now() then 'solo'
    when wp.plan_code in ('team', 'business') and wp.paid_until is not null and wp.paid_until < now() - interval '7 days' then 'solo'
    else wp.plan_code end
  from (select 1) one left join public.workspace_plans wp on wp.workspace_id = ws
$$;

/** Everything the Billing page needs. */
create or replace function public.workspace_billing(ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare wp public.workspace_plans; eff text; s public.flowbase_settings;
begin
  if not private.is_member(ws) then raise exception 'Not a member of this workspace' using errcode = '42501'; end if;
  select * into wp from public.workspace_plans where workspace_id = ws;
  select * into s from public.flowbase_settings where id;
  eff := private.effective_plan(ws);
  return jsonb_build_object(
    'plan', coalesce(wp.plan_code, 'solo'), 'effective_plan', eff, 'extra_people', coalesce(wp.extra_people, 0),
    'paid_until', wp.paid_until, 'requested_plan', wp.requested_plan, 'requested_at', wp.requested_at,
    'requested_cycle', wp.requested_cycle, 'on_trial', coalesce(wp.on_trial, false), 'trial_used', coalesce(wp.trial_used, false),
    'enforced', coalesce(s.billing_enforced, false), 'payment_details', s.payment_details, 'contact', coalesce(s.contact, ''),
    'people_used', private.people_used(ws), 'people_allowed', private.people_allowed(ws),
    'clients_used', private.clients_used(ws), 'clients_allowed', (select max_clients from public.flowbase_plans where code = eff),
    'plans', (select jsonb_agg(to_jsonb(p) order by p.sort_order) from public.flowbase_plans p));
end $$;
revoke all on function public.workspace_billing(uuid) from public, anon;
grant execute on function public.workspace_billing(uuid) to authenticated;

/** Owner starts the one free trial of Team or Business. No payment needed. */
create or replace function public.start_plan_trial(ws uuid, p_plan text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_days integer; wp public.workspace_plans;
begin
  if not exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = 'owner' and m.status = 'active') then
    raise exception 'Only the workspace owner can change the plan' using errcode = '42501';
  end if;
  select trial_days into v_days from public.flowbase_plans where code = p_plan;
  if coalesce(v_days, 0) <= 0 then raise exception 'This plan has no free trial' using errcode = '22023'; end if;
  insert into public.workspace_plans (workspace_id) values (ws) on conflict (workspace_id) do nothing;
  select * into wp from public.workspace_plans where workspace_id = ws for update;
  if wp.trial_used then raise exception 'This workspace has already used its free trial' using errcode = '23514'; end if;
  if private.effective_plan(ws) <> 'solo' then raise exception 'Trials are for workspaces on Solo' using errcode = '23514'; end if;
  update public.workspace_plans set plan_code = p_plan, paid_until = now() + make_interval(days => v_days), on_trial = true, trial_used = true,
    extra_people = 0, requested_plan = null, requested_at = null, requested_by = null, requested_cycle = null, updated_at = now()
  where workspace_id = ws;
  return public.workspace_billing(ws);
end $$;
revoke all on function public.start_plan_trial(uuid, text) from public, anon;
grant execute on function public.start_plan_trial(uuid, text) to authenticated;

/** Owner asks for a paid plan, monthly or yearly. PlugNet switches it over after payment. */
create or replace function public.request_plan_cycle(ws uuid, p_plan text, p_cycle text default 'monthly') returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_cycle not in ('monthly', 'yearly') then raise exception 'Choose monthly or yearly' using errcode = '22023'; end if;
  if p_cycle = 'yearly' and not exists (select 1 from public.flowbase_plans where code = p_plan and yearly_price_kobo is not null) then
    raise exception 'This plan has no yearly price' using errcode = '22023';
  end if;
  perform public.request_plan(ws, p_plan);
  update public.workspace_plans set requested_cycle = case when p_plan in ('solo', 'enterprise') then null else p_cycle end where workspace_id = ws;
  return public.workspace_billing(ws);
end $$;
revoke all on function public.request_plan_cycle(uuid, text, text) from public, anon;
grant execute on function public.request_plan_cycle(uuid, text, text) to authenticated;

create or replace function public.cancel_plan_request(ws uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = 'owner' and m.status = 'active') then
    raise exception 'Only the workspace owner can change the plan' using errcode = '42501';
  end if;
  update public.workspace_plans set requested_plan = null, requested_at = null, requested_by = null, requested_cycle = null, updated_at = now() where workspace_id = ws;
  return public.workspace_billing(ws);
end $$;
revoke all on function public.cancel_plan_request(uuid) from public, anon;
grant execute on function public.cancel_plan_request(uuid) to authenticated;

/** For PlugNet only (SQL editor): put a workspace on a plan after payment. 12 months = yearly. */
create or replace function public.admin_set_workspace_plan(p_workspace uuid, p_plan text, p_months integer default 1, p_extra_people integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then raise exception 'Only PlugNet can do this' using errcode = '42501'; end if;
  insert into public.workspace_plans (workspace_id) values (p_workspace) on conflict (workspace_id) do nothing;
  update public.workspace_plans set plan_code = p_plan, extra_people = greatest(0, coalesce(p_extra_people, 0)),
    paid_until = case when p_plan in ('team', 'business') then greatest(coalesce(paid_until, now()), now()) + make_interval(months => greatest(1, coalesce(p_months, 1))) else null end,
    on_trial = false, requested_plan = null, requested_at = null, requested_by = null, requested_cycle = null, updated_at = now()
  where workspace_id = p_workspace;
  return (select to_jsonb(wp) from public.workspace_plans wp where wp.workspace_id = p_workspace);
end $$;
revoke all on function public.admin_set_workspace_plan(uuid, text, integer, integer) from public, anon, authenticated;
