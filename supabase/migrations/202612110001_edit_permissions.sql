-- Flowbase: edit permissions (Dec 2026)
-- Run this once in the Supabase SQL editor.
--
-- What it changes
--   * Owners and admins can edit and delete everything in their workspace.
--   * Members can still ADD leads, notes, tasks, events and payments, but they can
--     only EDIT or DELETE records after an admin turns on "Can edit records" for them.
--   * Members can still tick off / update tasks and calendar events assigned to them.
--   * Viewers stay read-only.
--   * Work notes in a client's activity history can now be edited (they could only be
--     added or deleted before).
--   * Two new functions: request_edit_access() lets a member ask the admins, and
--     set_member_edit_access() lets an admin switch the permission on or off.

-- 1) Per-member switch ----------------------------------------------------------
alter table public.workspace_members
  add column if not exists can_edit boolean not null default false;

-- 2) Helper: may the signed-in user change or delete records? -------------------
create or replace function private.can_edit(ws uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select m.role in ('owner', 'admin') or (m.role = 'member' and m.can_edit)
    from public.workspace_members m
    where m.workspace_id = ws
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  ), false)
$$;
revoke all on function private.can_edit(uuid) from public, anon;
grant execute on function private.can_edit(uuid) to authenticated;

-- 3) Leads / clients ------------------------------------------------------------
drop policy if exists "leads: writers update" on public.leads;
drop policy if exists "leads: editors update" on public.leads;
create policy "leads: editors update" on public.leads
  for update to authenticated
  using (private.can_edit(workspace_id)) with check (private.can_edit(workspace_id));

drop policy if exists "leads: admins delete" on public.leads;
drop policy if exists "leads: editors delete" on public.leads;
create policy "leads: editors delete" on public.leads
  for delete to authenticated using (private.can_edit(workspace_id));

-- 4) Activity history -----------------------------------------------------------
drop policy if exists "activities: writers delete work notes" on public.lead_activities;
drop policy if exists "activities: editors delete" on public.lead_activities;
create policy "activities: editors delete" on public.lead_activities
  for delete to authenticated
  using (private.can_edit(workspace_id) and type in ('work', 'note'));

drop policy if exists "activities: editors update" on public.lead_activities;
create policy "activities: editors update" on public.lead_activities
  for update to authenticated
  using (private.can_edit(workspace_id) and type in ('work', 'note'))
  with check (private.can_edit(workspace_id) and type in ('work', 'note'));
grant update (title, note) on public.lead_activities to authenticated;
-- ("activities: admins delete" from the main schema stays, so admins can still
--  remove payment/system entries.)

-- 5) Tasks and calendar events: editors, or the person they are assigned to ------
drop policy if exists "tasks: writers update" on public.tasks;
drop policy if exists "tasks: editors or assignee update" on public.tasks;
create policy "tasks: editors or assignee update" on public.tasks
  for update to authenticated
  using (private.can_edit(workspace_id) or (private.can_write(workspace_id) and owner_id = (select auth.uid())))
  with check (private.can_edit(workspace_id) or (private.can_write(workspace_id) and owner_id = (select auth.uid())));

drop policy if exists "tasks: writers delete" on public.tasks;
drop policy if exists "tasks: editors delete" on public.tasks;
create policy "tasks: editors delete" on public.tasks
  for delete to authenticated using (private.can_edit(workspace_id));

drop policy if exists "events: writers update" on public.calendar_events;
drop policy if exists "events: editors or owner update" on public.calendar_events;
create policy "events: editors or owner update" on public.calendar_events
  for update to authenticated
  using (private.can_edit(workspace_id) or (private.can_write(workspace_id) and owner_id = (select auth.uid())))
  with check (private.can_edit(workspace_id) or (private.can_write(workspace_id) and owner_id = (select auth.uid())));

drop policy if exists "events: writers delete" on public.calendar_events;
drop policy if exists "events: editors delete" on public.calendar_events;
create policy "events: editors delete" on public.calendar_events
  for delete to authenticated using (private.can_edit(workspace_id));

-- 6) Payments -------------------------------------------------------------------
drop policy if exists "payments: writers update" on public.payments;
drop policy if exists "payments: editors update" on public.payments;
create policy "payments: editors update" on public.payments
  for update to authenticated
  using (private.can_edit(workspace_id))
  with check (private.can_edit(workspace_id) and source = 'manual');

drop policy if exists "payments: writers delete" on public.payments;
drop policy if exists "payments: admins delete" on public.payments;
drop policy if exists "payments: editors delete" on public.payments;
create policy "payments: editors delete" on public.payments
  for delete to authenticated using (private.can_edit(workspace_id));

-- 7) Admin switch ---------------------------------------------------------------
create or replace function public.set_member_edit_access(p_workspace uuid, p_user uuid, p_allowed boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin(p_workspace) then
    raise exception 'Only workspace owners and admins can change edit access.' using errcode = '42501';
  end if;
  update public.workspace_members
     set can_edit = coalesce(p_allowed, false)
   where workspace_id = p_workspace and user_id = p_user and role = 'member';

  if coalesce(p_allowed, false) then
    insert into public.notifications (workspace_id, user_id, type, title, detail, href)
    values (p_workspace, p_user, 'permission', 'You can now edit records',
            'An admin gave you permission to edit and delete records in this workspace.', '/workspace');
  end if;
end;
$$;
revoke all on function public.set_member_edit_access(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_member_edit_access(uuid, uuid, boolean) to authenticated;

-- 8) Member request -------------------------------------------------------------
create or replace function public.request_edit_access(p_workspace uuid, p_detail text default null)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  requester text;
  sent integer;
begin
  if not private.can_write(p_workspace) then
    raise exception 'Only active workspace members can ask for edit access.' using errcode = '42501';
  end if;
  if private.can_edit(p_workspace) then
    return 0;
  end if;

  select coalesce(nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.email, 'A teammate')
    into requester
    from public.profiles p where p.id = (select auth.uid());

  -- one open request per member per hour is plenty
  if exists (
    select 1 from public.notifications n
    where n.workspace_id = p_workspace and n.type = 'edit_request'
      and n.payload ->> 'requester' = (select auth.uid())::text
      and n.created_at > now() - interval '1 hour'
  ) then
    return 0;
  end if;

  insert into public.notifications (workspace_id, user_id, type, title, detail, href, payload)
  select p_workspace, m.user_id, 'edit_request',
         requester || ' is asking for edit access',
         left(coalesce(nullif(trim(p_detail), ''), 'They would like to edit or delete records in this workspace.'), 300),
         '/team',
         jsonb_build_object('requester', (select auth.uid()))
    from public.workspace_members m
   where m.workspace_id = p_workspace and m.status = 'active' and m.role in ('owner', 'admin');
  get diagnostics sent = row_count;
  return sent;
end;
$$;
revoke all on function public.request_edit_access(uuid, text) from public, anon;
grant execute on function public.request_edit_access(uuid, text) to authenticated;
