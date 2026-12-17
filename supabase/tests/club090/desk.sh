#!/usr/bin/env bash
# 0.9.0 desk (draft 0143): opening hours by weekday with date exceptions and several intervals, closures, recurring
# blocks, check-in, no-show undo. On a scratch copy of club090 (build.sh). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/desk.sh          CONTROL=<name> plants one defect
#   CONTROL=silent   the hours change no longer asks for the bookings it leaves outside   → H5 fails
#   CONTROL=partial  a recurring block skips the occurrences in the way instead of refusing → S2 fails
#   CONTROL=arrived  a no-show is allowed after the player arrived                         → C2 fails
#   CONTROL=rawrebook undoing a no-show without the rebooking check (11 Dec behaviour)     → C7 fails
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_desk
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
clean() { sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | clean; }
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
. supabase/tests/club090/draft_map.sh   # WS12: controls read the numbered file (0139)
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | clean; }
anon() { $PSQL -X -q -At -d $T -c "set role anon;" -c "$1" 2>&1 | clean; }
n=0; fails=0
expect() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004; PLY=c9000000-0000-4000-8000-00000000a006
CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002
Z=c9000000-0000-4000-8000-0000000c0d01; ZA=c9000000-0000-4000-8000-0000000d0d11; ZB=c9000000-0000-4000-8000-0000000d0d12
Y=c9000000-0000-4000-8000-0000000c0d02; YA=c9000000-0000-4000-8000-0000000d0d21
q "insert into clubs (id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, is_demo, payment_mode, active)
   values ('$Z', 'zz desk', 'zz-desk', 'Asia/Beirut', 30, 6, '07:00', '23:00', 60, 180, 60, false, 'at_desk', true),
          ('$Y', 'zz desk all day', 'zz-desk-day', 'Asia/Beirut', 30, 6, '00:00', '24:00', 60, 180, 60, false, 'at_desk', true);
   insert into club_staff (club_id, profile_id, role) values ('$Z', '$OWN', 'owner'), ('$Z', '$MAN', 'manager'), ('$Z', '$REC', 'receptionist'),
                                                             ('$Y', '$OWN', 'owner'), ('$Y', '$REC', 'receptionist');
   insert into courts (id, club_id, name, sport, surface, sort) values ('$ZA', '$Z', 'A', 'padel', 't', 1), ('$ZB', '$Z', 'B', 'padel', 't', 2), ('$YA', '$Y', 'A', 'padel', 't', 1);
   insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ('$Z', null, 127, '00:00', '23:59', 20, 'all'), ('$Y', null, 127, '00:00', '23:59', 20, 'all')" >/dev/null
TODAY="(now() at time zone 'Asia/Beirut')::date"
W="($TODAY + 9)"                                       # a future day; W2 = W + 1
at() { echo "((($1) + time '$2') at time zone 'Asia/Beirut')"; }
book() { as $REC "select booking_id from staff_book_req('$1', '$2', $(at "$3" "$4"), $(at "$3" "$5"), 'zz guest', null, gen_random_uuid())"; }

case "${CONTROL:-}" in
  "") ;;
  silent) o=$(sed -n '/^create or replace function club_set_hours/,/^end \$\$;/p' $(draft_file supabase/drafts/0143_club_desk.sql)); mutate_text $T silent "$o" "$(printf '%s\n' "$o" | sed "s/if n <> coalesce(p_ack_bookings, 0) then raise exception 'bookings_outside_new_hours' using detail = n::text; end if;//")"
           echo "CONTROL silent: hours changes accepted whatever bookings they leave outside" ;;
  partial) o=$(sed -n '/^create or replace function staff_block_series/,/^end \$\$;/p' $(draft_file supabase/drafts/0143_club_desk.sql)); mutate_text $T partial "$o" "$(printf '%s\n' "$o" | sed "s/if bad > 0 then raise exception 'series_conflicts' using detail = bad::text; end if;//")"
           echo "CONTROL partial: a series skips what is in the way" ;;
  arrived) o=$(sed -n '/^create or replace function mark_no_show/,/^end \$\$;/p' $(draft_file supabase/drafts/0143_club_desk.sql)); mutate_text $T arrived "$o" "$(printf '%s\n' "$o" | sed "s/if b.arrived_at is not null then raise exception 'arrived'; end if;//")"
           echo "CONTROL arrived: no-show allowed after arrival" ;;
  rawrebook) echo "CONTROL rawrebook: undo_no_show without the rebooking check (planted at C7)" ;;
  *) echo "unknown CONTROL"; exit 2 ;;
