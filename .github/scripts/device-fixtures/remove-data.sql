-- Staging device fixtures: delete every fixture row in public (closure.sql's fx_row), and nothing else. Run inside the
-- load or remove transaction, after guard.sql, closure.sql, pg_temp.fx_lock(), pg_temp.fx_build(), the cross-boundary
-- refusal and the 'before' snapshot. The fixture profiles stay (their accounts are deleted afterwards through Supabase
-- Auth's admin API, which deletes the profile with them); the fixture admin loses its admin role here, because 0079's
-- profiles_delete_guard refuses to delete an admin ("remove the role first"); the guard itself is not touched.
-- Tables are tried in turn; a table whose rows are still referenced is retried after the others. Deletes can fire
-- triggers that write new rows naming fixtures (push_events): the closure is rebuilt and the round repeated.
\set ON_ERROR_STOP 1
do $$
declare t regclass; pass int; round int; left_ text; n bigint;
begin
  update profiles set roles = array_remove(roles, 'admin')
   where id::text in (select key from fx_row where tbl = 'auth.users'::regclass) and 'admin' = any (roles);
  for round in 1..3 loop
    for pass in 1..20 loop
      n := 0;
      for t in select distinct tbl from fx_row where tbl not in ('auth.users'::regclass, 'public.profiles'::regclass) order by 1 loop
        begin
          n := n + pg_temp.fx_delete(t);
        exception when foreign_key_violation then null;   -- still referenced by a later table: next pass
        end;
      end loop;
      perform pg_temp.fx_build();
      exit when not exists (select 1 from fx_row where tbl not in ('auth.users'::regclass, 'public.profiles'::regclass)) or n = 0;
    end loop;
    exit when not exists (select 1 from fx_row where tbl not in ('auth.users'::regclass, 'public.profiles'::regclass));
  end loop;
  select string_agg(tbl::text || ' ' || c, ', ') into left_ from
    (select tbl, count(*) c from fx_row where tbl not in ('auth.users'::regclass, 'public.profiles'::regclass) group by tbl) z;
  if left_ is not null then raise exception 'refusing: fixture rows could not be removed (%); rolled back', left_; end if;
end $$;
