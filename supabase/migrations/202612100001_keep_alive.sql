-- Keep-alive function for the GitHub Action in .github/workflows/supabase-keep-alive.yml.
-- Run once in the Supabase SQL Editor. It reads no tables and returns only the server time,
-- so it exposes nothing; it exists because Flowbase locks every other function away from anon.
create or replace function public.keep_alive()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select now() $$;

revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;