esac

echo "== H. opening hours"
# H1: with no schedule, the new slot check answers exactly as 0084's for every start (15-minute steps, all day) and
# length (30 to 180 minutes) on three clubs, three ordinary days and both clock-change nights of the season
q "$(sed -n '/^CREATE OR REPLACE FUNCTION public.assert_valid_court_slot/,/^end \$function\$;/p' supabase/migrations/0084_midnight_on_clock_change.sql | sed 's/public.assert_valid_court_slot/pg_temp_h1_assert_0084/' | sed 's/^CREATE OR REPLACE FUNCTION pg_temp_h1/CREATE OR REPLACE FUNCTION public.h1/')" >/dev/null
q "create or replace function h1_try(f text, c uuid, k uuid, s timestamptz, e timestamptz) returns text language plpgsql as \$\$
   begin execute format('select %s(%L, %L, %L, %L)', f, c, k, s, e); return 'ok'; exception when others then return sqlerrm; end \$\$" >/dev/null
H1=$(q "select count(*) || ' ' || count(*) filter (where a <> b) || ' ' || count(distinct a) from (
  select h1_try('h1_assert_0084', c.id, (select id from courts where club_id = c.id order by sort limit 1), st, st + make_interval(mins => len)) a,
         h1_try('assert_valid_court_slot', c.id, (select id from courts where club_id = c.id order by sort limit 1), st, st + make_interval(mins => len)) b
    from clubs c, unnest(array[$TODAY + 1, $TODAY + 2, $TODAY + 3, date '2026-10-24', date '2026-10-25', date '2027-03-27', date '2027-03-28']) d,
         generate_series(0, 95) m, unnest(array[30, 60, 90, 120, 180]) len,
         lateral (select ((d + make_interval(mins => m * 15))::timestamp at time zone c.timezone) st) s
   where c.id in ('$CED', '$TRI', '$Z', '$Y')) t")
expect "H1 no schedule: identical verdicts to 0084 for all 4 clubs x 7 days x 96 starts x 5 lengths (13440), more than one kind of answer" \
  "$(echo "$H1" | cut -d' ' -f1,2) $( [ "$(echo "$H1" | cut -d' ' -f3)" -ge 3 ] && echo varied)" "13440 0 varied"

WEEK='[{"isodow":1,"open":"08:00","close":"12:00"},{"isodow":1,"open":"16:00","close":"22:00"},{"isodow":2,"open":"08:00","close":"12:00"},{"isodow":2,"open":"16:00","close":"22:00"},{"isodow":3,"open":"08:00","close":"12:00"},{"isodow":3,"open":"16:00","close":"22:00"},{"isodow":4,"open":"08:00","close":"12:00"},{"isodow":4,"open":"16:00","close":"22:00"},{"isodow":5,"open":"08:00","close":"12:00"},{"isodow":5,"open":"16:00","close":"22:00"},{"isodow":6,"open":"09:00","close":"24:00"},{"isodow":7,"open":"09:00","close":"24:00"}]'
expect "H2 a manager sets a weekly schedule with two intervals on weekdays (dry run first: nothing outside, nothing kept)" \
  "$(as $MAN "select count(*) from club_set_hours('$Z', '$WEEK', null, true)") $(q "select count(*) from club_weekly_hours where club_id = '$Z'") $(as $MAN "select count(*) from club_set_hours('$Z', '$WEEK', null, false)") $(q "select count(*) from club_weekly_hours where club_id = '$Z'")" "0 0 0 12"
