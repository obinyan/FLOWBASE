-- Flowbase: work management (Dec 2026)
-- Run once in the Supabase SQL editor, after 202612170002_plans.sql. Safe to run more than once.
--
-- What it adds
--   1. Projects: a client's or business's work, broken into tasks on a board with stages you name.
--      Tasks get project_id, stage and position. Moving a task into a "done" stage completes it,
--      and completing it from the Tasks page moves it to the done stage.
--   2. Support requests: requests from clients and businesses, linked to their record, with status,
--      owner, priority, updates, and response and resolution times.
--   3. Automations: simple "when this happens, do that" rules you can see, pause and edit.
--      They only create tasks and notifications for your own team; nothing is sent to clients.
--      Rules about changes (a lead is won, a stage changes, a request comes in) run straight away.
--      Rules about time (a follow-up or task is overdue, a request has had no reply) run every
--      30 minutes from the campaign timer, and when someone opens Flowbase.
--   (Work reports need no database change: they are worked out from tasks, projects and requests.)

-- ===================================================================== 1. Projects
create or replace function private.valid_project_stages(s jsonb) returns boolean
language sql immutable set search_path = ''
as $$
  select jsonb_typeof(s) = 'array'
     and jsonb_array_length(s) between 1 and 12
     and not exists (
       select 1 from jsonb_array_elements(s) e
       where jsonb_typeof(e) <> 'object'
          or coalesce(length(trim(e->>'id')), 0) = 0
          or coalesce(length(trim(e->>'name')), 0) not between 1 and 40)
     and (select count(*) from jsonb_array_elements(s) e where (e->>'done')::boolean is true) = 1
     and (select count(distinct e->>'id') from jsonb_array_elements(s) e) = jsonb_array_length(s)
$$;

create table if not exists public.projects (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id      uuid,                                  -- the client or business it's for (optional)
  name         text not null check (length(trim(name)) between 1 and 160),
  description  text,
  status       text not null default 'active' check (status in ('active', 'on_hold', 'done', 'archived')),
  stages       jsonb not null default '[{"id":"todo","name":"To do"},{"id":"doing","name":"In progress"},{"id":"review","name":"Review"},{"id":"done","name":"Done","done":true}]'::jsonb
               check (private.valid_project_stages(stages)),
  owner_id     uuid,
  start_date   date,
  due_date     date,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id)  references public.leads (workspace_id, id) on delete set null (lead_id),
  foreign key (workspace_id, owner_id) references public.workspace_members (workspace_id, user_id) on delete set null (owner_id)
);
create index if not exists projects_ws_idx on public.projects (workspace_id, status);
create index if not exists projects_lead_idx on public.projects (workspace_id, lead_id) where lead_id is not null;

alter table public.tasks add column if not exists project_id uuid;
alter table public.tasks add column if not exists stage text;
alter table public.tasks add column if not exists position integer not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tasks_project_fk') then
    -- deleting a project deletes its tasks (the app asks first)
    alter table public.tasks add constraint tasks_project_fk foreign key (workspace_id, project_id)
      references public.projects (workspace_id, id) on delete cascade;
  end if;
end $$;
create index if not exists tasks_project_idx on public.tasks (workspace_id, project_id) where project_id is not null;

-- Keep a project task's stage and its "done" state in step, whichever one was changed.
create or replace function private.tasks_project_stage() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_stages jsonb;
  v_done   text;
  v_first  text;
  v_stage_changed boolean;
  v_done_changed  boolean;
