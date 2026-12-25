-- Flowbase: plans and limits (Solo free, Team, Business, Enterprise) and the Billing page.
-- Prices, yearly plans and the free trial are set in 202612240001_pricing.sql (run it after this file).
--
-- Payment is switched off for now. Nothing is blocked until PlugNet turns billing on:
--   update public.flowbase_settings set billing_enforced = true;
-- Until then every workspace can use everything, and the Billing page shows each
-- workspace its plan and usage.
--
-- Choosing a paid plan on the Billing page records a request. PlugNet confirms it
-- (after payment by transfer) from the SQL editor:
--   select public.admin_set_workspace_plan('<workspace id>', 'team', 1, 0);  -- plan, months, extra people
--
-- Safe to run more than once.

-- ---------------------------------------------------------------- plans
create table if not exists public.flowbase_plans (
  code              text primary key check (code in ('solo', 'team', 'business', 'enterprise')),
  name              text not null,
  price_kobo        bigint,             -- per month in naira kobo; null = agreed per customer
  included_people   integer,            -- people included in the price
  extra_person_kobo bigint,             -- per extra person per month
  max_people        integer,            -- null = unlimited
  max_clients       integer,            -- client and business records; null = unlimited
  features          jsonb not null default '{}'::jsonb,
  sort_order        integer not null default 0
);

insert into public.flowbase_plans (code, name, price_kobo, included_people, extra_person_kobo, max_people, max_clients, features, sort_order) values
  ('solo', 'Solo', 0, 1, null, 1, 100,
    '{"assign": false, "team_board": false, "roles": "none", "scheduled_reports": false, "campaign_channels": [], "whatsapp_send": false, "support": "Help centre", "plug_ai_daily": 20, "plug_ai_topups": true}', 1),
  ('team', 'Team', 1500000, 5, 200000, 15, null,
    '{"assign": true, "team_board": true, "roles": "basic", "scheduled_reports": false, "campaign_channels": ["email"], "whatsapp_send": false, "support": "Email", "plug_ai_daily": 100, "plug_ai_topups": true}', 2),
  ('business', 'Business', 4500000, 15, 180000, 100, null,
    '{"assign": true, "team_board": true, "roles": "full", "scheduled_reports": true, "campaign_channels": ["email", "sms", "whatsapp"], "whatsapp_send": true, "support": "Priority, 1 business day", "plug_ai_daily": 300, "plug_ai_topups": true}', 3),
  ('enterprise', 'Enterprise', null, null, null, null, null,
    '{"assign": true, "team_board": true, "roles": "full", "scheduled_reports": true, "campaign_channels": ["email", "sms", "whatsapp"], "whatsapp_send": true, "support": "Named contact", "plug_ai_daily": null, "plug_ai_topups": true}', 4)
on conflict (code) do update set name = excluded.name, price_kobo = excluded.price_kobo, included_people = excluded.included_people,
  extra_person_kobo = excluded.extra_person_kobo, max_people = excluded.max_people, max_clients = excluded.max_clients,
  features = excluded.features, sort_order = excluded.sort_order;

alter table public.flowbase_plans enable row level security;
drop policy if exists "flowbase plans: anyone signed in reads" on public.flowbase_plans;
create policy "flowbase plans: anyone signed in reads" on public.flowbase_plans for select to authenticated using (true);
grant select on public.flowbase_plans to authenticated;

-- ---------------------------------------------------------------- platform settings (changed in the SQL editor)
create table if not exists public.flowbase_settings (
  id               boolean primary key default true check (id),
  billing_enforced boolean not null default false,
  payment_details  text,      -- shown on the Billing page, e.g. bank transfer details
  contact          text not null default 'plugnetwebenterprise@gmail.com'
);
insert into public.flowbase_settings (id) values (true) on conflict (id) do nothing;
alter table public.flowbase_settings enable row level security;
drop policy if exists "flowbase settings: anyone signed in reads" on public.flowbase_settings;
create policy "flowbase settings: anyone signed in reads" on public.flowbase_settings for select to authenticated using (true);
grant select on public.flowbase_settings to authenticated;

-- ---------------------------------------------------------------- each workspace's plan
create table if not exists public.workspace_plans (
  workspace_id   uuid primary key references public.workspaces(id) on delete cascade,
  plan_code      text not null default 'solo' references public.flowbase_plans(code),
  extra_people   integer not null default 0 check (extra_people >= 0),
  paid_until     timestamptz,
  requested_plan text references public.flowbase_plans(code),
  requested_at   timestamptz,
  requested_by   uuid references public.profiles(id) on delete set null,
  note           text,
  updated_at     timestamptz not null default now()
);
alter table public.workspace_plans enable row level security;
drop policy if exists "workspace plans: members read" on public.workspace_plans;
create policy "workspace plans: members read" on public.workspace_plans for select to authenticated using (private.is_member(workspace_id));
grant select on public.workspace_plans to authenticated;

insert into public.workspace_plans (workspace_id) select id from public.workspaces on conflict (workspace_id) do nothing;