WD=$(q "select extract(isodow from $W)::int")
if [ "$WD" -le 5 ]; then IN1=08:00; IN2=16:30; OUT=13:00; else IN1=09:00; IN2=16:30; OUT=08:00; fi
expect "H3 the schedule decides: inside either interval accepted; between them refused; out of the first interval into the gap (11:30–13:00, within the length limits on every weekday) refused" \
  "$(book $Z $ZA "$W" $IN1 "$( [ $WD -le 5 ] && echo 09:00 || echo 10:00)" | grep -c '^[0-9a-f]\{8\}-') $(book $Z $ZA "$W" $IN2 17:30 | grep -c '^[0-9a-f]\{8\}-') $(book $Z $ZB "$W" $OUT "$( [ $WD -le 5 ] && echo 14:00 || echo 09:00)") $( [ $WD -le 5 ] && book $Z $ZB "$W" 11:30 13:00 || echo 'ERR outside_opening_hours')" \
  "1 1 ERR outside_opening_hours ERR outside_opening_hours"
expect "H4 old clients' single pair becomes the schedule's envelope (08:00 to 24:00)" "$(q "select open_time || '-' || close_time from clubs where id = '$Z'")" "08:00:00-24:00:00"
expect "H5a a receptionist or a player cannot change hours; another club's manager neither" \
  "$(as $REC "select count(*) from club_set_hours('$Z', '[]', null, true)") $(as $PLY "select count(*) from club_set_hours('$Z', '[]', null, true)") $(as $OTH "select count(*) from club_set_hours('$Z', '[]', null, true)")" "ERR forbidden ERR forbidden ERR forbidden"
# H5: never silently invalidate. The 16:30 booking on W stays; a schedule without the evening must be acknowledged
EVE=$(q "select id from bookings where club_id = '$Z' and start_at = $(at "$W" 16:30)")
NOEVE='[{"isodow":1,"open":"08:00","close":"12:00"},{"isodow":2,"open":"08:00","close":"12:00"},{"isodow":3,"open":"08:00","close":"12:00"},{"isodow":4,"open":"08:00","close":"12:00"},{"isodow":5,"open":"08:00","close":"12:00"},{"isodow":6,"open":"09:00","close":"12:00"},{"isodow":7,"open":"09:00","close":"12:00"}]'
expect "H5 dropping the evenings: the dry run names the 16:30 booking; without acknowledging it the change is refused and nothing changes" \
  "$(as $MAN "select string_agg(booking_id::text || ' ' || verdict, ',') from club_set_hours('$Z', '$NOEVE', null, true)") $(as $MAN "select count(*) from club_set_hours('$Z', '$NOEVE', null, false, 0)") $(q "select count(*) from club_weekly_hours where club_id = '$Z'")" \
  "$EVE outside_opening_hours ERR bookings_outside_new_hours 12"
expect "H6 acknowledged (1): the schedule changes, the booking is untouched (still confirmed, same court and time) and flagged for the desk" \
  "$(as $MAN "select count(*) from club_set_hours('$Z', '$NOEVE', null, false, 1)") $(q "select status || ' ' || (start_at = $(at "$W" 16:30)) from bookings where id = '$EVE'") $(as $REC "select string_agg(booking_id::text, ',') from club_bookings_outside_hours_list('$Z')")" \
  "1 confirmed true $EVE"
expect "H7 the kept booking can still be paid and cancelled; a new one at that time is refused" \
  "$(as $REC "select (entry_id is not null) from record_reception_payment('$EVE', 1000, 'card', gen_random_uuid(), $(q "select outstanding_cents from booking_money('$EVE')"), $(q "select count(*) from club_ledger where booking_id = '$EVE'"))") $(as $REC "select club_cancel_booking('$EVE', true) is not null") $(book $Z $ZB "$W" 16:30 17:30)" \
  "t t ERR outside_opening_hours"
