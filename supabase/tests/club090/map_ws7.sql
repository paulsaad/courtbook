-- WS7 (overnight 16 Dec): the club map point (clubs.lat / clubs.lng) through its whole life, on a scratch copy of
-- club090 (map_ws7.sh). Who may set it (update_club_settings: owner and manager of THAT club), what is accepted (the
-- Lebanon box of 0029, both or neither of 0088), who reads it (the clubs read policy: published, the demo switch, members
-- and admins; never a retired fixture), and that nothing else in the club row moves when only the point is set.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create temp table res (n serial, ok boolean, what text, got text); grant all on res to public; grant usage on sequence res_n_seq to public;
create or replace function pg_temp.as_(sub uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  if sub is null then execute 'set local role anon'; else perform set_config('request.jwt.claim.sub', sub::text, true); execute 'set local role authenticated'; end if;
  begin execute q into r; exception when others then execute 'reset role'; return 'ERR:' || split_part(sqlerrm, E'\n', 1); end;
  execute 'reset role'; return coalesce(r, 'null');
end $$;
create or replace function pg_temp.expect(what text, got text, want text) returns void language plpgsql as $$
begin insert into res (ok, what, got) values (got like want, what, got); end $$;
\set C '''c9000000-0000-4000-8000-0000000c0001'''
\set O '''c9000000-0000-4000-8000-00000000a001'''
\set M '''c9000000-0000-4000-8000-00000000a002'''
\set R '''c9000000-0000-4000-8000-00000000a003'''
\set X '''c9000000-0000-4000-8000-00000000a004'''
\set A '''c9000000-0000-4000-8000-00000000a005'''
\set P '''c9000000-0000-4000-8000-00000000a006'''
-- the settings call as the website makes it: every other setting passed back unchanged, only the point changes
create or replace function pg_temp.setpt(lat numeric, lng numeric) returns text language sql as $$
  select format('select update_club_settings(c.id, c.open_time, c.close_time, c.slot_minutes, c.min_booking_minutes, c.max_booking_minutes, c.cancel_cutoff_hours, c.hold_minutes, c.booking_window_days, coalesce(c.location_url, %L), c.town_id, %s, %s)::text from clubs c where c.id = %L',
    '', coalesce(lat::text, 'null'), coalesce(lng::text, 'null'), 'c9000000-0000-4000-8000-0000000c0001') $$;
create temp table before as select * from clubs where id = :C;

begin; select pg_temp.expect('M1 the owner sets the map point', pg_temp.as_(:O, pg_temp.setpt(34.2553, 35.6586)), '%'); commit;
select pg_temp.expect('M1b stored', (select lat || ',' || lng from clubs where id = :C), '34.255300,35.658600');
select pg_temp.expect('M1c nothing else in the club row moved', (select count(*)::text from (select (to_jsonb(c) - 'lat' - 'lng') j from clubs c where id = :C except select (to_jsonb(b) - 'lat' - 'lng') from before b) d), '0');
begin; select pg_temp.expect('M2 the manager may change it', pg_temp.as_(:M, pg_temp.setpt(34.2560, 35.6590)), '%'); commit;
begin; select pg_temp.expect('M3 a receptionist may not', pg_temp.as_(:R, pg_temp.setpt(34.30, 35.70)), 'ERR:%'); commit;
begin; select pg_temp.expect('M4 another club''s receptionist may not', pg_temp.as_(:X, pg_temp.setpt(34.30, 35.70)), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('M5 a player may not', pg_temp.as_(:P, pg_temp.setpt(34.30, 35.70)), 'ERR:forbidden'); commit;
begin; select pg_temp.expect('M6 the platform admin may not on an approved club (D-A1)', pg_temp.as_(:A, pg_temp.setpt(34.30, 35.70)), 'ERR:%'); commit;
select pg_temp.expect('M6b after M3–M6 the point is still the manager''s', (select lat || ',' || lng from clubs where id = :C), '34.256000,35.659000');
-- validation
begin; select pg_temp.expect('M7 a point outside Lebanon (Paris) is refused', pg_temp.as_(:O, pg_temp.setpt(48.8566, 2.3522)), 'ERR:%check%'); commit;
begin; select pg_temp.expect('M7b latitude and longitude swapped is refused', pg_temp.as_(:O, pg_temp.setpt(35.6586, 34.2553)), 'ERR:%check%'); commit;
begin; select pg_temp.expect('M7c a latitude without a longitude is refused', pg_temp.as_(:O, pg_temp.setpt(34.2553, null)), 'ERR:%clubs_map_point_pair%'); commit;
begin; select pg_temp.expect('M7d clearing both is allowed (a club may have no point)', pg_temp.as_(:O, pg_temp.setpt(null, null)), '%'); commit;
select pg_temp.expect('M7e cleared', (select coalesce(lat::text, 'none') from clubs where id = :C), 'none');
begin; select pg_temp.expect('M7f set again', pg_temp.as_(:O, pg_temp.setpt(34.2553, 35.6586)), '%'); commit;
-- reading the point
begin; select pg_temp.expect('M8 anyone (not signed in) reads a published club''s point', pg_temp.as_(null, format('select lat::text from clubs where id = %L', :C)), '34.255300'); commit;
update clubs set active = false where id = :C;
begin; select pg_temp.expect('M10 an unpublished club''s point is not read by players', pg_temp.as_(:P, format('select count(*)::text from clubs where id = %L', :C)), '0'); commit;
begin; select pg_temp.expect('M10b but its own staff still read it', pg_temp.as_(:R, format('select count(*)::text from clubs where id = %L', :C)), '1'); commit;
update clubs set active = true where id = :C;
\set N '''c9000000-0000-4000-8000-0000000c0003'''
update clubs set lat = 34.4, lng = 35.8 where id = :N;
update clubs set fixture_generation = coalesce(fixture_generation, 'dfx-090-ws.7-g1'), active = false, fixture_retired_at = now() where id = :N;   -- retired: permanent
begin; select pg_temp.expect('M9 a retired fixture club is read by nobody (its point neither)', pg_temp.as_(:P, format('select count(*)::text from clubs where id = %L', :N)), '0'); commit;
begin; select pg_temp.expect('M9b not even by its owner', pg_temp.as_(:O, format('select count(*)::text from clubs where id = %L', :N)), '0'); commit;
-- the map read (all published clubs and their points, as the app and the website ask): cost at this size
create temp table pub as select count(*)::text n from clubs where active and fixture_retired_at is null and (not is_demo or not demo_clubs_hidden());
begin; select pg_temp.expect('M11 the map read answers exactly the published clubs a player may see', pg_temp.as_(:P, 'select count(*)::text from clubs where active'), (select n from pub)); commit;
select (case when ok then 'ok   ' else 'FAIL ' end) || what || case when ok then '' else ' (got ' || got || ')' end from res order by n;
select 'summary: ' || count(*) filter (where ok) || ' ok, ' || count(*) filter (where not ok) || ' FAIL' from res;
