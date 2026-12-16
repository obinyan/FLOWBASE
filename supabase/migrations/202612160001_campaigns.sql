-- Flowbase: Campaigns by email, SMS and WhatsApp.
--
--   * campaigns            one message sent to a chosen group of leads, clients or businesses
--   * campaign_recipients  who each campaign went to, and whether it reached them
--   * leads.marketing_opt_out  people who asked not to get campaigns (set from the record,
--                              or by the unsubscribe link in campaign emails)
--
-- Who can do what:
--   * anyone who can add records (owner, admin, member) can write a draft campaign;
--   * owners and admins send or schedule it (enforced below, not just hidden in the app);
--   * everyone in the workspace can see campaigns and their results.
--
-- Sending itself happens on the server (app/api/campaigns), through Resend (email),
-- Termii (SMS) and the WhatsApp Cloud API. Nothing sends until those are set in Vercel.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------- types
do $$ begin
  create type public.campaign_channel as enum ('email', 'sms', 'whatsapp');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.campaign_status as enum ('draft', 'scheduled', 'sending', 'sent', 'failed', 'cancelled');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- opt-out on records
alter table public.leads add column if not exists marketing_opt_out boolean not null default false;
alter table public.leads add column if not exists opted_out_at timestamptz;

comment on column public.leads.marketing_opt_out is 'True when this person asked not to receive campaigns. Campaigns skip them.';

-- ---------------------------------------------------------------- campaigns
create table if not exists public.campaigns (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces(id) on delete cascade,
  name               text not null check (char_length(trim(name)) between 1 and 120),
  channel            public.campaign_channel not null default 'email',
  subject            text check (subject is null or char_length(subject) <= 200),
  body               text not null default '' check (char_length(body) <= 10000),
  whatsapp_template  text check (whatsapp_template is null or char_length(whatsapp_template) <= 200),
  whatsapp_language  text not null default 'en' check (char_length(whatsapp_language) <= 12),
  whatsapp_first_name boolean not null default true,
  audience           jsonb not null default '{}'::jsonb,
  status             public.campaign_status not null default 'draft',
  scheduled_at       timestamptz,
  started_at         timestamptz,
  finished_at        timestamptz,
  total_count        integer not null default 0,
  sent_count         integer not null default 0,
  failed_count       integer not null default 0,
  skipped_count      integer not null default 0,
  last_error         text,
  sent_by            uuid references public.profiles(id) on delete set null,
  created_by         uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (workspace_id, id)
);

create index if not exists campaigns_workspace_idx on public.campaigns (workspace_id, created_at desc);
create index if not exists campaigns_due_idx on public.campaigns (scheduled_at) where status = 'scheduled';
create index if not exists campaigns_sending_idx on public.campaigns (started_at) where status = 'sending';

create table if not exists public.campaign_recipients (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null,
  campaign_id   uuid not null,
  lead_id       uuid references public.leads(id) on delete set null,
  name          text,
  address       text not null,
  status        text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  claimed_at    timestamptz,
  error         text,
  provider_id   text,
  sent_at       timestamptz,
  created_at    timestamptz not null default now(),
  unique (campaign_id, address),
  foreign key (workspace_id, campaign_id) references public.campaigns (workspace_id, id) on delete cascade
);

create index if not exists campaign_recipients_pending_idx on public.campaign_recipients (campaign_id) where status = 'pending';
create index if not exists campaign_recipients_lead_idx on public.campaign_recipients (lead_id);

-- Hand the next batch of recipients to one sender, so two senders never message the same person.
-- A batch left half-done for 5 minutes (a crashed send) is handed out again.
create or replace function public.claim_campaign_recipients(p_campaign uuid, p_limit integer default 25)
returns setof public.campaign_recipients
language sql volatile security invoker set search_path = ''
as $$
  update public.campaign_recipients r
     set status = 'sending', claimed_at = now()
   where r.id in (
     select c.id from public.campaign_recipients c
      where c.campaign_id = p_campaign
        and (c.status = 'pending' or (c.status = 'sending' and c.claimed_at < now() - interval '5 minutes'))
      order by c.created_at, c.id
      limit greatest(1, least(coalesce(p_limit, 25), 100))
      for update skip locked)
  returning r.*