CL=$(as $MAN "select count(*) from club_set_hours('$Z', null, jsonb_build_array(jsonb_build_object('date', ($W + 1)::text, 'closed', true, 'note', 'Holiday')), false, 0)")
expect "H8 a holiday: the date is closed (note kept); every booking that day refused; the next weekly day unaffected" \
  "$CL $(as $PLY "select count(*) filter (where open_min is null) || ' ' || max(note) from club_hours_on('$Z', $W + 1, $W + 1)") $(book $Z $ZA "$W + 1" 09:00 10:00) $(book $Z $ZA "$W + 8" 09:00 10:00 | grep -c '^[0-9a-f]\{8\}-')" \
  "0 1 Holiday ERR outside_opening_hours 1"
expect "H9 a special day with its own two intervals replaces the weekday's; the grid starts at each interval (10:15 opening)" \
  "$(as $MAN "select count(*) from club_set_hours('$Z', null, jsonb_build_array(jsonb_build_object('date', ($W + 2)::text, 'intervals', jsonb_build_array(jsonb_build_object('open','10:15','close','12:15'), jsonb_build_object('open','18:00','close','20:00')))), false, 0)") $(book $Z $ZA "$W + 2" 10:15 11:15 | grep -c '^[0-9a-f]\{8\}-') $(book $Z $ZB "$W + 2" 10:30 11:30) $(book $Z $ZB "$W + 2" 18:00 19:00 | grep -c '^[0-9a-f]\{8\}-') $(book $Z $ZB "$W + 2" 09:00 10:00)" \
  "0 1 ERR not_on_grid 1 ERR outside_opening_hours"
expect "H10 closing a day with two bookings: refused unless both are acknowledged; then kept and flagged; clearing it: nothing new to acknowledge" \
  "$(as $MAN "select count(*) from club_set_hours('$Z', null, jsonb_build_array(jsonb_build_object('date', ($W + 2)::text, 'closed', true)), false, 0)") $(as $MAN "select count(*) from club_set_hours('$Z', null, jsonb_build_array(jsonb_build_object('date', ($W + 2)::text, 'closed', true)), false, 2)") $(q "select count(*) from bookings where club_id = '$Z' and status = 'confirmed' and (start_at at time zone 'Asia/Beirut')::date = $W + 2") $(as $MAN "select count(*) from club_set_hours('$Z', null, jsonb_build_array(jsonb_build_object('date', ($W + 2)::text, 'clear', true)), false, 0)") $(q "select count(*) from club_date_hours where club_id = '$Z' and on_date = $W + 2")" \
  "ERR bookings_outside_new_hours 2 2 0 0"
expect "H11 refused: overlapping intervals, 25:00, an opening at 24:00, a past date, a weekday 8" \
  "$(as $MAN "select count(*) from club_set_hours('$Z', '[{\"isodow\":1,\"open\":\"08:00\",\"close\":\"12:00\"},{\"isodow\":1,\"open\":\"11:00\",\"close\":\"13:00\"}]', null, true)") $(as $MAN "select count(*) from club_set_hours('$Z', '[{\"isodow\":1,\"open\":\"08:00\",\"close\":\"25:00\"}]', null, true)") $(as $MAN "select count(*) from club_set_hours('$Z', '[{\"isodow\":1,\"open\":\"24:00\",\"close\":\"24:00\"}]', null, true)") $(as $MAN "select count(*) from club_set_hours('$Z', null, jsonb_build_array(jsonb_build_object('date', ($TODAY - 1)::text, 'closed', true)), true)") $(as $MAN "select count(*) from club_set_hours('$Z', '[{\"isodow\":8,\"open\":\"08:00\",\"close\":\"12:00\"}]', null, true)")" \
  "ERR hours_overlap ERR bad_time ERR bad_time ERR date_in_past ERR bad_hours"
