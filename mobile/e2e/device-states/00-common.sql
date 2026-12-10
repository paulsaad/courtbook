-- Device acceptance starting states: COMMON part (accounts and clubs every scenario uses).
-- SYNTHETIC ONLY: fixed ids in the "de" namespace, names starting "Device", emails at courtbook.test (a reserved
-- test domain, RFC 2606 style; no mail is ever sent). No phone numbers, no real person.
-- Fixture contract (Aux + Main, 9 Dec): fixtures.json in this folder lists the version, the scenarios each target may
-- load, the five id/email pairs, the two club ids, the schema it needs and every file's sha256.
-- Refuses to run unless the loader marked the target as the disposable local database (load.sh). Not for staging:
-- applying any of this to staging is a separate step that needs Paul's explicit authorization (README.md).
\set ON_ERROR_STOP 1
do $$ begin
  if current_setting('courtbook.fixture_target', true) = 'local-disposable' and current_database() = 'courtbook_api' then
    null;   -- the local loader (load.sh), unchanged
  elsif current_setting('courtbook.fixture_target', true) = 'staging-reviewed'
        and current_setting('courtbook.fixture_authorized', true) = 'load device fixtures on staging'
        and to_regclass('staging_meta.applied') is not null and current_database() <> 'courtbook_api' then
    null;   -- Main's reviewed staging workflow (#378): identity, guard, isolation and the five email accounts are its own
  else
    raise exception 'refusing: device states load only into the disposable local database (courtbook_api via load.sh), or into staging through the reviewed workflow';
  end if;
end $$;
-- the fixture version: the loader must say which version it reviewed (load.sh and Main's workflow pass
-- courtbook.fixture_version from fixtures.json). Staging requires it; a different or unknown version is refused.
do $$
declare want constant text := 'dfx-080-c9.1'; got text := current_setting('courtbook.fixture_version', true);
begin
  if coalesce(got, '') = '' and current_setting('courtbook.fixture_target', true) = 'staging-reviewed' then
    raise exception 'refusing: the staging loader did not name the fixture version (want %)', want;
  end if;
  if coalesce(got, '') <> '' and got <> want then
    raise exception 'refusing: fixture version % is not supported by these files (they are %); nothing was changed', got, want;
  end if;
end $$;
-- the schema these states need. Staging: the 0.8.0 release up to 0135 and the functions every scenario calls, so a
-- staging that is behind (or ahead with a changed contract) fails here, before any row is written.
do $$
declare f text; missing text[] := '{}';
begin
  if current_setting('courtbook.fixture_target', true) = 'staging-reviewed' then
    if not exists (select 1 from staging_meta.applied where name like '0135\_%') then
      raise exception 'refusing: staging is not at 0135 (the fixtures are for the 0.8.0 release)';
    end if;
    foreach f in array array['reserve_quoted', 'booking_quote', 'post_match', 'join_match', 'decide_join', 'set_match_status',
                             'cancel_booking', 'club_cancel_booking', 'club_slots'] loop
      if to_regproc('public.' || f) is null then missing := missing || f; end if;
    end loop;
    if cardinality(missing) > 0 then raise exception 'refusing: staging lacks %', missing; end if;
  end if;
