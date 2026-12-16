-- WS6 (overnight 16 Dec): Lebanon business time for the 0.9.0 club operations, at a fixed instant (tz_ws6.sh runs this
-- on a copy of club090 inside a PostgreSQL cluster whose clock is that instant, libfaketime). Each line: name|value.
-- The runner compares the values with what the instant implies (the Beirut date, the DST state).
\set ON_ERROR_STOP 0
set client_min_messages = warning;
\set C '''c9000000-0000-4000-8000-0000000c0001'''
\set O '''c9000000-0000-4000-8000-00000000a001'''
\set R '''c9000000-0000-4000-8000-00000000a003'''
\set P '''c9000000-0000-4000-8000-00000000a006'''
create or replace function pg_temp.as_(sub uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', sub::text, true); execute 'set local role authenticated';
  begin execute q into r; exception when others then execute 'reset role'; return 'ERR:' || split_part(sqlerrm, E'\n', 1); end;
  execute 'reset role'; return coalesce(r, 'null');
end $$;
select 'now_utc|' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI');
select 'beirut_date|' || (now() at time zone 'Asia/Beirut')::date;
select 'beirut_offset|' || to_char(now() at time zone 'Asia/Beirut' - now() at time zone 'UTC', 'HH24');
-- Z1 the club's "today" (overview, the desk's day)
begin; select 'Z1_overview_day|' || pg_temp.as_(:R, format('select club_overview(%L, null)->>''day''', :C)); commit;
-- Z2 a desk payment recorded now is counted on the Beirut day (and not the day before)
begin; select pg_temp.as_(:R, format('select open_cash_session(%L, 1000)::text', :C)); commit;
create temp table w (b uuid);
begin; insert into w select pg_temp.as_(:R, format($q$select (staff_book_req(%L, (select id from courts where club_id = %L and active order by sort limit 1), %L::timestamptz, %L::timestamptz, 'TZ walk-in', '03 222 333', gen_random_uuid())).booking_id::text$q$,
  :C, :C, (((now() at time zone 'Asia/Beirut')::date + 4) + time '12:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + 4) + time '13:00') at time zone 'Asia/Beirut'))::uuid; commit;
-- the owner's totals (club_period_totals is the owner's and the manager's read)
create or replace function pg_temp.cash(d date) returns bigint language sql as $f$
  select pg_temp.as_('c9000000-0000-4000-8000-00000000a001', format('select cash_received_cents::text from club_period_totals(%L, %L, %L)', 'c9000000-0000-4000-8000-0000000c0001', d, d))::bigint $f$;
create temp table before as select pg_temp.cash((now() at time zone 'Asia/Beirut')::date) today, pg_temp.cash((now() at time zone 'Asia/Beirut')::date - 1) yday;
create temp table seen as select (select outstanding_cents from booking_money((select b from w))) o, (select count(*)::int from club_ledger where booking_id = (select b from w)) r;
begin; select 'Z2_pay|' || pg_temp.as_(:R, format('select (record_reception_payment(%L, 100, ''cash'', gen_random_uuid(), %s, %s)).entry_id::text', (select b from w), (select o from seen), (select r from seen))); commit;
select 'Z2_today_delta|' || (pg_temp.cash((now() at time zone 'Asia/Beirut')::date) - (select today from before));
select 'Z2_yesterday_delta|' || (pg_temp.cash((now() at time zone 'Asia/Beirut')::date - 1) - (select yday from before));
select 'Z2_ledger_local_day|' || (select (recorded_at at time zone 'Asia/Beirut')::date from club_ledger where booking_id = (select b from w) order by id desc limit 1);
-- Z3 the booking window: availability (club_slots, what the website and the app offer) and reservation (reserve_quoted)
-- must apply the SAME rule. Observed rule (0078 slot filter, 0093/0133 reservation): a start at most now() + W days
-- (rolling), on dates up to the Beirut date + W. Checked: nothing offered starts beyond now() + W days, and the latest
-- offered slot can actually be reserved (never refused as beyond the window)
select 'Z3_window_days|' || booking_window_days from clubs where id = :C;
create temp table offered as select s.* from generate_series(0, (select booking_window_days from clubs where id = :C)) d
  cross join lateral club_slots(:C, (now() at time zone 'Asia/Beirut')::date + d, null) s;
select 'Z3a_offered_within_limit|' || case when coalesce(max(start_at), now()) <= now() + make_interval(days => (select booking_window_days from clubs where id = :C)) then 'within' else 'BEYOND ' || max(start_at) end from offered;
create temp table last_slot as select court_id, start_at from offered where free_minutes >= 60 order by start_at desc limit 1;
select 'Z3b_last_offered_local|' || to_char((select start_at from last_slot) at time zone 'Asia/Beirut', 'YYYY-MM-DD HH24:MI');
begin; select 'Z3b_last_offered_reservable|' || case when r like '%"result": "booked"%' then 'booked' else r end from (select pg_temp.as_('c9000000-0000-4000-8000-00000000a006', format('select reserve_quoted(%L, %L::timestamptz, %L::timestamptz + interval ''1 hour'', gen_random_uuid(), booking_quote(%L, %L::timestamptz, %L::timestamptz + interval ''1 hour''))::text',
  (select court_id from last_slot), (select start_at from last_slot), (select start_at from last_slot), (select court_id from last_slot), (select start_at from last_slot), (select start_at from last_slot))) r) x; commit;
-- Z4 a slot that ended before now (Beirut) is refused at the desk; the day's past is the Beirut past
begin; select 'Z4_past_walkin|' || pg_temp.as_(:R, format($q$select (staff_book_req(%L, (select id from courts where club_id = %L and active order by sort offset 2 limit 1), %L::timestamptz, %L::timestamptz, 'TZ past', '03 222 334', gen_random_uuid())).booking_id::text$q$,
  :C, :C, date_trunc('hour', now()) - interval '3 hours', date_trunc('hour', now()) - interval '2 hours')); commit;
-- Z5 a daylight-saving day has the same opening hours (in minutes of the day) as the same weekday a week before
-- (Lebanon changes at 00:00; the hours 08:00–23:00 are not touched); and one booked hour on that day is one hour
select 'Z5_hours|' || coalesce((select string_agg(open_min || '-' || close_min, ',' order by open_min) from club_hours_on(:C, '2027-03-28', '2027-03-28')), 'x') || '/' || coalesce((select string_agg(open_min || '-' || close_min, ',' order by open_min) from club_hours_on(:C, '2027-03-21', '2027-03-21')), 'x')
  || ' ' || coalesce((select string_agg(open_min || '-' || close_min, ',' order by open_min) from club_hours_on(:C, '2027-10-31', '2027-10-31')), 'x') || '/' || coalesce((select string_agg(open_min || '-' || close_min, ',' order by open_min) from club_hours_on(:C, '2027-10-24', '2027-10-24')), 'x');
-- (a check of the server's time-zone data, not of our code: 2027's Lebanese DST is known to this PostgreSQL)
select 'Z5_hour_on_dst_day|' || (((timestamp '2027-03-28 09:00' at time zone 'Asia/Beirut') - (timestamp '2027-03-28 08:00' at time zone 'Asia/Beirut')))::text;