expect "H12 a player's own reservation and any move of a booking's time (the bookings trigger) into closed hours are refused the same way" \
  "$(q "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd) values ('$Z', '$ZA', '$PLY', $(at "$W + 1" 10:00), $(at "$W + 1" 11:00), 'confirmed', 'app', '$PLY', 20, 0)") $(q "update bookings set start_at = $(at "$W + 1" 10:00), end_at = $(at "$W + 1" 11:00) where club_id = '$Z' and start_at = $(at "$W" $IN1)")" \
  "ERR outside_opening_hours ERR outside_opening_hours"
expect "H13 anyone who can see the club reads its hours (anon included); a hidden demo club's are not readable by anon" \
  "$(anon "select count(*) from club_hours_week('$Z')") $(anon "select count(distinct on_date) from club_hours_on('$Z', $W, $W + 6) where open_min is not null") $(q "update clubs set is_demo = true where id = '$Y' returning 'demo'") $(anon "select count(*) from club_hours_week('$Y')")" \
  "7 6 demo $( [ "$(q "select demo_clubs_hidden()")" = t ] && echo "ERR club_not_found" || echo 7)"
q "update clubs set is_demo = false where id = '$Y'" >/dev/null
expect "H14 removing the schedule ([]): back to the club's single pair (now 08:00–12:00 envelope); nothing outside to acknowledge here" \
  "$(as $OWN "select count(*) from club_set_hours('$Z', '[]', null, false, (select count(*)::int from club_set_hours('$Z', '[]', null, true)))") $(q "select count(*) from club_weekly_hours where club_id = '$Z'") $(as $PLY "select string_agg(distinct source, ',') from club_hours_week('$Z')")" "0 0 club"

echo "== S. recurring blocks"
q "update clubs set open_time = '07:00', close_time = '23:00' where id = '$Z'; delete from club_date_hours where club_id = '$Z'" >/dev/null
SD=$(q "select extract(isodow from $W + 3)::int")
SER() { as $1 "select string_agg(outcome, ',' order by on_date, court_id) from staff_block_series('$Z', array['$ZA', '$ZB']::uuid[], $SD, '19:00', '20:00', $W + 3, $W + 24, 'Academy', $2)"; }
expect "S1 a weekly academy on both courts for 4 weeks: the dry run lists 8 free occurrences and creates nothing" "$(SER $MAN true) $(q "select count(*) from blocks where club_id = '$Z'")" "ok,ok,ok,ok,ok,ok,ok,ok 0"
BK=$(book $Z $ZB "$W + 10" 19:30 20:30)
expect "S2 a booking in week 2: the dry run names it; the real call refuses the WHOLE series and creates nothing" \
  "$(as $MAN "select string_agg(outcome || coalesce(':' || booking_id::text, ''), ',' order by on_date, court_id) from staff_block_series('$Z', array['$ZA', '$ZB']::uuid[], $SD, '19:00', '20:00', $W + 3, $W + 24, 'Academy', true) where outcome <> 'ok'") $(SER $MAN false) $(q "select count(*) from blocks where club_id = '$Z'") $(q "select count(*) from block_series where club_id = '$Z'")" \
  "booking:$BK ERR series_conflicts 0 0"
as $REC "select club_cancel_booking('$BK', true)" >/dev/null
expect "S3 once the way is clear: 8 blocks created in one series; a walk-in on one is refused; the bookings around are untouched" \
  "$(SER $MAN false) $(q "select count(*) || '/' || count(distinct series_id) from blocks where club_id = '$Z'") $(book $Z $ZA "$W + 3" 19:00 20:00 | sed 's/ERR .*/refused/')" \
  "created,created,created,created,created,created,created,created 8/1 refused"
