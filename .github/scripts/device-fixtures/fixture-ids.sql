-- Staging device fixtures: the ONLY accounts and clubs the fixtures may own, each account with its ONE assigned email
-- (Main, 9 Dec; Paul's review). Session-only helpers in pg_temp; loaded before guard.sql and closure.sql in every
-- session. accounts.mjs carries the same five pairs; the rehearsal checks that both lists are equal.
\set ON_ERROR_STOP 1
create or replace function pg_temp.fx_accounts() returns table (id uuid, email text) language sql immutable as $$
  values ('de00000a-0000-4000-8000-0000000000da'::uuid, 'device.alpha@courtbook.test'),
         ('de00000b-0000-4000-8000-0000000000db'::uuid, 'device.bravo@courtbook.test'),
         ('de00000c-0000-4000-8000-0000000000dc'::uuid, 'device.charlie@courtbook.test'),
         ('de00000d-0000-4000-8000-0000000000dd'::uuid, 'device.staff@courtbook.test'),
         ('de00000e-0000-4000-8000-0000000000de'::uuid, 'device.admin@courtbook.test')
$$;
create or replace function pg_temp.fx_club_ids() returns setof uuid language sql immutable as $$
  values ('de0000c1-0000-4000-8000-0000000000c1'::uuid), ('de0000c2-0000-4000-8000-0000000000c2'::uuid)
$$;
-- the longest an access token issued before 'retire' may stay valid (Supabase's JWT expiry; accounts.mjs tokenlife
-- measures it on staging and refuses retire if longer), plus a margin for clock differences
create or replace function pg_temp.fx_token_wait() returns interval language sql immutable as $$
  select interval '3600 seconds' + interval '300 seconds'
$$;
-- every account in the fixture namespace must be one of the five, with exactly its assigned email (not another
-- fixture's email, not empty)
create or replace function pg_temp.fx_mapping_check(stage text) returns void language plpgsql as $$
declare n int;
begin
  select count(*) into n from auth.users u
   where u.id::text like 'de00000_-0000-4000-8000-0000000000d_'
     and not exists (select 1 from pg_temp.fx_accounts() a where a.id = u.id and lower(coalesce(u.email, '')) = a.email);
  if n > 0 then
    raise exception 'refusing (%): % account(s) in the fixture namespace are not exactly a fixture id with its own assigned email; nothing was changed', stage, n;
  end if;
end $$;
