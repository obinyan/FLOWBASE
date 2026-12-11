-- =============================================================================
-- FLOWBASE — COMPLETE SUPABASE SCHEMA  (tables, security rules, helpers, storage)
-- =============================================================================
-- HOW TO RUN
--   1. Create a NEW Supabase project (do not run this on a project with real data).
--   2. Dashboard -> SQL Editor -> New query -> paste this whole file -> Run.
--   3. If any statement errors, nothing useful is half-applied: fix the error, or
--      delete the project and start fresh, then run the whole file again.
--      (This file is written to run ONCE on a clean project.)
--
-- WHAT IT CREATES
--   Part  1  Types (enums)
--   Part  2  Security helper functions   (private schema; not callable from the web)
--   Part  3  Tables                      (all tenant data carries workspace_id)
--   Part  4  Indexes
--   Part  5  Triggers                    (updated_at, stage -> client, history, etc.)
--   Part  6  Row Level Security          (who can see / change which rows)
--   Part  7  Functions you call from the app  (create workspace, invitations, dashboard)
--   Part  8  Calendar view               (tasks + events in one list)
--   Part  9  Storage buckets + policies  (avatars, attachments)
--   Part 10  Grants and lockdown
--   Part 11  Optional: realtime
--
-- ROLES (stored per workspace in workspace_members.role)
--   owner  : everything, incl. delete workspace and manage other owners
--   admin  : manage team, settings, pipeline stages; delete leads/payments
--   member : create and edit leads, tasks, events, messages, payments
--   viewer : read-only
--
-- DESIGN NOTES
--   * "Client" is NOT a separate table. A client is a lead with record_type='client'
--     (matches how the Flowbase frontend works today). Moving a lead into the stage
--     whose terminal_type='won' converts it automatically.
--   * Money is stored as integer minor units (cents/kobo) in *_minor columns.
--   * Dates the UI used to store as text ("Mar 5") are real date/timestamptz values.
--   * Tasks are the source of truth for to-dos. The calendar_items view merges open
--     tasks with calendar_events, replacing the old syncTaskCalendar() copy logic.
--   * Every cross-table link includes workspace_id (composite foreign keys), so a row
--     in workspace A can never point at a row in workspace B.
-- =============================================================================


-- =============================================================================
-- PART 1 — TYPES
-- =============================================================================
-- The helper functions in Part 2 mention tables that are created in Part 3, so
-- function bodies must not be validated until everything exists.
set check_function_bodies = off;

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm  with schema extensions;

create type public.member_role     as enum ('owner', 'admin', 'member', 'viewer');
create type public.member_status   as enum ('active', 'suspended');
create type public.record_type     as enum ('lead', 'client');
create type public.stage_kind      as enum ('open', 'won', 'lost');
create type public.task_priority   as enum ('urgent', 'high', 'medium', 'low');
create type public.event_kind      as enum ('call', 'follow_up', 'proposal', 'review', 'other');
create type public.payment_status  as enum ('paid', 'expected', 'overdue');
create type public.activity_type   as enum ('system', 'work', 'payment', 'note');
create type public.message_dir     as enum ('inbound', 'outbound', 'internal');
create type public.delivery_state  as enum ('internal', 'queued', 'sent', 'delivered', 'failed');
create type public.channel_type    as enum ('internal', 'email', 'whatsapp', 'sms');


-- =============================================================================
-- PART 2 — SECURITY HELPER FUNCTIONS
-- Live in schema "private" so they are NOT exposed through the Data API.
-- SECURITY DEFINER lets them read workspace_members without triggering that
-- table's own RLS (this is what avoids "infinite recursion" errors).
-- =============================================================================
create schema if not exists private;
grant usage on schema private to authenticated;

create function private.my_role(ws uuid)
returns public.member_role
language sql stable security definer set search_path = ''
as $$
  select m.role
  from public.workspace_members m
  where m.workspace_id = ws
    and m.user_id = (select auth.uid())
    and m.status = 'active'
$$;

create function private.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select private.my_role(ws) is not null $$;

create function private.can_write(ws uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.my_role(ws) in ('owner','admin','member'), false) $$;

create function private.is_admin(ws uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.my_role(ws) in ('owner','admin'), false) $$;

create function private.is_owner(ws uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.my_role(ws) = 'owner', false) $$;

-- True when the signed-in user shares at least one workspace with other_user.
create function private.shares_workspace(other_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members a
    join public.workspace_members b on b.workspace_id = a.workspace_id
    where a.user_id = (select auth.uid()) and a.status = 'active'
      and b.user_id = other_user          and b.status = 'active'
  )
$$;

-- Safely turn text into a uuid (returns NULL instead of raising an error).
create function private.try_uuid(t text) returns uuid
language plpgsql immutable set search_path = ''
as $$
begin
  return t::uuid;
exception when others then
  return null;
end
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;


-- =============================================================================
-- PART 3 — TABLES
-- =============================================================================

