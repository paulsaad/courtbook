-- Staging device fixtures: end of the remove transaction. Only the fixture accounts and their bare profiles may remain
-- (deleted next through the admin API); every real row must be exactly as before.
\set ON_ERROR_STOP 1
select pg_temp.fx_build();
select pg_temp.fx_snap('after');
select pg_temp.fx_same('before', 'after');
do $$ begin
  if exists (select 1 from fx_row where tbl not in ('auth.users'::regclass, 'public.profiles'::regclass)) then
    raise exception 'refusing: fixture rows remain outside the accounts';
  end if;
end $$;