expect "S4 a receptionist cannot create a series; nor another club's manager; a series over 26 weeks or without a reason is refused" \
  "$(as $REC "select count(*) from staff_block_series('$Z', array['$ZA']::uuid[], $SD, '07:00', '08:00', $W, $W + 7, 'x', true)") $(as $OTH "select count(*) from staff_block_series('$Z', array['$ZA']::uuid[], $SD, '07:00', '08:00', $W, $W + 7, 'x', true)") $(as $MAN "select count(*) from staff_block_series('$Z', array['$ZA']::uuid[], $SD, '07:00', '08:00', $W, $W + 190, 'x', true)") $(as $MAN "select count(*) from staff_block_series('$Z', array['$ZA']::uuid[], $SD, '07:00', '08:00', $W, $W + 7, ' ', true)")" \
  "ERR forbidden ERR forbidden ERR bad_series ERR reason_required"
expect "S5 an occurrence on closed hours or off the grid is in the way too" \
  "$(as $MAN "select string_agg(distinct outcome, ',') from staff_block_series('$Z', array['$ZA']::uuid[], $SD, '22:30', '23:30', $W + 3, $W + 10, 'Late', true)") $(as $MAN "select string_agg(distinct outcome, ',') from staff_block_series('$Z', array['$ZA']::uuid[], $SD, '08:10', '09:10', $W + 3, $W + 10, 'Odd', true)")" \
  "outside_opening_hours not_on_grid"
SID=$(q "select id from block_series where club_id = '$Z'")
expect "S6 ending the series from week 3 removes the last two weeks (4 blocks); the first two weeks stay" \
  "$(as $MAN "select staff_end_block_series('$SID', $W + 17)") $(q "select count(*) from blocks where series_id = '$SID'")" "4 4"

echo "== C. check-in and no-show"
NOWH="date_trunc('hour', now())"
q "insert into bookings (id, club_id, court_id, guest_name, start_at, end_at, status, source, created_by, price_usd, fee_usd) values
   ('dddddddd-0000-4000-8000-000000000001', '$Y', '$YA', 'Arriving', $NOWH, $NOWH + interval '1 hour', 'confirmed', 'staff', '$REC', 20, 0),
   ('dddddddd-0000-4000-8000-000000000002', '$Y', '$YA', 'Tomorrow', $NOWH + interval '26 hours', $NOWH + interval '27 hours', 'confirmed', 'staff', '$REC', 20, 0)" >/dev/null
B1=dddddddd-0000-4000-8000-000000000001; B2=dddddddd-0000-4000-8000-000000000002
T1=$(as $REC "select mark_arrived('$B1')")
expect "C1 a receptionist marks arrival; a second tap keeps the first time (idempotent)" "$( [ -n "$T1" ] && [ "${T1:0:3}" != ERR ] && echo set) $( [ "$(as $REC "select mark_arrived('$B1')")" = "$T1" ] && echo same)" "set same"
expect "C2 after arrival a no-show is refused" "$(as $REC "select mark_no_show('$B1')")" "ERR arrived"
expect "C3 undo arrival, then no-show (who and when kept); arrival on a no-show refused; undo the no-show: confirmed again; undo twice refused" \
  "$(as $REC "select undo_arrived('$B1')") $(as $REC "select mark_no_show('$B1')") $(q "select status || ' ' || (no_show_by = '$REC') from bookings where id = '$B1'") $(as $REC "select mark_arrived('$B1')") $(as $REC "select undo_no_show('$B1')") $(q "select status || ' ' || (no_show_at is null) from bookings where id = '$B1'") $(as $REC "select undo_no_show('$B1')")" \
  "  no_show true ERR is_no_show  confirmed true ERR not_no_show"
q "update bookings set status = 'no_show', no_show_at = now() - interval '25 hours', no_show_by = '$REC' where id = '$B1'" >/dev/null
expect "C4 a no-show marked more than 24 hours ago can no longer be undone (club090.no_show_undo_hours)" "$(as $REC "select undo_no_show('$B1')")" "ERR too_late_to_undo"
expect "C5 not today: refused; another club's staff and a player: forbidden" \
  "$(as $REC "select mark_arrived('$B2')") $(as $OTH "select mark_arrived('$B2')") $(as $PLY "select mark_arrived('$B2')")" "ERR not_today ERR forbidden ERR forbidden"