-- ---- profiles: one row per signed-up user (credentials stay in Supabase Auth)
create table public.profiles (
  id                uuid primary key references auth.users(id) on delete cascade,
  email             text,
  first_name        text not null default '',
  last_name         text not null default '',
  phone             text,
  timezone          text not null default 'UTC',
  avatar_path       text,                         -- path inside the "avatars" bucket
  theme             text not null default 'system' check (theme in ('light','dark','system')),
  email_updates     boolean not null default true,
  weekly_digest     boolean not null default true,
  product_tips      boolean not null default false,
  last_workspace_id uuid,                         -- FK added after workspaces exists
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- ---- workspaces: the tenant boundary (one company / team)
create table public.workspaces (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 120),
  currency   char(3) not null default 'USD',      -- change to 'NGN' etc. per workspace
  timezone   text not null default 'UTC',         -- e.g. 'Africa/Lagos'
  logo_path  text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add constraint profiles_last_workspace_fk
  foreign key (last_workspace_id) references public.workspaces(id) on delete set null;

-- ---- workspace_members: who belongs to which workspace, and with what role
create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id      uuid not null references public.profiles(id)   on delete cascade,
  role         public.member_role   not null default 'member',
  status       public.member_status not null default 'active',
  job_title    text,                              -- free-text label, e.g. "Sales lead"
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- ---- invitations: pending team invites (only a HASH of the token is stored)
create table public.invitations (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email        text not null,
  role         public.member_role not null default 'member',
  token_hash   text not null,
  invited_by   uuid references public.profiles(id) on delete set null,
  expires_at   timestamptz not null default (now() + interval '7 days'),
  accepted_at  timestamptz,
  created_at   timestamptz not null default now()
);

-- ---- pipeline_stages: ordered stages per workspace (New, Contacted, ...)
create table public.pipeline_stages (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  name          text not null check (length(trim(name)) > 0),
  position      int  not null,
  terminal_type public.stage_kind not null default 'open',
  created_at    timestamptz not null default now(),
  unique (workspace_id, id),                      -- target for composite foreign keys
  unique (workspace_id, name)
);

-- ---- leads: prospects AND clients (record_type decides which)
create table public.leads (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces(id) on delete cascade,
  record_type    public.record_type not null default 'lead',
  business_name  text not null check (length(trim(business_name)) > 0),
  contact_name   text,
  email          text,
  phone          text,
  website        text,
  instagram      text,
  tiktok         text,
  linkedin       text,
  facebook       text,
  address        text,
  industry       text,
  about          text,
  notes          text,
  service        text,
  source         text,
  source_detail  text,
  stage_id       uuid,                            -- filled automatically if left empty
  owner_id       uuid,                            -- must be a member of the same workspace
  value_minor    bigint not null default 0 check (value_minor >= 0),
  currency       char(3) not null default 'USD',
  follow_up_date date,
  priority       boolean not null default false,
  converted_at   timestamptz,
  created_by     uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, stage_id) references public.pipeline_stages (workspace_id, id),
  foreign key (workspace_id, owner_id) references public.workspace_members (workspace_id, user_id)
    on delete set null (owner_id)
);

-- ---- lead_stage_history: every stage change (read-only for users)
create table public.lead_stage_history (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  lead_id       uuid not null,
  from_stage_id uuid references public.pipeline_stages(id) on delete set null,
  to_stage_id   uuid references public.pipeline_stages(id) on delete set null,
  changed_by    uuid references public.profiles(id) on delete set null,
  changed_at    timestamptz not null default now(),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete cascade
);

-- ---- lead_activities: timeline for a lead/client (work notes, payments, system)
create table public.lead_activities (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id      uuid not null,
  type         public.activity_type not null default 'note',
  title        text not null,
  note         text,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete cascade
);

-- ---- tasks
create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id      uuid,                              -- optional link to a lead/client
  title        text not null check (length(trim(title)) > 0),
  detail       text,
  priority     public.task_priority not null default 'medium',
  due_date     date,
  due_time     time,
  owner_id     uuid,
  completed_at timestamptz,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id)  references public.leads (workspace_id, id)
    on delete set null (lead_id),
  foreign key (workspace_id, owner_id) references public.workspace_members (workspace_id, user_id)
    on delete set null (owner_id)
);

-- ---- calendar_events: meetings/calls/reminders (tasks appear via calendar_items view)
create table public.calendar_events (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id      uuid,
  title        text not null check (length(trim(title)) > 0),
  description  text,
  kind         public.event_kind not null default 'other',
  starts_at    timestamptz not null,
  ends_at      timestamptz,
  owner_id     uuid,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at),
  foreign key (workspace_id, lead_id)  references public.leads (workspace_id, id)
    on delete set null (lead_id),
  foreign key (workspace_id, owner_id) references public.workspace_members (workspace_id, user_id)
    on delete set null (owner_id)
);

-- ---- payments: manual payment records for clients
create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id      uuid not null,
  service      text,
  amount_minor bigint not null check (amount_minor >= 0),
  currency     char(3) not null default 'USD',
  status       public.payment_status not null default 'expected',
  payment_date date,
  reference    text,                              -- processor reference, if any
  source       text not null default 'manual' check (source in ('manual','processor')),
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id) on delete cascade
);