begin
  if new.project_id is null then
    new.stage := null;
    return new;
  end if;
  select p.stages into v_stages from public.projects p where p.id = new.project_id and p.workspace_id = new.workspace_id;
  if v_stages is null then return new; end if;
  select e->>'id' into v_done from jsonb_array_elements(v_stages) e where (e->>'done')::boolean is true limit 1;
  v_first := v_stages->0->>'id';

  -- an unknown stage falls back to the first one
  if new.stage is null or not exists (select 1 from jsonb_array_elements(v_stages) e where e->>'id' = new.stage) then
    new.stage := case when new.completed_at is not null then v_done else v_first end;
  end if;

  if tg_op = 'INSERT' then
    v_stage_changed := true; v_done_changed := false;
  else
    v_stage_changed := new.stage is distinct from old.stage or new.project_id is distinct from old.project_id;
    v_done_changed  := (new.completed_at is null) <> (old.completed_at is null);
  end if;

  if v_done_changed and not v_stage_changed then
    -- ticked or unticked from the Tasks page: move the card
    new.stage := case when new.completed_at is not null then v_done else (case when old.stage = v_done then v_first else coalesce(old.stage, v_first) end) end;
  elsif v_stage_changed then
    -- moved on the board: tick or untick it
    if new.stage = v_done and new.completed_at is null then new.completed_at := now();
    elsif new.stage <> v_done and new.completed_at is not null then new.completed_at := null;
    end if;
  end if;
  return new;
end
$$;
drop trigger if exists tasks_project_stage on public.tasks;
create trigger tasks_project_stage before insert or update of project_id, stage, completed_at on public.tasks
  for each row execute function private.tasks_project_stage();

-- When a project's stages change, tasks in a removed stage go to the first stage.
create or replace function private.projects_restage_tasks() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.stages is distinct from old.stages then
    update public.tasks t set stage = null
    where t.project_id = new.id and t.workspace_id = new.workspace_id
      and not exists (select 1 from jsonb_array_elements(new.stages) e where e->>'id' = t.stage);
  end if;
  return null;
end
$$;
drop trigger if exists projects_restage_tasks on public.projects;
create trigger projects_restage_tasks after update of stages on public.projects
  for each row execute function private.projects_restage_tasks();

drop trigger if exists set_updated_at on public.projects;
create trigger set_updated_at before update on public.projects for each row execute function private.set_updated_at();
drop trigger if exists lock_workspace on public.projects;
create trigger lock_workspace before update on public.projects for each row execute function private.lock_workspace_id();

alter table public.projects enable row level security;
drop policy if exists "projects: members read" on public.projects;
create policy "projects: members read" on public.projects
  for select to authenticated using (private.is_member(workspace_id));
drop policy if exists "projects: writers insert" on public.projects;
create policy "projects: writers insert" on public.projects
  for insert to authenticated with check (private.can_write(workspace_id) and created_by = (select auth.uid()));
drop policy if exists "projects: editors or owner update" on public.projects;
create policy "projects: editors or owner update" on public.projects
  for update to authenticated
  using (private.can_edit(workspace_id) or (private.can_write(workspace_id) and owner_id = (select auth.uid())))
  with check (private.can_edit(workspace_id) or (private.can_write(workspace_id) and owner_id = (select auth.uid())));
drop policy if exists "projects: editors delete" on public.projects;
create policy "projects: editors delete" on public.projects
  for delete to authenticated using (private.can_edit(workspace_id));
grant select, insert, update, delete on public.projects to authenticated;

-- ===================================================================== 2. Support requests
create table if not exists public.support_requests (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces(id) on delete cascade,
  lead_id           uuid,                               -- the client or business who asked
  subject           text not null check (length(trim(subject)) between 1 and 200),
  body              text,
  channel           text not null default 'other' check (channel in ('email', 'whatsapp', 'phone', 'sms', 'in_person', 'website', 'other')),
  contact_name      text,
  contact_detail    text,
  status            text not null default 'open' check (status in ('open', 'in_progress', 'waiting', 'resolved')),
  priority          text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  owner_id          uuid,
  updates           jsonb not null default '[]'::jsonb check (jsonb_typeof(updates) = 'array' and jsonb_array_length(updates) <= 500),
  opened_at         timestamptz not null default now(),
  first_response_at timestamptz,
  resolved_at       timestamptz,
  created_by        uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id)  references public.leads (workspace_id, id) on delete set null (lead_id),
  foreign key (workspace_id, owner_id) references public.workspace_members (workspace_id, user_id) on delete set null (owner_id)
);
create index if not exists support_requests_ws_idx on public.support_requests (workspace_id, status, opened_at desc);
create index if not exists support_requests_lead_idx on public.support_requests (workspace_id, lead_id) where lead_id is not null;