expect "C6 the desk cannot write arrival columns directly (only through the functions)" \
  "$(as $REC "update bookings set arrived_at = now() where id = '$B2' returning 1" | sed 's/ERR .*/refused/;s/^$/0 rows/')" "refused"

# WS11 (11 Dec, campaign III): a no-show frees the court; if someone booked that time since, undoing the no-show used to
# surface Postgres' raw exclusion error. Now: court_rebooked, nothing changes. CONTROL=rawrebook removes the check.
q "update bookings set no_show_at = now(), no_show_by = '$REC' where id = '$B1'" >/dev/null
q "insert into bookings (id, club_id, court_id, guest_name, start_at, end_at, status, source, created_by, price_usd, fee_usd) values
   ('dddddddd-0000-4000-8000-000000000003', '$Y', '$YA', 'Took the freed court', $NOWH, $NOWH + interval '1 hour', 'confirmed', 'staff', '$REC', 20, 0)" >/dev/null
[ "${CONTROL:-}" = rawrebook ] && mutate_sql $T rawrebook "create or replace function assert_no_rebooking(p_booking uuid) returns void language sql as 'select'" "select prosrc = 'select' from pg_proc where proname = 'assert_no_rebooking'"
expect "C7 undoing a no-show whose court was booked since answers court_rebooked (not a raw database error); both bookings unchanged" \
  "$(as $REC "select undo_no_show('$B1')") $(q "select string_agg(status::text, ',' order by guest_name) from bookings where id in ('$B1', 'dddddddd-0000-4000-8000-000000000003')")" \
  "ERR court_rebooked no_show,confirmed"
q "update bookings set status = 'cancelled', cancelled_at = now() where id = 'dddddddd-0000-4000-8000-000000000003'" >/dev/null
expect "C8 once that booking is cancelled, the same undo succeeds" "$(as $REC "select undo_no_show('$B1')") $(q "select status from bookings where id = '$B1'")" " confirmed"

echo "== R. live desk fingerprint (R2)"
V() { as $REC "select desk_day_version('$Z', $(at "$W + 9" 00:00), $(at "$W + 10" 00:00))"; }
V0=$(V); V1=$(V)
BKR=$(book $Z $ZA "$W + 9" 10:00 11:00); V2=$(V)
q "insert into blocks (club_id, court_id, start_at, end_at, reason, created_by) values ('$Z', '$ZB', $(at "$W + 9" 12:00), $(at "$W + 9" 13:00), 'repair', '$REC')" >/dev/null; V3=$(V)
as $REC "select club_cancel_booking('$BKR', true)" >/dev/null; V4=$(V)
OTHERDAY=$(book $Z $ZA "$W + 11" 10:00 11:00); V5=$(V)
expect "R1 the same view twice: the same fingerprint (32 hex); a booking, a block, a cancellation each change it; another day's booking does not" \
  "$( [ "$V0" = "$V1" ] && echo ${#V0}) $( [ "$V2" != "$V1" ] && echo booked) $( [ "$V3" != "$V2" ] && echo blocked) $( [ "$V4" != "$V3" ] && echo cancelled) $( [ "$V5" = "$V4" ] && echo other-day-same)" \
  "32 booked blocked cancelled other-day-same"
expect "R2 a player, another club's staff and anon cannot read it; more than 8 days is refused" \
  "$(as $PLY "select desk_day_version('$Z', now(), now() + interval '1 day')") $(as $OTH "select desk_day_version('$Z', now(), now() + interval '1 day')") $(anon "select desk_day_version('$Z', now(), now() + interval '1 day')") $(as $REC "select desk_day_version('$Z', now(), now() + interval '9 days')")" \
  "ERR forbidden ERR forbidden ERR permission denied for function desk_day_version ERR bad_range"

echo
echo "$n checks, $fails failed"
mutation_required
[ "$fails" = 0 ] && echo "CLUB090 DESK: PASS" || { echo "CLUB090 DESK: FAIL"; exit 1; }