-- ---- conversations / messages (inbox)
create table public.conversations (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  lead_id         uuid,
  subject         text not null default '',
  channel         public.channel_type not null default 'internal',
  external_thread text,                           -- provider thread id, if any
  last_message_at timestamptz not null default now(),
  created_by      uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, lead_id) references public.leads (workspace_id, id)
    on delete set null (lead_id)
);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  conversation_id uuid not null,
  direction       public.message_dir not null default 'internal',
  sender_id       uuid references public.profiles(id) on delete set null,
  body            text not null default '',
  delivery_status public.delivery_state not null default 'internal',
  external_id     text,
  sent_at         timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, conversation_id) references public.conversations (workspace_id, id)
    on delete cascade
);

-- per-user read/archived state (so one person archiving does not hide it for others)
create table public.conversation_user_state (
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  conversation_id uuid not null,
  user_id         uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  last_read_at    timestamptz,
  archived        boolean not null default false,
  primary key (conversation_id, user_id),
  foreign key (workspace_id, conversation_id) references public.conversations (workspace_id, id)
    on delete cascade
);

-- ---- attachments (file metadata; the file itself lives in Storage)
create table public.attachments (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  owner_type   text not null check (owner_type in ('message','lead','task')),
  owner_id     uuid not null,                     -- id of the message / lead / task
  object_path  text not null,                     -- path inside the "attachments" bucket
  file_name    text not null,
  mime_type    text,
  size_bytes   bigint check (size_bytes >= 0),
  uploaded_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);

-- ---- notifications (created by the database/server, read by the user)
create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  type         text not null,                     -- e.g. 'assignment', 'reminder'
  title        text not null,
  detail       text,
  href         text,                              -- in-app link, e.g. '/workspace?tab=leads'
  payload      jsonb not null default '{}'::jsonb,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);

-- ---- saved_analyses (Reports -> analysis history; private to each user)
create table public.saved_analyses (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  question     text not null,
  summary      text,
  details      text,
  metric       text,
  created_at   timestamptz not null default now()
);

-- ---- audit_events (admin-readable trail of sensitive changes)
-- workspace_id is deliberately NOT a foreign key so the trail survives deletions.
create table public.audit_events (
  id           bigint generated always as identity primary key,
  workspace_id uuid not null,
  actor_id     uuid,
  entity_type  text not null,
  entity_id    text,
  action       text not null,
  changes      jsonb,
  created_at   timestamptz not null default now()
);


-- =============================================================================
-- PART 4 — INDEXES  (every foreign key and common filter)
-- =============================================================================
create index on public.workspace_members (user_id);
create index on public.invitations (workspace_id);
create unique index invitations_pending_email_uq
  on public.invitations (workspace_id, (lower(email))) where accepted_at is null;
create index on public.pipeline_stages (workspace_id, position);

create index on public.leads (workspace_id, record_type);
create index on public.leads (workspace_id, stage_id);
create index on public.leads (workspace_id, owner_id);
create index on public.leads (workspace_id, follow_up_date);
create index on public.leads (workspace_id, created_at desc);
create index leads_business_name_trgm on public.leads using gin (business_name extensions.gin_trgm_ops);

create index on public.lead_stage_history (workspace_id, lead_id, changed_at desc);
create index on public.lead_activities (workspace_id, lead_id, created_at desc);

create index on public.tasks (workspace_id, due_date) where completed_at is null;
create index on public.tasks (workspace_id, owner_id);
create index on public.tasks (workspace_id, lead_id);
create index on public.calendar_events (workspace_id, starts_at);
create index on public.calendar_events (workspace_id, owner_id);

create index on public.payments (workspace_id, lead_id);
create index on public.payments (workspace_id, status);

create index on public.conversations (workspace_id, last_message_at desc);
create index on public.messages (conversation_id, sent_at);
create index on public.conversation_user_state (user_id);
create index on public.attachments (workspace_id, owner_type, owner_id);
create index on public.notifications (user_id, read_at, created_at desc);
create index on public.saved_analyses (user_id, created_at desc);
create index on public.audit_events (workspace_id, created_at desc);


-- =============================================================================
-- PART 5 — TRIGGERS
-- =============================================================================

-- 5.1 keep updated_at fresh
create function private.set_updated_at() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

create trigger set_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.workspaces
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.leads
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.tasks
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.calendar_events
  for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.payments
  for each row execute function private.set_updated_at();

-- 5.2 a row can never be moved to a different workspace
create function private.lock_workspace_id() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'workspace_id cannot be changed' using errcode = '42501';
  end if;
  return new;
end
$$;

create trigger lock_workspace before update on public.leads
  for each row execute function private.lock_workspace_id();
create trigger lock_workspace before update on public.tasks
  for each row execute function private.lock_workspace_id();
create trigger lock_workspace before update on public.calendar_events
  for each row execute function private.lock_workspace_id();
create trigger lock_workspace before update on public.payments
  for each row execute function private.lock_workspace_id();
create trigger lock_workspace before update on public.conversations
  for each row execute function private.lock_workspace_id();
create trigger lock_workspace before update on public.messages
  for each row execute function private.lock_workspace_id();
create trigger lock_workspace before update on public.attachments
  for each row execute function private.lock_workspace_id();
create trigger lock_workspace before update on public.lead_activities
  for each row execute function private.lock_workspace_id();
create trigger lock_workspace before update on public.workspace_members
  for each row execute function private.lock_workspace_id();
create trigger lock_workspace before update on public.pipeline_stages
  for each row execute function private.lock_workspace_id();