-- Response and resolution times are set by the database, so they can be trusted in reports.
create or replace function private.support_request_times() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.opened_at := coalesce(new.opened_at, now());
    if new.opened_at > now() + interval '5 minutes' then new.opened_at := now(); end if;
    new.first_response_at := null;
    new.resolved_at := null;
  else
    new.opened_at := old.opened_at;           -- can't be rewritten after the fact
    new.first_response_at := old.first_response_at;
    new.resolved_at := old.resolved_at;
  end if;
  -- first response: the first reply recorded, or the request moving on from "open"
  if new.first_response_at is null and (
       new.status <> 'open'
       or exists (select 1 from jsonb_array_elements(new.updates) u where u->>'kind' = 'reply')) then
    new.first_response_at := now();
  end if;
  if new.status = 'resolved' and new.resolved_at is null then new.resolved_at := now(); end if;
  if new.status <> 'resolved' then new.resolved_at := null; end if;
  return new;
end
$$;
drop trigger if exists support_request_times on public.support_requests;
create trigger support_request_times before insert or update on public.support_requests
  for each row execute function private.support_request_times();
drop trigger if exists set_updated_at on public.support_requests;
create trigger set_updated_at before update on public.support_requests for each row execute function private.set_updated_at();
drop trigger if exists lock_workspace on public.support_requests;
create trigger lock_workspace before update on public.support_requests for each row execute function private.lock_workspace_id();

alter table public.support_requests enable row level security;
drop policy if exists "requests: members read" on public.support_requests;
create policy "requests: members read" on public.support_requests
  for select to authenticated using (private.is_member(workspace_id));
drop policy if exists "requests: writers insert" on public.support_requests;
create policy "requests: writers insert" on public.support_requests
  for insert to authenticated with check (private.can_write(workspace_id) and created_by = (select auth.uid()));
drop policy if exists "requests: editors or owner update" on public.support_requests;
create policy "requests: editors or owner update" on public.support_requests
  for update to authenticated
  using (private.can_edit(workspace_id) or (private.can_write(workspace_id) and (owner_id = (select auth.uid()) or owner_id is null)))
  with check (private.can_edit(workspace_id) or (private.can_write(workspace_id) and (owner_id = (select auth.uid()) or owner_id is null)));
drop policy if exists "requests: editors delete" on public.support_requests;
create policy "requests: editors delete" on public.support_requests
  for delete to authenticated using (private.can_edit(workspace_id));
grant select, insert, update, delete on public.support_requests to authenticated;

-- A new request assigned to someone tells them (same as tasks and leads).
create or replace function private.notify_request_owner() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.owner_id is null or new.owner_id = (select auth.uid()) then return null; end if;
  if tg_op = 'UPDATE' and new.owner_id is not distinct from old.owner_id then return null; end if;
  insert into public.notifications (workspace_id, user_id, type, title, detail, href, payload)
  values (new.workspace_id, new.owner_id, 'assignment', 'Support request assigned to you: ' || new.subject, null,
          '/support?open=' || new.id, jsonb_build_object('table', 'support_requests', 'id', new.id));
  return null;
end
$$;
drop trigger if exists notify_request_owner on public.support_requests;
create trigger notify_request_owner after insert or update of owner_id on public.support_requests
  for each row execute function private.notify_request_owner();

-- ===================================================================== 3. Automations
create table if not exists public.automations (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  name          text not null check (length(trim(name)) between 1 and 120),
  trigger       text not null check (trigger in ('lead_won', 'stage_changed', 'follow_up_overdue', 'task_overdue', 'request_opened', 'request_no_reply')),
  conditions    jsonb not null default '{}'::jsonb check (jsonb_typeof(conditions) = 'object'),
  action        text not null check (action in ('create_task', 'notify_owner', 'notify_team', 'notify_admins')),
  action_config jsonb not null default '{}'::jsonb check (jsonb_typeof(action_config) = 'object'),
  enabled       boolean not null default true,
  run_count     integer not null default 0,
  last_run_at   timestamptz,
  created_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (workspace_id, id)
);
create index if not exists automations_ws_idx on public.automations (workspace_id, trigger) where enabled;

