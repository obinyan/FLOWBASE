-- OPTIONAL: run in Supabase -> SQL Editor.
-- Makes "Continue with Google" accounts get their name too (Google sends 'full_name', not first/last).
-- Email sign-ups already work without this.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_full  text := coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '');
  v_first text := coalesce(nullif(new.raw_user_meta_data ->> 'first_name', ''), nullif(split_part(v_full, ' ', 1), ''), '');
  v_last  text := coalesce(nullif(new.raw_user_meta_data ->> 'last_name', ''),
                           nullif(trim(substr(v_full, length(split_part(v_full, ' ', 1)) + 1)), ''), '');
begin
  insert into public.profiles (id, email, first_name, last_name)
  values (new.id, new.email, v_first, v_last)
  on conflict (id) do nothing;
  return new;
end
$$;