-- 5.3 new auth user -> profile row (copies names passed at sign-up)
-- In the app, sign up with:  supabase.auth.signUp({ email, password,
--   options: { data: { first_name: '...', last_name: '...' } } })
create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, first_name, last_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'first_name', ''),
    coalesce(new.raw_user_meta_data ->> 'last_name', '')
  )
  on conflict (id) do nothing;
  return new;
end
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- keep profiles.email in sync if the user changes their email
create function private.sync_profile_email() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end
$$;

create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.sync_profile_email();

-- 5.4 leads: default stage on insert; Won stage converts lead -> client
-- RULE (matches the current frontend): once converted, moving a record out of Won
-- does NOT turn it back into a lead. To change that rule, edit this function.
create function private.leads_apply_stage_rules() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_kind public.stage_kind;
begin
  if new.stage_id is null then
    select s.id into new.stage_id
    from public.pipeline_stages s
    where s.workspace_id = new.workspace_id
    order by s.position
    limit 1;
  end if;

  if new.stage_id is not null then
    select s.terminal_type into v_kind
    from public.pipeline_stages s
    where s.id = new.stage_id and s.workspace_id = new.workspace_id;

    if v_kind = 'won' then
      new.record_type  := 'client';
      new.converted_at := coalesce(new.converted_at, now());
    end if;
  end if;

  -- records created directly as clients are marked converted
  if new.record_type = 'client' and new.converted_at is null then
    new.converted_at := now();
  end if;

  return new;
end
$$;

create trigger leads_stage_rules before insert or update of stage_id, record_type on public.leads
  for each row execute function private.leads_apply_stage_rules();

-- 5.5 leads: write stage history
create function private.leads_log_stage() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.stage_id is distinct from old.stage_id then
    insert into public.lead_stage_history (workspace_id, lead_id, from_stage_id, to_stage_id, changed_by)
    values (
      new.workspace_id, new.id,
      case when tg_op = 'UPDATE' then old.stage_id end,
      new.stage_id,
      (select auth.uid())
    );
  end if;
  return null;
end
$$;

create trigger leads_stage_history after insert or update of stage_id on public.leads
  for each row execute function private.leads_log_stage();

-- 5.6 payments: automatically add an entry to the client's activity timeline
create function private.payments_log_activity() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.lead_activities (workspace_id, lead_id, type, title, note, created_by)
  values (
    new.workspace_id, new.lead_id, 'payment',
    'Payment recorded (' || new.status::text || ')',
    coalesce(new.service, 'Payment') || ' — ' ||
      to_char(new.amount_minor / 100.0, 'FM999,999,999,990.00') || ' ' || new.currency,
    new.created_by
  );
  return null;
end
$$;

create trigger payments_activity after insert on public.payments
  for each row execute function private.payments_log_activity();

-- 5.7 messages: keep conversations.last_message_at current
create function private.messages_touch_conversation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.conversations
     set last_message_at = new.sent_at
   where id = new.conversation_id and workspace_id = new.workspace_id;
  return null;
end
$$;

create trigger messages_touch after insert on public.messages
  for each row execute function private.messages_touch_conversation();

-- 5.8 notify a user when a lead or task is assigned to them by someone else
create function private.notify_assignment() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_title text;
  v_href  text;
begin
  if new.owner_id is null
     or new.owner_id is not distinct from (select auth.uid())
     or (tg_op = 'UPDATE' and new.owner_id is not distinct from old.owner_id) then
    return null;
  end if;

  if tg_table_name = 'leads' then
    v_title := 'Lead assigned to you: ' || new.business_name;
    v_href  := '/workspace?tab=leads';
  else
    v_title := 'Task assigned to you: ' || new.title;
    v_href  := '/tasks';
  end if;

  insert into public.notifications (workspace_id, user_id, type, title, href, payload)
  values (new.workspace_id, new.owner_id, 'assignment', v_title, v_href,
          jsonb_build_object('table', tg_table_name, 'id', new.id));
  return null;
end
$$;

create trigger notify_assignment after insert or update of owner_id on public.leads
  for each row execute function private.notify_assignment();
create trigger notify_assignment after insert or update of owner_id on public.tasks
  for each row execute function private.notify_assignment();

-- 5.9 never leave a workspace without an active owner
create function private.protect_last_owner() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'owner' and old.status = 'active'
     and (tg_op = 'DELETE' or new.role <> 'owner' or new.status <> 'active') then
    -- allow when the whole workspace is being deleted
    if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      return coalesce(new, old);
    end if;
    if not exists (
      select 1 from public.workspace_members m
      where m.workspace_id = old.workspace_id and m.role = 'owner' and m.status = 'active'
        and m.user_id <> old.user_id
    ) then
      raise exception 'A workspace must keep at least one active owner. Transfer ownership first.'
        using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end
$$;

create trigger protect_last_owner before update or delete on public.workspace_members
  for each row execute function private.protect_last_owner();

-- 5.10 audit trail for sensitive tables
create function private.audit_row() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_ws  uuid;
  v_row jsonb := to_jsonb(coalesce(new, old));