-- What each rule did, and a guard so time rules act once per item (e.g. once per follow-up date).
create table if not exists public.automation_runs (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  automation_id uuid not null references public.automations(id) on delete cascade,
  target_table  text not null,
  target_id     uuid not null,
  run_key       text not null default '',
  summary       text not null,
  ran_at        timestamptz not null default now(),
  unique (automation_id, target_id, run_key)
);
create index if not exists automation_runs_ws_idx on public.automation_runs (workspace_id, ran_at desc);

drop trigger if exists set_updated_at on public.automations;
create trigger set_updated_at before update on public.automations for each row execute function private.set_updated_at();
drop trigger if exists lock_workspace on public.automations;
create trigger lock_workspace before update on public.automations for each row execute function private.lock_workspace_id();

alter table public.automations enable row level security;
alter table public.automation_runs enable row level security;
drop policy if exists "automations: members read" on public.automations;
create policy "automations: members read" on public.automations
  for select to authenticated using (private.is_member(workspace_id));
drop policy if exists "automations: admins insert" on public.automations;
create policy "automations: admins insert" on public.automations
  for insert to authenticated with check (private.is_admin(workspace_id) and created_by = (select auth.uid()));
drop policy if exists "automations: admins update" on public.automations;
create policy "automations: admins update" on public.automations
  for update to authenticated using (private.is_admin(workspace_id)) with check (private.is_admin(workspace_id));
drop policy if exists "automations: admins delete" on public.automations;
create policy "automations: admins delete" on public.automations
  for delete to authenticated using (private.is_admin(workspace_id));
drop policy if exists "automation runs: members read" on public.automation_runs;
create policy "automation runs: members read" on public.automation_runs
  for select to authenticated using (private.is_member(workspace_id));
-- runs are only written by the rules themselves (functions below), never directly
grant select, insert, delete on public.automations to authenticated;
-- run_count and last_run_at are kept by the rules, not typed in
revoke update on public.automations from authenticated;
grant update (name, trigger, conditions, action, action_config, enabled) on public.automations to authenticated;
grant select on public.automation_runs to authenticated;

create or replace function private.automations_fresh_counts() returns trigger
language plpgsql set search_path = ''
as $$ begin new.run_count := 0; new.last_run_at := null; return new; end $$;
drop trigger if exists automations_fresh_counts on public.automations;
create trigger automations_fresh_counts before insert on public.automations
  for each row execute function private.automations_fresh_counts();

-- "{name}" in a task title becomes the record's name.
create or replace function private.automation_text(tpl text, rec_name text) returns text
language sql immutable set search_path = ''
as $$ select left(replace(coalesce(nullif(trim(tpl), ''), 'Follow up with {name}'), '{name}', coalesce(rec_name, 'this record')), 200) $$;

-- Carry out one rule for one item. Returns true if it acted (false if it already had for this run_key).
create or replace function private.automation_act(
  a public.automations, p_table text, p_target uuid, p_run_key text,
  p_lead uuid, p_owner uuid, p_label text, p_href text, p_detail text
) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_cfg     jsonb := a.action_config;
  v_summary text;
  v_owner   uuid;
  v_days    int;
  v_title   text;
  v_prio    text;
