-- Flowbase: Businesses as their own record, next to Leads and Clients.
--
--   * record_type gets a third value, 'business'.
--   * A business can belong to a client (parent_id) or stand alone.
--   * A lead that is won becomes a client or a business (the app asks which).
--     Moving a lead to a Won stage without saying which still makes it a client, as before.
--
-- Safe to run more than once.
-- If Supabase says the new value "must be committed before it can be used",
-- run the first statement on its own, then run the rest.

alter type public.record_type add value if not exists 'business';

-- ---------------------------------------------------------------- owner client
alter table public.leads add column if not exists parent_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'leads_parent_fk') then
    alter table public.leads
      add constraint leads_parent_fk foreign key (workspace_id, parent_id)
      references public.leads (workspace_id, id) on delete set null (parent_id);
  end if;
end
$$;

create index if not exists leads_parent_idx on public.leads (workspace_id, parent_id) where parent_id is not null;

comment on column public.leads.parent_id is
  'For a business: the client who owns it. Empty for a business that stands alone, and for leads and clients.';

-- ---------------------------------------------------------------- stage and type rules
create or replace function private.leads_apply_stage_rules() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_kind   public.stage_kind;
  v_parent public.record_type;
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
      -- a won lead becomes a client unless it was already made a business
      if new.record_type::text = 'lead' then
        new.record_type := 'client';
      end if;
      new.converted_at := coalesce(new.converted_at, now());
    end if;
  end if;

  -- records created directly as clients or businesses are marked converted
  if new.record_type::text in ('client', 'business') and new.converted_at is null then
    new.converted_at := now();
  end if;

  -- only a business can have an owner, and the owner must be a client
  if new.record_type::text <> 'business' then
    new.parent_id := null;
  elsif new.parent_id is not null then
    if new.parent_id = new.id then
      raise exception 'A business cannot own itself' using errcode = '23514';
    end if;
    select l.record_type into v_parent
    from public.leads l
    where l.id = new.parent_id and l.workspace_id = new.workspace_id;
    if v_parent is null or v_parent::text <> 'client' then
      raise exception 'A business can only belong to a client' using errcode = '23514';
    end if;
  end if;

  return new;
end
$$;

drop trigger if exists leads_stage_rules on public.leads;
create trigger leads_stage_rules before insert or update of stage_id, record_type, parent_id on public.leads
  for each row execute function private.leads_apply_stage_rules();

-- When a client stops being a client, its businesses stand alone.
create or replace function private.leads_release_businesses() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.record_type::text = 'client' and new.record_type::text <> 'client' then
    update public.leads set parent_id = null
    where workspace_id = new.workspace_id and parent_id = new.id;
  end if;
  return null;
end
$$;

drop trigger if exists leads_release_businesses on public.leads;
create trigger leads_release_businesses after update of record_type on public.leads
  for each row execute function private.leads_release_businesses();