end $$;
-- DA = device A (Galaxy A17), DB = device B (iPhone 11), DC = a third account for switching, DS = club staff, DE = admin
-- LOCAL only: on staging the five accounts are staging email/password accounts made through Supabase Auth (#378),
-- with the same ids and emails
insert into auth.users (id, email) select v.id::uuid, v.email from (values
  ('de00000a-0000-4000-8000-0000000000da', 'device.alpha@courtbook.test'),     -- Galaxy A17
  ('de00000b-0000-4000-8000-0000000000db', 'device.bravo@courtbook.test'),     -- iPhone 11
  ('de00000c-0000-4000-8000-0000000000dc', 'device.charlie@courtbook.test'),   -- account switching
  ('de00000d-0000-4000-8000-0000000000dd', 'device.staff@courtbook.test'),     -- club staff (fixture clubs only)
  ('de00000e-0000-4000-8000-0000000000de', 'device.admin@courtbook.test')) v(id, email)
 where current_setting('courtbook.fixture_target', true) = 'local-disposable'
on conflict (id) do nothing;
-- identity, in both modes: each of the five ids is present with exactly its own email (the same pairs as Main's
-- fixture-ids.sql and accounts.mjs), and no other account is in the fixture namespace. A swapped, empty or extra
-- identity is refused before any fixture row is written.
do $$
declare n int; bad int;
begin
  with want(id, email) as (values
    ('de00000a-0000-4000-8000-0000000000da'::uuid, 'device.alpha@courtbook.test'), ('de00000b-0000-4000-8000-0000000000db'::uuid, 'device.bravo@courtbook.test'),
    ('de00000c-0000-4000-8000-0000000000dc'::uuid, 'device.charlie@courtbook.test'), ('de00000d-0000-4000-8000-0000000000dd'::uuid, 'device.staff@courtbook.test'),
    ('de00000e-0000-4000-8000-0000000000de'::uuid, 'device.admin@courtbook.test'))
  select (select count(*) from want w join auth.users u on u.id = w.id and lower(coalesce(u.email, '')) = w.email),
         (select count(*) from auth.users u where u.id::text like 'de00000_-%' and not exists (select 1 from want w where w.id = u.id))
    into n, bad;
  if n <> 5 or bad <> 0 then
    raise exception 'refusing: fixture identities are not exactly the five id/email pairs (% of 5 match, % unknown in the namespace)', n, bad;
  end if;
end $$;
update profiles set name = case id
    when 'de00000a-0000-4000-8000-0000000000da' then 'Device Alpha' when 'de00000b-0000-4000-8000-0000000000db' then 'Device Bravo'
    when 'de00000c-0000-4000-8000-0000000000dc' then 'Device Charlie' when 'de00000e-0000-4000-8000-0000000000de' then 'Device Admin' else 'Device Staff' end,
  rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app', level = 'intermediate', sports = '{padel,tennis}'
 where id::text like 'de00000_-0000-4000-8000-0000000000d_';
update profiles set roles = '{player,admin}' where id = 'de00000e-0000-4000-8000-0000000000de'
   and current_setting('courtbook.fixture_target', true) = 'local-disposable';   -- never an admin on staging   -- records the completed refund (refund.sql)
-- Main's 0133 (#357): online fees on a real club are refused while the legacy booking door is open; the release runs the
-- reviewed switch first. On the LOCAL disposable database only (the loader's mark), the same switch is run here; on
-- staging it is the release's step, never a fixture's (the fee club then fails loudly if it has not been run).
do $$ begin
  if current_setting('courtbook.fixture_target', true) = 'local-disposable' and to_regproc('public.hold_slot_core') is not null then
    update app_settings set value = 'refused' where key = 'legacy_booking';
  end if;
end $$;
-- a pay-at-club club and a fee-online club, open all day so a state "in two hours" fits whenever it is loaded. On
-- staging in-app payments are OFF: the fee club is the starting state of the "payments disabled" device check (the app
-- must say online payment is not available and book nothing); the payment scenarios themselves are local only.
do $$ begin
  if exists (select 1 from clubs where id in ('de0000c1-0000-4000-8000-0000000000c1', 'de0000c2-0000-4000-8000-0000000000c2') and name not like 'Device %') then
    raise exception 'refusing: a fixture club id is held by a club that is not a fixture club';
  end if;
  if exists (select 1 from courts where id::text like 'de000_c_-%' and club_id::text not like 'de0000c_-%') then
    raise exception 'refusing: a fixture court id belongs to a club that is not a fixture club';
  end if;
end $$;
-- is_demo is written, not implied (dfx-080-c9.1): both fixture clubs are REAL (non-demo) clubs. Device Fee Club is a
-- real fee_online club ON PURPOSE: the database refuses its online fees while the database's payment provider is
-- 'simulated' (payments_not_configured), which is the "payments disabled" device check; a demo club would instead
-- simulate payments. Checked below, so a pre-existing fixture club with another value is refused, not kept.
insert into clubs (id, name, slug, payment_mode, is_demo, timezone, cancel_cutoff_hours, open_time, close_time, service_fee_usd, hold_minutes, max_upcoming_bookings)
select * from (values
  ('de0000c1-0000-4000-8000-0000000000c1'::uuid, 'Device Desk Club', 'device-desk', 'at_desk', false, 'Asia/Beirut', 6, '00:00'::time, '23:59'::time, 0::numeric, 10, 20),
  ('de0000c2-0000-4000-8000-0000000000c2'::uuid, 'Device Fee Club', 'device-fee', 'fee_online', false, 'Asia/Beirut', 6, '00:00'::time, '23:59'::time, 2.00::numeric, 10, 20)) v
on conflict (id) do nothing;
do $$ begin
  if (select count(*) from clubs where (id, payment_mode::text, is_demo) in
        (('de0000c1-0000-4000-8000-0000000000c1'::uuid, 'at_desk', false), ('de0000c2-0000-4000-8000-0000000000c2'::uuid, 'fee_online', false))) <> 2 then
    raise exception 'refusing: the fixture clubs are not exactly Device Desk Club (at_desk, not demo) and Device Fee Club (fee_online, not demo)';
  end if;
end $$;
insert into courts (id, club_id, name, sport)
select v.* from (values
  ('de0001c1-0000-4000-8000-0000000000c1'::uuid, 'de0000c1-0000-4000-8000-0000000000c1'::uuid, 'Device Court 1', 'padel'::sport),
  ('de0002c1-0000-4000-8000-0000000000c1'::uuid, 'de0000c1-0000-4000-8000-0000000000c1'::uuid, 'Device Court 2', 'padel'::sport),
  ('de0003c1-0000-4000-8000-0000000000c1'::uuid, 'de0000c1-0000-4000-8000-0000000000c1'::uuid, 'Device Tennis', 'tennis'::sport),
  ('de0001c2-0000-4000-8000-0000000000c2'::uuid, 'de0000c2-0000-4000-8000-0000000000c2'::uuid, 'Device Fee Court 1', 'padel'::sport),
  ('de0002c2-0000-4000-8000-0000000000c2'::uuid, 'de0000c2-0000-4000-8000-0000000000c2'::uuid, 'Device Fee Court 2', 'padel'::sport)) v(id, club_id, name, sport)
 where exists (select 1 from clubs c where c.id = v.club_id)
on conflict (id) do nothing;
insert into price_rules (club_id, start_time, end_time, price_usd, label)
select c.id, '00:00', '23:59', 30, 'All day' from clubs c where c.id in ('de0000c1-0000-4000-8000-0000000000c1', 'de0000c2-0000-4000-8000-0000000000c2')
   and not exists (select 1 from price_rules p where p.club_id = c.id);
insert into club_staff (club_id, profile_id)
select c.id, 'de00000d-0000-4000-8000-0000000000dd'::uuid from clubs c where c.id in ('de0000c1-0000-4000-8000-0000000000c1', 'de0000c2-0000-4000-8000-0000000000c2')
on conflict do nothing;
-- t(day, 'HH:MM'): a time in Beirut, `day` days from today
-- (overnight 7→8 Dec) `d` counts BEIRUT days: current_date is UTC and differs between 22:00 and 24:00 UTC
create or replace function pg_temp.t(d int, hm text) returns timestamptz language sql as
  $$ select (((now() at time zone 'Asia/Beirut')::date + d) + hm::time) at time zone 'Asia/Beirut' $$;
-- book(court, start, end, token): as the 0.8.0 app books, through reserve_quoted with the server's own quote (Main's
-- 0130; and after 0133's switch the only way), as the account set by :as_db; on an older stage, the old functions.
create or replace function pg_temp.book(p_court uuid, p_start timestamptz, p_end timestamptz, p_token uuid)
returns table (booking_id uuid, payment_id uuid) language plpgsql as $f$
declare r jsonb; c uuid; m text;
begin
  if to_regproc('public.reserve_quoted') is not null then
    r := to_jsonb(public.reserve_quoted(p_court, p_start, p_end, p_token, public.booking_quote(p_court, p_start, p_end)));
    if jsonb_typeof(r) = 'array' then r := r->0; end if;
    if coalesce(r->>'result', '') not in ('booked', 'held') then raise exception 'fixture booking refused: %', r; end if;
    return query select (r->>'booking_id')::uuid, nullif(r->>'payment_id', '')::uuid;
  else
    select k.club_id into c from courts k where k.id = p_court;
    select x.payment_mode into m from clubs x where x.id = c;
    if m = 'at_desk' then
      return query select b.booking_id, null::uuid from public.book_at_desk(p_court => p_court, p_start => p_start, p_end => p_end, p_token => p_token) b;
    else
      return query select h.booking_id, h.payment_id from public.hold_slot(p_club => c, p_court => p_court, p_start => p_start, p_end => p_end, p_token => p_token) h;
    end if;
  end if;
end $f$;
-- h(n): the whole hour n hours from now (a state "in two hours" whenever it is loaded), as the START of a 1-hour slot:
-- a slot may not cross midnight in Beirut (the clubs close 23:59), so a 23:00 start moves to 00:00 (still inside the
-- 6 h cutoff). Callers end the slot at h(n) + 1 hour, never at h(n + 1). (Failed when loaded at 20:xx Beirut, 7 Dec.)
create or replace function pg_temp.h(n int) returns timestamptz language sql as $$
  select b + case when extract(hour from b at time zone 'Asia/Beirut') = 23 then interval '1 hour' else interval '0' end
    from (select date_trunc('hour', now()) + make_interval(hours => n) b) x $$;
-- psql macros: act as one synthetic account (as the app or the website would), then back to the loader
\set as_da 'select set_config(''request.jwt.claims'', ''{"sub":"de00000a-0000-4000-8000-0000000000da","role":"authenticated"}'', false); set role authenticated;'
\set as_db 'select set_config(''request.jwt.claims'', ''{"sub":"de00000b-0000-4000-8000-0000000000db","role":"authenticated"}'', false); set role authenticated;'
\set as_dc 'select set_config(''request.jwt.claims'', ''{"sub":"de00000c-0000-4000-8000-0000000000dc","role":"authenticated"}'', false); set role authenticated;'
\set as_ds 'select set_config(''request.jwt.claims'', ''{"sub":"de00000d-0000-4000-8000-0000000000dd","role":"authenticated"}'', false); set role authenticated;'
\set as_de 'select set_config(''request.jwt.claims'', ''{"sub":"de00000e-0000-4000-8000-0000000000de","role":"authenticated"}'', false); set role authenticated;'
\set as_service 'select set_config(''request.jwt.claims'', ''{"role":"service_role"}'', false); set role service_role;'
\set back 'reset role; select set_config(''request.jwt.claims'', '''', false);'
-- the provider name Main's gateway answers to (only a name: nothing provider-specific is modelled). DISPOSABLE LOCAL
-- DATABASE ONLY (dfx-080-c9.1): the local payment scenarios need it. On staging the session keeps the database's own
-- provider ('simulated'), so Device Fee Club's online fees are refused inside the load session too (Main's #394 checks
-- that the session's provider is still the database's at the end of the load, and tries a fee booking).
do $$ begin
  if current_setting('courtbook.fixture_target', true) = 'local-disposable' and current_database() = 'courtbook_api' then
    perform set_config('app.payment_provider', 'whish', false);
  end if;
end $$;
-- this database revokes EXECUTE from PUBLIC by default: the two session-only time helpers are granted for this session
grant execute on function pg_temp.t(int, text), pg_temp.h(int), pg_temp.book(uuid, timestamptz, timestamptz, uuid) to authenticated, service_role;