begin
  insert into public.automation_runs (workspace_id, automation_id, target_table, target_id, run_key, summary)
  values (a.workspace_id, a.id, p_table, p_target, coalesce(p_run_key, ''), 'running')
  on conflict (automation_id, target_id, run_key) do nothing;
  if not found then return false; end if;

  if a.action = 'create_task' then
    v_owner := case
      when v_cfg->>'assign' = 'member' and (v_cfg->>'member_id') is not null then private.try_uuid(v_cfg->>'member_id')
      else coalesce(p_owner, a.created_by) end;
    if v_owner is not null and not exists (
      select 1 from public.workspace_members m where m.workspace_id = a.workspace_id and m.user_id = v_owner and m.status = 'active') then
      v_owner := null;
    end if;
    v_days  := least(greatest(coalesce((v_cfg->>'due_in_days')::int, 1), 0), 365);
    v_title := private.automation_text(v_cfg->>'title', p_label);
    v_prio  := case when v_cfg->>'priority' in ('urgent', 'high', 'medium', 'low') then v_cfg->>'priority' else 'medium' end;
    insert into public.tasks (workspace_id, lead_id, title, detail, priority, due_date, owner_id, created_by)
    values (a.workspace_id, p_lead, v_title, 'Created by the automation “' || a.name || '”.', v_prio::public.task_priority,
            current_date + v_days, v_owner, a.created_by);
    v_summary := 'Created task: ' || v_title;
  else
    insert into public.notifications (workspace_id, user_id, type, title, detail, href, payload)
    select a.workspace_id, m.user_id, 'automation', a.name, p_detail, p_href,
           jsonb_build_object('automation_id', a.id, 'table', p_table, 'id', p_target)
    from public.workspace_members m
    where m.workspace_id = a.workspace_id and m.status = 'active'
      and case a.action
            when 'notify_owner'  then m.user_id = coalesce(p_owner, a.created_by)
            when 'notify_admins' then m.role in ('owner', 'admin')
            else true end;
    v_summary := case a.action when 'notify_owner' then 'Reminded the owner' when 'notify_admins' then 'Told the admins' else 'Told the team' end
                 || ': ' || coalesce(p_detail, p_label);
  end if;

  update public.automation_runs set summary = left(v_summary, 300)
  where automation_id = a.id and target_id = p_target and run_key = coalesce(p_run_key, '');
  update public.automations set run_count = run_count + 1, last_run_at = now() where id = a.id;
  return true;
end
$$;

-- Lead won / stage changed: run straight away when a lead's stage changes.
create or replace function private.automations_on_lead_stage() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  a         public.automations;
  v_kind    public.stage_kind;
  v_oldkind public.stage_kind;
  v_stage   text;
begin
  if new.stage_id is not distinct from old.stage_id then return null; end if;
  select s.terminal_type, s.name into v_kind, v_stage from public.pipeline_stages s where s.id = new.stage_id;
  select s.terminal_type into v_oldkind from public.pipeline_stages s where s.id = old.stage_id;
  for a in select * from public.automations x
           where x.workspace_id = new.workspace_id and x.enabled
             and (x.trigger = 'stage_changed' or (x.trigger = 'lead_won' and v_kind = 'won' and v_oldkind is distinct from 'won'))
  loop
    if a.trigger = 'stage_changed' and (a.conditions->>'stage_id') is not null
       and private.try_uuid(a.conditions->>'stage_id') is distinct from new.stage_id then
      continue;
    end if;
    perform private.automation_act(a, 'leads', new.id, a.trigger || ':' || new.stage_id::text || ':' || to_char(now(), 'YYYYMMDDHH24MISSMS'),
      new.id, new.owner_id, new.business_name, '/leads?open=' || new.id,
      new.business_name || case when a.trigger = 'lead_won' then ' was won' else ' moved to ' || coalesce(v_stage, 'a new stage') end);
  end loop;
  return null;
end
$$;
drop trigger if exists automations_on_lead_stage on public.leads;
create trigger automations_on_lead_stage after update of stage_id on public.leads
  for each row execute function private.automations_on_lead_stage();

-- A support request comes in.
create or replace function private.automations_on_request() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare a public.automations;
begin
  for a in select * from public.automations x where x.workspace_id = new.workspace_id and x.enabled and x.trigger = 'request_opened'
  loop
    perform private.automation_act(a, 'support_requests', new.id, 'opened', new.lead_id, new.owner_id, new.subject,
      '/support?open=' || new.id, 'New support request: ' || new.subject);
  end loop;
  return null;