$$;
revoke all on function public.claim_campaign_recipients(uuid, integer) from public, anon;
grant execute on function public.claim_campaign_recipients(uuid, integer) to authenticated, service_role;

-- ---------------------------------------------------------------- rules
create or replace function private.campaigns_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- The server (service key, no signed-in user) may do anything; it runs scheduled sends.
  if (select auth.uid()) is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'New campaigns start as drafts' using errcode = '42501';
    end if;
    new.total_count := 0; new.sent_count := 0; new.failed_count := 0; new.skipped_count := 0;
    new.started_at := null; new.finished_at := null; new.sent_by := null; new.last_error := null;
    return new;
  end if;

  -- After sending has started, the message and audience are fixed.
  if old.status in ('sending', 'sent', 'failed') then
    if new.name is distinct from old.name and new.status = old.status
       and new.channel = old.channel and new.body = old.body
       and new.subject is not distinct from old.subject and new.audience = old.audience then
      return new; -- renaming is fine
    end if;
    if not private.is_admin(new.workspace_id) then
      raise exception 'Only owners and admins can change a campaign that has been sent' using errcode = '42501';
    end if;
    return new;
  end if;

  -- Scheduling, sending and cancelling are for owners and admins.
  if new.status is distinct from old.status and new.status <> 'draft' and not private.is_admin(new.workspace_id) then
    raise exception 'Only owners and admins can send or schedule campaigns' using errcode = '42501';
  end if;
  if new.status = 'scheduled' and new.scheduled_at is null then
    raise exception 'Choose when to send the campaign' using errcode = '23514';
  end if;
  if new.status = 'draft' then
    new.scheduled_at := null;
  end if;
  return new;
end
$$;

drop trigger if exists campaigns_guard on public.campaigns;
create trigger campaigns_guard before insert or update on public.campaigns
  for each row execute function private.campaigns_guard();

drop trigger if exists campaigns_updated_at on public.campaigns;
create trigger campaigns_updated_at before update on public.campaigns
  for each row execute function private.set_updated_at();

drop trigger if exists campaigns_lock_workspace on public.campaigns;
create trigger campaigns_lock_workspace before update on public.campaigns
  for each row execute function private.lock_workspace_id();

-- ---------------------------------------------------------------- row-level security
alter table public.campaigns enable row level security;
alter table public.campaign_recipients enable row level security;

drop policy if exists "campaigns: members read" on public.campaigns;
create policy "campaigns: members read" on public.campaigns
  for select to authenticated using (private.is_member(workspace_id));

drop policy if exists "campaigns: writers insert" on public.campaigns;
create policy "campaigns: writers insert" on public.campaigns
  for insert to authenticated
  with check (private.can_write(workspace_id) and created_by = (select auth.uid()));

drop policy if exists "campaigns: editors update" on public.campaigns;
create policy "campaigns: editors update" on public.campaigns
  for update to authenticated
  using (private.can_edit(workspace_id) or (created_by = (select auth.uid()) and private.can_write(workspace_id) and status = 'draft'))
  with check (private.can_edit(workspace_id) or (created_by = (select auth.uid()) and private.can_write(workspace_id)));

drop policy if exists "campaigns: editors delete" on public.campaigns;
create policy "campaigns: editors delete" on public.campaigns
  for delete to authenticated
  using (status <> 'sending' and (private.can_edit(workspace_id) or (created_by = (select auth.uid()) and status = 'draft')));

drop policy if exists "campaign recipients: members read" on public.campaign_recipients;
create policy "campaign recipients: members read" on public.campaign_recipients
  for select to authenticated using (private.is_member(workspace_id));

drop policy if exists "campaign recipients: admins write" on public.campaign_recipients;
create policy "campaign recipients: admins write" on public.campaign_recipients
  for insert to authenticated with check (private.is_admin(workspace_id));

drop policy if exists "campaign recipients: admins update" on public.campaign_recipients;
create policy "campaign recipients: admins update" on public.campaign_recipients
  for update to authenticated using (private.is_admin(workspace_id)) with check (private.is_admin(workspace_id));

grant select, insert, update, delete on public.campaigns to authenticated;
grant select, insert, update on public.campaign_recipients to authenticated;

-- Live updates so a campaign's progress shows for everyone.
do $$ begin
  alter publication supabase_realtime add table public.campaigns;
exception when others then null; end $$;