begin
  v_ws := case when tg_table_name = 'workspaces'
               then (v_row ->> 'id')::uuid
               else (v_row ->> 'workspace_id')::uuid end;
  insert into public.audit_events (workspace_id, actor_id, entity_type, entity_id, action, changes)
  values (
    v_ws, (select auth.uid()), tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'user_id'),
    lower(tg_op),
    case tg_op
      when 'UPDATE' then jsonb_build_object('before', to_jsonb(old), 'after', to_jsonb(new))
      when 'DELETE' then jsonb_build_object('before', to_jsonb(old))
      else jsonb_build_object('after', to_jsonb(new))
    end
  );
  return null;
end
$$;

create trigger audit after insert or update or delete on public.workspace_members
  for each row execute function private.audit_row();
create trigger audit after update or delete on public.payments
  for each row execute function private.audit_row();
create trigger audit after update on public.workspaces
  for each row execute function private.audit_row();


-- =============================================================================
-- PART 6 — ROW LEVEL SECURITY
-- Rule of thumb used below:
--   read   -> any active member of the workspace
--   write  -> owner / admin / member   (viewers are read-only)
--   manage -> owner / admin            (team, stages, deletes of sensitive data)
-- "(select auth.uid())" is written that way on purpose: it is evaluated once per
-- query instead of once per row, which is much faster.
-- =============================================================================
alter table public.profiles                enable row level security;
alter table public.workspaces              enable row level security;
alter table public.workspace_members       enable row level security;
alter table public.invitations             enable row level security;
alter table public.pipeline_stages         enable row level security;
alter table public.leads                   enable row level security;
alter table public.lead_stage_history      enable row level security;
alter table public.lead_activities         enable row level security;
alter table public.tasks                   enable row level security;
alter table public.calendar_events         enable row level security;
alter table public.payments                enable row level security;
alter table public.conversations           enable row level security;
alter table public.messages                enable row level security;
alter table public.conversation_user_state enable row level security;
alter table public.attachments             enable row level security;
alter table public.notifications           enable row level security;
alter table public.saved_analyses          enable row level security;
alter table public.audit_events            enable row level security;

-- ---- profiles: see yourself and people you share a workspace with; edit only yourself
create policy "profiles: read self or teammates" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_workspace(id));

create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
-- (no insert/delete policy: rows are created by trigger and removed with the auth user)

-- ---- workspaces: members read; admins edit; owners delete; creation only via RPC
create policy "workspaces: members read" on public.workspaces
  for select to authenticated using (private.is_member(id));

create policy "workspaces: admins update" on public.workspaces
  for update to authenticated
  using (private.is_admin(id)) with check (private.is_admin(id));

create policy "workspaces: owners delete" on public.workspaces
  for delete to authenticated using (private.is_owner(id));

-- ---- workspace_members: members see the team; admins manage it
create policy "members: read team" on public.workspace_members
  for select to authenticated using (private.is_member(workspace_id));

-- admins may change roles/status/title, but only owners may touch or create owners
create policy "members: admins update" on public.workspace_members
  for update to authenticated
  using (
    private.is_admin(workspace_id)
    and (role <> 'owner' or private.is_owner(workspace_id))
  )
  with check (
    private.is_admin(workspace_id)
    and (role <> 'owner' or private.is_owner(workspace_id))
  );

-- admins remove people; anyone may remove themselves (leave). Last owner is protected by trigger.
create policy "members: remove or leave" on public.workspace_members
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    or (private.is_admin(workspace_id) and (role <> 'owner' or private.is_owner(workspace_id)))
  );
-- (no insert policy: members are added by create_workspace() and accept_invitation())

-- ---- invitations: admins only; created/accepted through RPCs
create policy "invitations: admins read" on public.invitations
  for select to authenticated using (private.is_admin(workspace_id));
create policy "invitations: admins revoke" on public.invitations
  for delete to authenticated using (private.is_admin(workspace_id));

-- ---- pipeline_stages
create policy "stages: members read" on public.pipeline_stages
  for select to authenticated using (private.is_member(workspace_id));
create policy "stages: admins insert" on public.pipeline_stages
  for insert to authenticated with check (private.is_admin(workspace_id));
create policy "stages: admins update" on public.pipeline_stages
  for update to authenticated
  using (private.is_admin(workspace_id)) with check (private.is_admin(workspace_id));
create policy "stages: admins delete" on public.pipeline_stages
  for delete to authenticated using (private.is_admin(workspace_id));

-- ---- leads (and clients)
create policy "leads: members read" on public.leads
  for select to authenticated using (private.is_member(workspace_id));
create policy "leads: writers insert" on public.leads
  for insert to authenticated
  with check (private.can_write(workspace_id) and created_by = (select auth.uid()));
create policy "leads: writers update" on public.leads
  for update to authenticated
  using (private.can_write(workspace_id)) with check (private.can_write(workspace_id));
create policy "leads: admins delete" on public.leads
  for delete to authenticated using (private.is_admin(workspace_id));

-- ---- lead_stage_history: read-only for users (written by trigger)
create policy "stage history: members read" on public.lead_stage_history
  for select to authenticated using (private.is_member(workspace_id));

-- ---- lead_activities: add notes; no editing; admins can delete
create policy "activities: members read" on public.lead_activities
  for select to authenticated using (private.is_member(workspace_id));
