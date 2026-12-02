-- Security hardening from the 2 Dec 2026 review.
-- 1. Pin the search path of the one function that did not set it.
-- 2. Remove table privileges the app never uses (TRUNCATE, REFERENCES, TRIGGER) from
--    the API roles. TRUNCATE in particular ignores RLS. SELECT/INSERT/UPDATE/DELETE are
--    untouched, so RLS policies keep working exactly as before.

alter function public.tasktrack_is_pen_paper(text, text) set search_path = pg_catalog, public;

do $$
declare
  t record;
begin
  for t in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', t.relname);
  end loop;
end $$;

-- Tables created later by the postgres role do not get these privileges either.
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;