end
$$;
drop trigger if exists automations_on_request on public.support_requests;
create trigger automations_on_request after insert on public.support_requests
  for each row execute function private.automations_on_request();

-- Time rules for one workspace (or all, when ws is null). Each item is acted on once per due date.
create or replace function private.run_time_automations(ws uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  a      public.automations;
  r      record;
  v_days int;
  v_n    int := 0;
begin
  for a in select * from public.automations x
           where x.enabled and x.trigger in ('follow_up_overdue', 'task_overdue', 'request_no_reply')
             and (ws is null or x.workspace_id = ws)
  loop
    v_days := least(greatest(coalesce((a.conditions->>'days')::int, case when a.trigger = 'request_no_reply' then 0 else 1 end), 0), 60);
    if a.trigger = 'follow_up_overdue' then
      for r in select l.id, l.owner_id, l.business_name, l.follow_up_date from public.leads l
               where l.workspace_id = a.workspace_id and l.follow_up_date is not null
                 and l.follow_up_date <= current_date - v_days and not coalesce(l.archived, false)
                 and l.record_type::text = 'lead'
                 and l.follow_up_date > current_date - 60                 -- ignore very old dates
      loop
        if private.automation_act(a, 'leads', r.id, 'follow_up:' || r.follow_up_date, r.id, r.owner_id, r.business_name,
             '/leads?open=' || r.id, 'Follow-up with ' || r.business_name || ' was due ' || to_char(r.follow_up_date, 'DD Mon')) then
          v_n := v_n + 1;
        end if;
      end loop;
    elsif a.trigger = 'task_overdue' then
      for r in select t.id, t.owner_id, t.title, t.due_date, t.lead_id from public.tasks t
               where t.workspace_id = a.workspace_id and t.completed_at is null and t.due_date is not null
                 and t.due_date <= current_date - v_days and t.due_date > current_date - 60
      loop
        if private.automation_act(a, 'tasks', r.id, 'due:' || r.due_date, r.lead_id, r.owner_id, r.title,
             '/tasks', 'Overdue task: ' || r.title || ' (due ' || to_char(r.due_date, 'DD Mon') || ')') then
          v_n := v_n + 1;
        end if;
      end loop;
    else -- request_no_reply: no first response after N hours (conditions.hours, default 24)
      for r in select q.id, q.owner_id, q.subject, q.lead_id from public.support_requests q
               where q.workspace_id = a.workspace_id and q.first_response_at is null and q.status <> 'resolved'
                 and q.opened_at <= now() - make_interval(hours => least(greatest(coalesce((a.conditions->>'hours')::int, 24), 1), 720))
      loop
        if private.automation_act(a, 'support_requests', r.id, 'no_reply', r.lead_id, r.owner_id, r.subject,
             '/support?open=' || r.id, 'No reply yet: ' || r.subject) then
          v_n := v_n + 1;
        end if;
      end loop;
    end if;
  end loop;
  return v_n;
end
$$;

-- Called by the app when someone opens Flowbase (only for their own workspace).
create or replace function public.run_my_automations(ws uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_member(ws) then raise exception 'Not a member of this workspace' using errcode = '42501'; end if;
  return private.run_time_automations(ws);
end
$$;
revoke all on function public.run_my_automations(uuid) from public, anon;
grant execute on function public.run_my_automations(uuid) to authenticated;

-- Called every 30 minutes by the campaign timer (/api/campaigns/run-due) with the service key.
create or replace function public.run_due_automations() returns integer
language sql security definer set search_path = ''
as $$ select private.run_time_automations(null) $$;
revoke all on function public.run_due_automations() from public, anon, authenticated;
grant execute on function public.run_due_automations() to service_role;

revoke all on function private.automation_act(public.automations, text, uuid, text, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function private.run_time_automations(uuid) from public, anon, authenticated;

-- ===================================================================== Live updates
do $$
declare v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array['projects', 'support_requests', 'automations', 'automation_runs'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end $$;