create policy "activities: writers insert" on public.lead_activities
  for insert to authenticated
  with check (private.can_write(workspace_id) and created_by = (select auth.uid()));
create policy "activities: admins delete" on public.lead_activities
  for delete to authenticated using (private.is_admin(workspace_id));

-- ---- tasks
create policy "tasks: members read" on public.tasks
  for select to authenticated using (private.is_member(workspace_id));
create policy "tasks: writers insert" on public.tasks
  for insert to authenticated
  with check (private.can_write(workspace_id) and created_by = (select auth.uid()));
create policy "tasks: writers update" on public.tasks
  for update to authenticated
  using (private.can_write(workspace_id)) with check (private.can_write(workspace_id));
create policy "tasks: writers delete" on public.tasks
  for delete to authenticated using (private.can_write(workspace_id));

-- ---- calendar_events
create policy "events: members read" on public.calendar_events
  for select to authenticated using (private.is_member(workspace_id));
create policy "events: writers insert" on public.calendar_events
  for insert to authenticated
  with check (private.can_write(workspace_id) and created_by = (select auth.uid()));
create policy "events: writers update" on public.calendar_events
  for update to authenticated
  using (private.can_write(workspace_id)) with check (private.can_write(workspace_id));
create policy "events: writers delete" on public.calendar_events
  for delete to authenticated using (private.can_write(workspace_id));

-- ---- payments: members record/edit; only admins delete; every change after insert is audited
create policy "payments: members read" on public.payments
  for select to authenticated using (private.is_member(workspace_id));
create policy "payments: writers insert" on public.payments
  for insert to authenticated
  with check (
    private.can_write(workspace_id)
    and created_by = (select auth.uid())
    and source = 'manual'                          -- 'processor' rows come from the server only
  );
create policy "payments: writers update" on public.payments
  for update to authenticated
  using (private.can_write(workspace_id))
  with check (private.can_write(workspace_id) and source = 'manual');
create policy "payments: admins delete" on public.payments
  for delete to authenticated using (private.is_admin(workspace_id));

-- ---- conversations
create policy "conversations: members read" on public.conversations
  for select to authenticated using (private.is_member(workspace_id));
create policy "conversations: writers insert" on public.conversations
  for insert to authenticated
  with check (private.can_write(workspace_id) and created_by = (select auth.uid()));
create policy "conversations: writers update" on public.conversations
  for update to authenticated
  using (private.can_write(workspace_id)) with check (private.can_write(workspace_id));
create policy "conversations: admins delete" on public.conversations
  for delete to authenticated using (private.is_admin(workspace_id));

-- ---- messages: users may only post internal notes or QUEUE outbound messages as themselves.
-- Inbound messages and delivery results are written by the server (service role bypasses RLS).
create policy "messages: members read" on public.messages
  for select to authenticated using (private.is_member(workspace_id));
create policy "messages: writers insert" on public.messages
  for insert to authenticated
  with check (
    private.can_write(workspace_id)
    and sender_id = (select auth.uid())
    and direction in ('internal', 'outbound')
    and delivery_status in ('internal', 'queued')
  );

-- ---- conversation_user_state: strictly your own rows
create policy "conv state: own read" on public.conversation_user_state
  for select to authenticated
  using (user_id = (select auth.uid()) and private.is_member(workspace_id));
create policy "conv state: own insert" on public.conversation_user_state
  for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_member(workspace_id));
create policy "conv state: own update" on public.conversation_user_state
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and private.is_member(workspace_id));
create policy "conv state: own delete" on public.conversation_user_state
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---- attachments
create policy "attachments: members read" on public.attachments
  for select to authenticated using (private.is_member(workspace_id));
create policy "attachments: writers insert" on public.attachments
  for insert to authenticated
  with check (private.can_write(workspace_id) and uploaded_by = (select auth.uid()));
create policy "attachments: uploader or admin delete" on public.attachments
  for delete to authenticated
  using (uploaded_by = (select auth.uid()) or private.is_admin(workspace_id));

-- ---- notifications: yours only; you may only flip read_at (column grant in Part 10)
create policy "notifications: own read" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications: own update" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notifications: own delete" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---- saved_analyses: private to the user who ran them
create policy "analyses: own read" on public.saved_analyses
  for select to authenticated using (user_id = (select auth.uid()));
create policy "analyses: own insert" on public.saved_analyses
  for insert to authenticated
  with check (user_id = (select auth.uid()) and private.can_write(workspace_id));
create policy "analyses: own delete" on public.saved_analyses
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---- audit_events: admins read; nobody writes directly (triggers do)
create policy "audit: admins read" on public.audit_events
  for select to authenticated using (private.is_admin(workspace_id));


-- =============================================================================
-- PART 7 — FUNCTIONS YOUR APP CALLS  (supabase.rpc('name', { ...args }))
-- =============================================================================