create or replace function private.workspace_plan_on_create() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_plans (workspace_id) values (new.id) on conflict (workspace_id) do nothing;
  return new;
end $$;
drop trigger if exists workspaces_plan_row on public.workspaces;
create trigger workspaces_plan_row after insert on public.workspaces for each row execute function private.workspace_plan_on_create();

-- ---------------------------------------------------------------- helpers
create or replace function private.billing_enforced() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select billing_enforced from public.flowbase_settings where id), false)
$$;

-- The plan a workspace is on now: a paid plan more than 7 days past its paid-until date falls back to Solo.
create or replace function private.effective_plan(ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when wp.plan_code is null then 'solo'
    when wp.plan_code in ('team', 'business') and wp.paid_until is not null and wp.paid_until < now() - interval '7 days' then 'solo'
    else wp.plan_code end
  from (select 1) one left join public.workspace_plans wp on wp.workspace_id = ws
$$;

create or replace function private.people_allowed(ws uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when p.max_people is null then null
              else least(p.max_people, coalesce(p.included_people, 1) + coalesce(wp.extra_people, 0)) end
  from public.flowbase_plans p left join public.workspace_plans wp on wp.workspace_id = ws
  where p.code = private.effective_plan(ws)
$$;

create or replace function private.people_used(ws uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.workspace_members m where m.workspace_id = ws and m.status = 'active')::int
       + (select count(*) from public.invitations i where i.workspace_id = ws and i.accepted_at is null and i.expires_at > now())::int
$$;

create or replace function private.clients_used(ws uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.leads l where l.workspace_id = ws and l.record_type::text in ('client', 'business') and not coalesce(l.archived, false)
$$;

/** Does the workspace's plan allow this? Always true while billing is not enforced. */
create or replace function public.plan_allows(ws uuid, feature text, detail text default null) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare f jsonb;
begin
  if (select auth.uid()) is not null and not private.is_member(ws) then return false; end if;
  if not private.billing_enforced() then return true; end if;
  select p.features into f from public.flowbase_plans p where p.code = private.effective_plan(ws);
  if feature = 'campaign_channel' then return coalesce(f -> 'campaign_channels' ? detail, false); end if;
  if feature = 'role' then
    return case f ->> 'roles' when 'full' then true when 'basic' then detail in ('owner', 'member') else detail = 'owner' end;
  end if;
  return coalesce((f ->> feature)::boolean, false);
end $$;
revoke all on function public.plan_allows(uuid, text, text) from public, anon;
grant execute on function public.plan_allows(uuid, text, text) to authenticated, service_role;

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
    'enforced', coalesce(s.billing_enforced, false), 'payment_details', s.payment_details, 'contact', coalesce(s.contact, ''),
    'people_used', private.people_used(ws), 'people_allowed', private.people_allowed(ws),
    'clients_used', private.clients_used(ws), 'clients_allowed', (select max_clients from public.flowbase_plans where code = eff),
    'plans', (select jsonb_agg(to_jsonb(p) order by p.sort_order) from public.flowbase_plans p));
end $$;
revoke all on function public.workspace_billing(uuid) from public, anon;
grant execute on function public.workspace_billing(uuid) to authenticated;

/** Owner asks for a plan. Solo takes effect at once (if the workspace fits); paid plans wait for PlugNet. */
create or replace function public.request_plan(ws uuid, p_plan text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role text;
begin
  select m.role::text into v_role from public.workspace_members m where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.status = 'active';
  if v_role is distinct from 'owner' then raise exception 'Only the workspace owner can change the plan' using errcode = '42501'; end if;
  if not exists (select 1 from public.flowbase_plans where code = p_plan) then raise exception 'Unknown plan' using errcode = '22023'; end if;
  insert into public.workspace_plans (workspace_id) values (ws) on conflict (workspace_id) do nothing;
  if p_plan = 'solo' then
    if private.people_used(ws) > 1 then raise exception 'Solo is for one person. Remove other team members and pending invites first.' using errcode = '23514'; end if;
    if private.clients_used(ws) > 100 then raise exception 'Solo allows 100 clients and businesses. Archive some first.' using errcode = '23514'; end if;
    update public.workspace_plans set plan_code = 'solo', paid_until = null, extra_people = 0, requested_plan = null, requested_at = null, requested_by = null, updated_at = now() where workspace_id = ws;
  else
    update public.workspace_plans set requested_plan = p_plan, requested_at = now(), requested_by = (select auth.uid()), updated_at = now() where workspace_id = ws;
  end if;
  return public.workspace_billing(ws);
end $$;
revoke all on function public.request_plan(uuid, text) from public, anon;
grant execute on function public.request_plan(uuid, text) to authenticated;

create or replace function public.cancel_plan_request(ws uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.role = 'owner' and m.status = 'active') then
    raise exception 'Only the workspace owner can change the plan' using errcode = '42501';
  end if;
  update public.workspace_plans set requested_plan = null, requested_at = null, requested_by = null, updated_at = now() where workspace_id = ws;
  return public.workspace_billing(ws);
end $$;
revoke all on function public.cancel_plan_request(uuid) from public, anon;
grant execute on function public.cancel_plan_request(uuid) to authenticated;

/** For PlugNet only (SQL editor): put a workspace on a plan after payment. */
create or replace function public.admin_set_workspace_plan(p_workspace uuid, p_plan text, p_months integer default 1, p_extra_people integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null then raise exception 'Only PlugNet can do this' using errcode = '42501'; end if;
  insert into public.workspace_plans (workspace_id) values (p_workspace) on conflict (workspace_id) do nothing;
  update public.workspace_plans set plan_code = p_plan, extra_people = greatest(0, coalesce(p_extra_people, 0)),
    paid_until = case when p_plan in ('team', 'business') then greatest(coalesce(paid_until, now()), now()) + make_interval(months => greatest(1, coalesce(p_months, 1))) else null end,
    requested_plan = null, requested_at = null, requested_by = null, updated_at = now()
  where workspace_id = p_workspace;
  return (select to_jsonb(wp) from public.workspace_plans wp where wp.workspace_id = p_workspace);
end $$;
revoke all on function public.admin_set_workspace_plan(uuid, text, integer, integer) from public, anon, authenticated;

-- ---------------------------------------------------------------- limits (only while billing is enforced)
create or replace function private.plan_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ws uuid := new.workspace_id; allowed integer; used integer; max_c integer; plan_name text;
begin
  if (select auth.uid()) is null or not private.billing_enforced() then return new; end if;
  select name into plan_name from public.flowbase_plans where code = private.effective_plan(ws);

  if tg_table_name = 'invitations' then
    if not public.plan_allows(ws, 'role', new.role::text) then
      raise exception 'The % plan doesn''t include the % role. Upgrade on the Billing page.', plan_name, new.role using errcode = 'P0001';
    end if;
    allowed := private.people_allowed(ws);
    if allowed is not null and private.people_used(ws) + 1 > allowed then
      raise exception 'Your % plan allows % %. Upgrade on the Billing page to add more people.', plan_name, allowed, case when allowed = 1 then 'person' else 'people' end using errcode = 'P0001';
    end if;

  elsif tg_table_name = 'workspace_members' then
    if new.role::text <> 'owner' and (tg_op = 'INSERT' or new.role is distinct from old.role) and not public.plan_allows(ws, 'role', new.role::text) then
      raise exception 'The % plan doesn''t include the % role. Upgrade on the Billing page.', plan_name, new.role using errcode = 'P0001';
    end if;
    if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active') then
      allowed := private.people_allowed(ws);
      used := (select count(*) from public.workspace_members m where m.workspace_id = ws and m.status = 'active' and m.user_id <> new.user_id);
      if allowed is not null and used + 1 > allowed then
        raise exception 'Your % plan allows % %. Upgrade on the Billing page to add more people.', plan_name, allowed, case when allowed = 1 then 'person' else 'people' end using errcode = 'P0001';
      end if;
    end if;

  elsif tg_table_name = 'leads' then
    if new.record_type::text in ('client', 'business') and not coalesce(new.archived, false)
       and (tg_op = 'INSERT' or old.record_type::text not in ('client', 'business') or coalesce(old.archived, false)) then
      select max_clients into max_c from public.flowbase_plans where code = private.effective_plan(ws);
      if max_c is not null and private.clients_used(ws) + 1 > max_c then
        raise exception 'Your % plan allows % clients and businesses. Upgrade on the Billing page, or archive some.', plan_name, max_c using errcode = 'P0001';
      end if;
    end if;

  elsif tg_table_name = 'campaigns' then
    if new.status::text in ('scheduled', 'sending') and new.status is distinct from old.status
       and not public.plan_allows(ws, 'campaign_channel', new.channel::text) then
      raise exception 'Your % plan doesn''t include % campaigns. Upgrade on the Billing page.', plan_name,
        case new.channel::text when 'sms' then 'SMS' when 'whatsapp' then 'WhatsApp' else 'email' end using errcode = 'P0001';
    end if;

  elsif tg_table_name = 'report_schedules' then
    if new.enabled and (tg_op = 'INSERT' or not old.enabled) and not public.plan_allows(ws, 'scheduled_reports') then
      raise exception 'Scheduled reports come with the Business plan. Upgrade on the Billing page.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists plan_guard on public.invitations;
create trigger plan_guard before insert on public.invitations for each row execute function private.plan_guard();
drop trigger if exists plan_guard on public.workspace_members;
create trigger plan_guard before insert or update of role, status on public.workspace_members for each row execute function private.plan_guard();
drop trigger if exists plan_guard on public.leads;
create trigger plan_guard before insert or update of record_type, archived on public.leads for each row execute function private.plan_guard();
drop trigger if exists plan_guard on public.campaigns;
create trigger plan_guard before update of status on public.campaigns for each row execute function private.plan_guard();
drop trigger if exists plan_guard on public.report_schedules;
create trigger plan_guard before insert or update of enabled on public.report_schedules for each row execute function private.plan_guard();