-- 7.1 create_workspace: workspace + you as owner + the 5 default pipeline stages.
--     const { data: workspaceId } = await supabase.rpc('create_workspace',
--       { p_name: 'Acme Studio', p_currency: 'NGN', p_timezone: 'Africa/Lagos' })
create function public.create_workspace(
  p_name text,
  p_currency text default 'USD',
  p_timezone text default 'UTC'
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_ws  uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'Workspace name is required' using errcode = '22023';
  end if;
  if length(coalesce(p_currency, '')) <> 3 then
    raise exception 'Currency must be a 3-letter code (e.g. USD, NGN)' using errcode = '22023';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Unknown timezone: %', p_timezone using errcode = '22023';
  end if;

  insert into public.workspaces (name, currency, timezone, created_by)
  values (trim(p_name), upper(p_currency), p_timezone, v_uid)
  returning id into v_ws;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_ws, v_uid, 'owner');

  insert into public.pipeline_stages (workspace_id, name, position, terminal_type) values
    (v_ws, 'New',       1, 'open'),
    (v_ws, 'Contacted', 2, 'open'),
    (v_ws, 'Qualified', 3, 'open'),
    (v_ws, 'Proposal',  4, 'open'),
    (v_ws, 'Won',       5, 'won');

  update public.profiles set last_workspace_id = v_ws where id = v_uid;
  return v_ws;
end
$$;

-- 7.2 create_invitation: admins invite by email. Returns the RAW token ONCE.
--     Your server (not the browser) should email the link, e.g.
--     https://yourapp.com/invite?token=<token>
create function public.create_invitation(
  p_workspace uuid,
  p_email text,
  p_role public.member_role default 'member'
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not private.is_admin(p_workspace) then
    raise exception 'Only admins can invite people' using errcode = '42501';
  end if;
  if p_role = 'owner' and not private.is_owner(p_workspace) then
    raise exception 'Only owners can invite another owner' using errcode = '42501';
  end if;
  if position('@' in coalesce(p_email, '')) = 0 then
    raise exception 'A valid email is required' using errcode = '22023';
  end if;

  insert into public.invitations (workspace_id, email, role, token_hash, invited_by)
  values (
    p_workspace, lower(trim(p_email)), p_role,
    encode(extensions.digest(v_token, 'sha256'), 'hex'),
    (select auth.uid())
  )
  on conflict (workspace_id, (lower(email))) where accepted_at is null
  do update set role = excluded.role,
                token_hash = excluded.token_hash,
                expires_at = now() + interval '7 days',
                invited_by = excluded.invited_by;

  return v_token;
end
$$;

-- 7.3 accept_invitation: the signed-in user (whose email matches) joins the workspace.
create function public.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_email text;
  v_inv   public.invitations;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  select lower(email) into v_email from public.profiles where id = v_uid;

  select * into v_inv
  from public.invitations i
  where i.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and i.accepted_at is null
    and i.expires_at > now()
  for update;

  if not found or lower(v_inv.email) <> v_email then
    raise exception 'Invitation is invalid, expired, or for a different email address'
      using errcode = '42501';
  end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (v_inv.workspace_id, v_uid, v_inv.role)
  on conflict (workspace_id, user_id) do update set status = 'active';

  update public.invitations set accepted_at = now() where id = v_inv.id;
  update public.profiles set last_workspace_id = v_inv.workspace_id where id = v_uid;
  return v_inv.workspace_id;
end
$$;

-- 7.4 dashboard_summary: one call for the Dashboard / Workspace overview numbers.
--     Runs with YOUR permissions, so RLS still applies.
--     const { data } = await supabase.rpc('dashboard_summary', { p_workspace: id })
create function public.dashboard_summary(p_workspace uuid) returns jsonb
language plpgsql stable set search_path = ''
as $$
declare
  v_tz    text;
  v_today date;
  v_out   jsonb;
begin
  select w.timezone into v_tz from public.workspaces w where w.id = p_workspace;
  if v_tz is null then
    raise exception 'Workspace not found or no access' using errcode = '42501';
  end if;
  v_today := (now() at time zone v_tz)::date;

  select jsonb_build_object(
    'open_leads',        count(*) filter (where l.record_type = 'lead'),
    'clients',           count(*) filter (where l.record_type = 'client'),
    'priority_leads',    count(*) filter (where l.record_type = 'lead' and l.priority),
    'pipeline_value_minor',
                         coalesce(sum(l.value_minor) filter (where l.record_type = 'lead'), 0),
    'follow_ups_due',    count(*) filter (where l.record_type = 'lead' and l.follow_up_date <= v_today),
    'unassigned_leads',  count(*) filter (where l.record_type = 'lead' and l.owner_id is null)
  ) into v_out
  from public.leads l
  where l.workspace_id = p_workspace;

  return v_out || (
    select jsonb_build_object(
      'tasks_open',     count(*) filter (where t.completed_at is null),
      'tasks_due_today',count(*) filter (where t.completed_at is null and t.due_date = v_today),
      'tasks_overdue',  count(*) filter (where t.completed_at is null and t.due_date < v_today),
      'tasks_done',     count(*) filter (where t.completed_at is not null)
    )
    from public.tasks t where t.workspace_id = p_workspace
  ) || (
    select jsonb_build_object(
      'payments_paid_minor',    coalesce(sum(p.amount_minor) filter (where p.status = 'paid'), 0),
      'payments_expected_minor',coalesce(sum(p.amount_minor) filter (where p.status = 'expected'), 0),
      'payments_overdue_minor', coalesce(sum(p.amount_minor) filter (where p.status = 'overdue'), 0)
    )
    from public.payments p where p.workspace_id = p_workspace
  ) || (
    select jsonb_build_object(
      'unread_notifications', count(*)
    )
    from public.notifications n
    where n.user_id = (select auth.uid()) and n.workspace_id = p_workspace and n.read_at is null
  );
end
$$;

-- Only signed-in users may call the functions above.
revoke all on function public.create_workspace(text, text, text)               from public, anon;
revoke all on function public.create_invitation(uuid, text, public.member_role) from public, anon;
revoke all on function public.accept_invitation(text)                           from public, anon;
revoke all on function public.dashboard_summary(uuid)                           from public, anon;
grant execute on function public.create_workspace(text, text, text)               to authenticated;
grant execute on function public.create_invitation(uuid, text, public.member_role) to authenticated;
grant execute on function public.accept_invitation(text)                           to authenticated;
grant execute on function public.dashboard_summary(uuid)                           to authenticated;


-- =============================================================================
-- PART 8 — CALENDAR VIEW  (replaces syncTaskCalendar)
-- security_invoker = on means the view obeys the caller's RLS, not the owner's.
-- Query:  supabase.from('calendar_items').select('*')
--           .gte('starts_at', from).lt('starts_at', to).order('starts_at')
-- =============================================================================
create view public.calendar_items with (security_invoker = true) as
  select
    e.id,
    e.workspace_id,
    'event'::text         as item_type,
    e.kind::text          as kind,
    e.title,
    e.description,
    e.lead_id,
    e.owner_id,
    e.starts_at,
    e.ends_at,
    null::uuid            as task_id
  from public.calendar_events e
  union all
  select
    t.id,
    t.workspace_id,
    'task'::text,
    'task'::text,
    t.title,
    t.detail,
    t.lead_id,
    t.owner_id,
    ((t.due_date + coalesce(t.due_time, time '09:00')) at time zone w.timezone),
    null::timestamptz,
    t.id
  from public.tasks t
  join public.workspaces w on w.id = t.workspace_id
  where t.completed_at is null and t.due_date is not null;


-- =============================================================================
-- PART 9 — STORAGE  (profile photos + attachments)
-- avatars      path:  <user_id>/<file>             you manage your own folder
-- attachments  path:  <workspace_id>/<anything>    workspace members only
-- Files are limited to 5 MB (avatars) / 25 MB (attachments).
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', false, 5242880,
     array['image/png','image/jpeg','image/webp','image/gif']),
  ('attachments', 'attachments', false, 26214400, null)
on conflict (id) do nothing;

-- avatars: any signed-in user can view (so teammates see each other); only you change yours
create policy "avatars: read" on storage.objects
  for select to authenticated using (bucket_id = 'avatars');
create policy "avatars: upload own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: update own" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- attachments: first folder must be a workspace you belong to
create policy "attachments: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'attachments'
         and private.is_member(private.try_uuid((storage.foldername(name))[1])));
create policy "attachments: writers upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'attachments'
              and private.can_write(private.try_uuid((storage.foldername(name))[1])));
create policy "attachments: admins delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'attachments'
         and private.is_admin(private.try_uuid((storage.foldername(name))[1])));


-- =============================================================================
-- PART 10 — GRANTS AND LOCKDOWN
-- Anonymous (not signed-in) visitors get NO access to any app table.
-- Signed-in users get table access, which RLS then narrows row by row.
-- =============================================================================
revoke all on all tables    in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;

-- Append-only / server-written tables: users can read but never write directly.
revoke insert, update, delete on public.lead_stage_history from authenticated;
revoke insert, update, delete on public.audit_events       from authenticated;
revoke insert                 on public.workspaces         from authenticated;
revoke insert                 on public.workspace_members  from authenticated;
-- admins may change only role / status / job_title of a member (never user_id etc.)
revoke update on public.workspace_members from authenticated;
grant  update (role, status, job_title) on public.workspace_members to authenticated;
revoke insert, update         on public.invitations        from authenticated;
revoke insert                 on public.profiles           from authenticated;
revoke delete                 on public.profiles           from authenticated;

-- Notifications: the app may only mark them read.
revoke insert, update on public.notifications from authenticated;
grant  update (read_at) on public.notifications to authenticated;

-- Profiles: users may edit their own details, but never id/email (email is synced from Auth).
revoke update on public.profiles from authenticated;
grant  update (first_name, last_name, phone, timezone, avatar_path, theme,
               email_updates, weekly_digest, product_tips, last_workspace_id)
  on public.profiles to authenticated;

-- Messages are immutable for users (delivery status changes come from the server).
revoke update, delete on public.messages from authenticated;

-- The calendar view is read-only.
revoke insert, update, delete on public.calendar_items from authenticated;


-- =============================================================================
-- PART 11 — OPTIONAL: REALTIME  (live updates in the UI)
-- Safe to skip at first. Enables Supabase Realtime for these tables; RLS still
-- decides which rows each user receives.
-- =============================================================================
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.leads, public.tasks, public.calendar_events,
      public.messages, public.notifications;
  end if;
end
$$;

reset check_function_bodies;

-- =============================================================================
-- END OF FILE
-- AFTER RUNNING: see the "TESTING CHECKLIST" in the chat reply / your guide.
-- Always test with TWO accounts in TWO workspaces before using real data.
-- =============================================================================
