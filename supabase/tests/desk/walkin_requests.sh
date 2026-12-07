#!/usr/bin/env bash
# 0128 desk walk-in request ids (campaign §4): the 7 reproductions of #319 (current heuristic vs the request id), then
# the request lifecycle. On a scratch copy of courtbook_test; applies 0128 if the copy predates it. LOCAL / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/desk/walkin_requests.sh
#   CONTROL=noledger  staff_book_req without its ledger (a plain call): 2 4 5 6 7 P1 P2 W1 W2 W3 W4 W6 W7 W8 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_walkin; status=0
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template courtbook_test" >/dev/null || { echo "needs courtbook_test (run supabase/tests/run.sh)"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
[ "$($PSQL -At -d $DB -c "select to_regproc('staff_book_req') is not null")" = t ] || $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0128_staff_book_requests.sql >/dev/null || exit 2
if [ "${CONTROL:-}" = noledger ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<'SQL' || exit 2
create or replace function staff_book_req(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz, p_name text, p_phone text, p_request uuid)
returns table (booking_id uuid, booking_status text, court_id uuid, start_at timestamptz, end_at timestamptz, replayed boolean)
language plpgsql security definer set search_path = public as $$
declare v uuid; begin
  if p_request is null then raise exception 'request_required'; end if;
  v := staff_book(p_club, p_court, p_start, p_end, p_name, p_phone);
  return query select b.id, b.status::text, b.court_id, b.start_at, b.end_at, false from bookings b where b.id = v;
end $$;
SQL
  echo "CONTROL noledger: the request id is accepted but not recorded"
elif [ -n "${CONTROL:-}" ]; then echo "unknown CONTROL"; exit 2; fi
q() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$'; }
as() { echo "set local role authenticated; set local request.jwt.claim.sub = '$1';"; }
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
U() { printf 'd5000000-0000-4000-8000-%012d' "$1"; }
R1=$(U 1); R2=$(U 2); R3=$(U 3)   # R1, R2 receptionists of the demo club; R3 staff of another club
$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL || exit 2
insert into auth.users (id, phone) values ('$R1', '+96170550001'), ('$R2', '+96170550002'), ('$R3', '+96170550003');
insert into club_staff (club_id, profile_id) select id, '$R1' from clubs where slug = 'batroun';
insert into club_staff (club_id, profile_id) select id, '$R2' from clubs where slug = 'batroun';
insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes)
  values ('Proto Other', 'zz-proto-other', 30, 6, '08:00', '23:00', 60, 120);
insert into club_staff (club_id, profile_id) select id, '$R3' from clubs where slug = 'zz-proto-other';
update clubs set payment_mode = 'at_desk' where slug = 'batroun';
insert into courts (club_id, name, sport, sort) select id, 'zz-w-' || n, 'padel', 980 + n from clubs, generate_series(1, 8) n where slug = 'batroun';
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
  select c.club_id, c.id, 127, '00:00', '23:59', 20, 'w' from courts c where c.name like 'zz-w-%';
SQL
CLUB=$($PSQL -At -d $DB -c "select id from clubs where slug = 'batroun'")
CT() { $PSQL -At -d $DB -c "select id from courts where name = 'zz-w-$1'"; }
at() { echo "((current_date + 3)::timestamp + time '$1') at time zone 'Asia/Beirut'"; }
book() {   # <who> <court n> <hh:mm> <name>: the current call; prints the id or ERR
  q "$(as $1) select staff_book('$CLUB', '$(CT $2)', $(at $3), $(at $3) + interval '1 hour', '$4', null);"
}
breq() {   # <who> <court n> <hh:mm> <name> <request id>: the prototype call
  q "$(as $1) select booking_id || ' ' || booking_status || ' ' || replayed from staff_book_req('$CLUB', '$(CT $2)', $(at $3), $(at $3) + interval '1 hour', '$4', null, '$5');"
}
landed() { q "$(as $1) select desk_walk_in_landed('$(CT $2)', $(at $3), $(at $3) + interval '1 hour', '$4');"; }   # the current recovery
count() { q "select count(*) from bookings where court_id = '$(CT $1)' and guest_name = '$2' and status = 'confirmed';"; }
mv() { local r; r=$(q "$(as $R2) select move_booking_priced('$1', '$(CT $2)', $(at $3), $(at $3) + interval '1 hour', quote_price('$(CT $2)', $(at $3), $(at $3) + interval '1 hour'), '$(CT $4)', $(at $5), $(at $5) + interval '1 hour');"); echo "$r" | grep -q ERR && echo "move refused: $r" >&2; }   # <booking> <to court n> <to hh:mm> <from court n> <from hh:mm> (what the desk saw)
cancel() { q "$(as $R2) select club_cancel_booking('$1', false);" >/dev/null; }
rid() { q "select gen_random_uuid();"; }
row() { printf '%-58s | %-34s | %s\n' "$1" "$2" "$3"; }
echo; row "scenario" "current heuristic (court,time,name)" "request id (0128)"; row "--------" "--------" "--------"

# 1. two receptionists submit identical details at the same moment
a=$(book $R1 1 10:00 Ali & ); b1=$(book $R2 1 10:00 Ali); wait
id1=$(q "select id from bookings where court_id = '$(CT 1)' and guest_name = 'Ali' and status = 'confirmed';"); mine=$(q "select created_by from bookings where id = '$id1';")
loser=$([ "$mine" = "$R1" ] && echo $R2 || echo $R1)
h=$(landed $loser 1 10:00 Ali)
x=$(rid); y=$(rid); p1=$(breq $R1 2 10:00 Ali $x & breq $R2 2 10:00 Ali $y); wait
pl=$([ "$(q "select created_by from bookings where court_id = '$(CT 2)' and status = 'confirmed';")" = "$R1" ] && echo "$R2 $y" || echo "$R1 $x")
po=$(q "$(as ${pl% *}) select count(*) from desk_request_outcome('$CLUB', '${pl#* }');")
row "1 two receptionists, identical details" "loser told landed=$h (not theirs)" "loser's request: $po booking (truthful)"
[ "$h" = t ] && [ "$po" = 0 ] && [ "$(count 2 Ali)" = 1 ] || bad "1" "h=$h po=$po"

# 2. a successful booking's answer is lost
B=$(book $R1 3 10:00 Bea); h=$(landed $R1 3 10:00 Bea)
x=$(rid); f=$(breq $R1 4 10:00 Bea $x); r=$(breq $R1 4 10:00 Bea $x)
row "2 answer lost after success" "landed=$h (right)" "retry: same booking, replayed=$(echo $r | cut -d' ' -f3)"
[ "$h" = t ] && [ "${f%% *}" = "${r%% *}" ] && echo "$r" | grep -q " true$" && [ "$(count 4 Bea)" = 1 ] || bad "2" "$f / $r"

# 3. R1's attempt never landed; during recovery R2 creates an identical booking
h=$(book $R2 5 10:00 Cem >/dev/null; landed $R1 5 10:00 Cem)
x=$(rid); breq $R2 6 10:00 Cem $(rid) >/dev/null; po=$(q "$(as $R1) select count(*) from desk_request_outcome('$CLUB', '$x');")
row "3 another receptionist books identical during recovery" "R1 told landed=$h (wrong: not R1's)" "R1's request: $po booking (right)"
[ "$h" = t ] && [ "$po" = 0 ] || bad "3"

# 4. R1's booking (answer lost) is cancelled and replaced by an identical walk-in for another person of the same name
B=$(book $R1 7 10:00 Dan); cancel $B; book $R2 7 10:00 Dan >/dev/null; h=$(landed $R1 7 10:00 Dan)
x=$(rid); f=$(breq $R1 8 10:00 Dan $x); cancel ${f%% *}; breq $R2 8 10:00 Dan $(rid) >/dev/null; r=$(breq $R1 8 10:00 Dan $x)
row "4 cancelled and replaced between attempts" "landed=$h (wrong: the replacement)" "retry: own booking, status $(echo $r | cut -d' ' -f2)"
[ "$h" = t ] && [ "${f%% *}" = "${r%% *}" ] && echo "$r" | grep -q " cancelled true$" || bad "4" "$r"

# 5. a receptionist double-clicks confirmation (two identical calls at once)
a=$(book $R1 1 12:00 Eva & ); b=$(book $R1 1 12:00 Eva); wait
e1=$(q "select count(*) from bookings where court_id = '$(CT 1)' and guest_name = 'Eva' and status = 'confirmed';")
x=$(rid); ( breq $R1 2 12:00 Eva $x > /tmp/wp1 ) & ( breq $R1 2 12:00 Eva $x > /tmp/wp2 ) & wait
row "5 double click" "1 booking; the 2nd click: $(echo "$b" | grep -o 'ERR.*' || echo ok)" "1 booking; both clicks get it ($(cat /tmp/wp1 /tmp/wp2 | awk '{print $3}' | sort | tr '\n' '/'))"
[ "$e1" = 1 ] && [ "$(count 2 Eva)" = 1 ] && [ "$(cut -d' ' -f1 /tmp/wp1)" = "$(cut -d' ' -f1 /tmp/wp2)" ] || bad "5"

# 6. a network retry after a successful transaction (the same call sent again later)
book $R1 3 12:00 Fay >/dev/null; again=$(book $R1 3 12:00 Fay)
x=$(rid); f=$(breq $R1 4 12:00 Fay $x); sleep 1; r=$(breq $R1 4 12:00 Fay $x)
row "6 network retry after success" "retry answers: $again" "retry: same booking, replayed=$(echo $r | cut -d' ' -f3)"
[ "$(count 4 Fay)" = 1 ] && [ "${f%% *}" = "${r%% *}" ] || bad "6"

# 7. R1's booking (answer lost) is moved by R2 to another court; R1 recovers, then re-submits
B=$(book $R1 5 12:00 Gus); mv $B 6 14:00 5 12:00; h=$(landed $R1 5 12:00 Gus)
[ "$h" = f ] && book $R1 5 12:00 Gus >/dev/null    # the desk says "not saved", so the receptionist books again
dup=$(q "select count(*) from bookings where guest_name = 'Gus' and status = 'confirmed';")
x=$(rid); f=$(breq $R1 7 12:00 Hal $x); mv ${f%% *} 8 14:00 7 12:00; r=$(breq $R1 7 12:00 Hal $x)
pdup=$(q "select count(*) from bookings where guest_name = 'Hal' and status = 'confirmed';")
row "7 retried after the booking was moved" "landed=$h -> rebooked: $dup bookings for Gus" "retry: the moved booking; $pdup booking for Hal"
[ "$dup" = 2 ] && [ "$pdup" = 1 ] && [ "${f%% *}" = "${r%% *}" ] || bad "7" "dup=$dup pdup=$pdup $r"
echo

# safety
x=$(rid); breq $R1 1 16:00 Ivo $x >/dev/null
[ "$(breq $R1 1 17:00 Ivo $x)" = "ERR request_conflict" ] && ok "P1 the same id with another payload: request_conflict, nothing booked" || bad "P1"
[ "$(breq $R2 1 16:00 Ivo $x)" = "ERR request_conflict" ] && ok "P2 the same id from another account: request_conflict (never someone else's booking)" || bad "P2"
[ "$(q "$(as $R2) select count(*) from desk_request_outcome('$CLUB', '$x');")" = 0 ] && ok "P3 another account cannot look up my request" || bad "P3"
[ "$(q "$(as $R3) select count(*) from desk_request_outcome('$CLUB', '$x');")" = "ERR not_found" ] && ok "P4 staff of another club: not_found" || bad "P4"
q "delete from club_staff where profile_id = '$R1';" >/dev/null
[ "$(breq $R1 1 16:00 Ivo $x)" = "ERR forbidden" ] && ok "P5 removed staff: even a replay is refused (authorization re-checked on every attempt)" || bad "P5"
[ "$(q "$(as $R2) select staff_book_req('$CLUB', '$(CT 1)', $(at 18:00), $(at 18:00) + interval '1 hour', 'Jo', null, null);")" = "ERR request_required" ] && ok "P6 the new call requires an id; the old staff_book is unchanged for old builds" || bad "P6"
[ "$(q "select count(*) from information_schema.role_table_grants where table_name = 'staff_book_requests' and grantee in ('anon', 'authenticated');")" = 0 ] && ok "P7 the request ledger is closed (no grants; RLS on)" || bad "P7"

# the request lifecycle (campaign §4)
R4=$(U 4); q "insert into auth.users (id, phone) values ('$R4', '+96170550004'); insert into club_staff (club_id, profile_id) values ('$CLUB', '$R4');" >/dev/null
x=$(rid); f=$(breq $R4 3 16:00 "Kim  Lee" $x); r=$(breq $R4 3 16:00 " Kim Lee " $x)
[ "${f%% *}" = "${r%% *}" ] && echo "$r" | grep -q " true$" && ok "W1 the same request with only spacing changed in the name is the same request (normalized)" || bad "W1" "$f / $r"
B=${f%% *}
q "alter table bookings disable trigger user; update bookings set start_at = now() - interval '5 hours', end_at = now() - interval '4 hours' where id = '$B'; alter table bookings enable trigger user;" >/dev/null
r=$(breq $R4 3 16:00 "Kim Lee" $x)
[ "${r%% *}" = "$B" ] && [ "$(q "select count(*) from bookings where guest_name like 'Kim%Lee';")" = 1 ] && ok "W2 a retry after the booking has ended returns it; nothing new is booked" || bad "W2" "$r"
x=$(rid); q "$(as $R2) select staff_book('$CLUB', '$(CT 4)', $(at 16:00), $(at 16:00) + interval '1 hour', 'Other', null);" >/dev/null
a=$(breq $R4 4 16:00 Lea $x); q "update bookings set status = 'cancelled' where court_id = '$(CT 4)' and guest_name = 'Other';" >/dev/null; b=$(breq $R4 4 16:00 Lea $x)
[ "$a" = "ERR slot_taken" ] && echo "$b" | grep -q " confirmed false$" && [ "$(q "select count(*) from staff_book_requests where request_id = '$x';")" = 1 ] && ok "W3 a refused attempt records nothing; the retry of that submission books once the slot is free" || bad "W3" "$a / $b"
x=$(rid); f=$(breq $R4 5 16:00 Mo $x); y=$(q "$(as $R2) select string_agg(coalesce(booking_id::text, '-'), ',') from staff_book_req('$CLUB', '$(CT 5)', $(at 16:00), $(at 16:00) + interval '1 hour', 'Mo', null, '$x');")
[ "$y" = "ERR request_conflict" ] && ok "W4 another receptionist reusing my request id with identical details: request_conflict, my booking is not revealed" || bad "W4" "$y"
OTHER=$(q "select id from clubs where slug = 'zz-proto-other';")
q "update clubs set active = true where id = '$OTHER'; insert into courts (club_id, name, sport, sort) values ('$OTHER', 'zz-o-1', 'padel', 1); insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) select '$OTHER', id, 127, '00:00', '23:59', 20, 'o' from courts where name = 'zz-o-1';" >/dev/null
o=$(q "$(as $R3) select booking_id || ' ' || replayed from staff_book_req('$OTHER', (select id from courts where name = 'zz-o-1'), $(at 16:00), $(at 16:00) + interval '1 hour', 'Mo', null, '$x');")
echo "$o" | grep -q " false$" && [ "${o%% *}" != "${f%% *}" ] && ok "W5 the same id in another club is a different request (scope: club)" || bad "W5" "$o"
x=$(rid); rm -f /tmp/wr_*; for i in 1 2 3 4 5 6; do ( breq $R4 6 16:00 Ned $x > /tmp/wr_$i ) & done; wait
[ "$(cat /tmp/wr_* | cut -d' ' -f1 | sort -u | wc -l)" = 1 ] && [ "$(q "select count(*) from bookings where guest_name = 'Ned';")" = 1 ] && [ "$(cat /tmp/wr_* | grep -c ' false$')" = 1 ] && ok "W6 six concurrent calls with one id: one booking, every call answers it, exactly one not a replay" || bad "W6" "$(cat /tmp/wr_*)"
x=$(rid); f=$(breq $R4 7 16:00 Oz $x); q "delete from club_staff where profile_id = '$R4';" >/dev/null
d=$(breq $R4 7 16:00 Oz $x); q "insert into club_staff (club_id, profile_id) values ('$CLUB', '$R4');" >/dev/null; r=$(breq $R4 7 16:00 Oz $x)
[ "$d" = "ERR forbidden" ] && [ "${r%% *}" = "${f%% *}" ] && ok "W7 removed: the replay is refused; re-added: the replay returns the same booking (never a second)" || bad "W7" "$d / $r"
q "insert into staff_book_requests (club_id, request_id, created_by, payload_sha256, requested_start, booking_id, created_at)
   select '$CLUB', gen_random_uuid(), '$R4', '\x00', now() - interval '3 days', '${f%% *}', now() - interval '8 days' from generate_series(1, 30);
   insert into staff_book_requests (club_id, request_id, created_by, payload_sha256, requested_start, booking_id, created_at)
   select '$CLUB', gen_random_uuid(), '$R4', '\x00', now() + interval '20 days', '${f%% *}', now() - interval '8 days' from generate_series(1, 5);" >/dev/null
breq $R4 8 16:00 Pia $(rid) >/dev/null
[ "$(q "select count(*) from staff_book_requests where created_at < now() - interval '7 days' and requested_start < now() - interval '1 day';")" = 10 ] \
  && [ "$(q "select count(*) from staff_book_requests where requested_start > now() + interval '10 days';")" = 5 ] \
  && ok "W8 tidy-up: at most 20 old rows per call; a request whose slot is still ahead is never removed, however old" || bad "W8"
q "$(as $R2) select staff_book('$CLUB', '$(CT 8)', $(at 18:00), $(at 18:00) + interval '1 hour', 'Quin', null);" | grep -qE '^[0-9a-f-]{36}$' && ok "W9 the old staff_book is unchanged (builds without request ids)" || bad "W9"
[ "$(q "$(as $R2) select staff_book_payload('$(CT 1)', now(), now(), 'a', null);")" = "ERR permission denied for function staff_book_payload" ] && ok "W10 the digest function is not callable by clients" || bad "W10"

# review §3 (7 Dec): the digest is a JSON array, not '|'-joined text
d1=$(q "select encode(staff_book_payload('$(CT 1)', now(), now(), 'A|B', 'C'), 'hex') = encode(staff_book_payload('$(CT 1)', now(), now(), 'A', 'B|C'), 'hex');")
d2=$(q "select encode(staff_book_payload('$(CT 1)', now(), now(), 'A', null), 'hex') = encode(staff_book_payload('$(CT 1)', now(), now(), 'A', ''), 'hex');")
d3=$(q "select encode(staff_book_payload('$(CT 1)', now(), now(), 'A\",\"B', null), 'hex') = encode(staff_book_payload('$(CT 1)', now(), now(), 'A', 'B'), 'hex');")
[ "$d1 $d2 $d3" = "f t f" ] && ok "S1 separators inside a name or phone ('|', a quote-comma-quote) never make two requests one; no phone and an empty phone are the same" || bad "S1" "$d1 $d2 $d3"
q "insert into club_staff (club_id, profile_id) values ('$CLUB', '$R1'), ('$CLUB', '$R4') on conflict do nothing;" >/dev/null
x=$(rid); f=$(q "$(as $R1) select booking_id from staff_book_req('$CLUB', '$(CT 2)', $(at 19:00), $(at 19:00) + interval '1 hour', 'Ri|ta', '03|111', '$x');")
r=$(q "$(as $R1) select coalesce(string_agg(booking_id::text, ','), '-') from staff_book_req('$CLUB', '$(CT 2)', $(at 19:00), $(at 19:00) + interval '1 hour', 'Ri', 'ta|03|111', '$x');")
[ "$r" = "ERR request_conflict" ] && ok "S2 the same id re-sent with the separator moved between name and phone: request_conflict (it was the same digest before)" || bad "S2" "$f / $r"

# §4 (7 Dec): Discard withdraws the request id under the request's own lock
x=$(rid); w=$(q "$(as $R1) select count(*) from desk_withdraw_request('$CLUB', '$x');")
late=$(q "$(as $R1) select booking_id from staff_book_req('$CLUB', '$(CT 3)', $(at 19:00), $(at 19:00) + interval '1 hour', 'Late', null, '$x');")
[ "$w $late" = "0 ERR request_withdrawn" ] && [ "$(q "select count(*) from bookings where guest_name = 'Late';")" = 0 ] \
  && ok "D1 discarded before its request arrived: the late request is refused (request_withdrawn), nothing booked" || bad "D1" "$w $late"
x=$(rid); f=$(q "$(as $R1) select booking_id from staff_book_req('$CLUB', '$(CT 3)', $(at 20:00), $(at 20:00) + interval '1 hour', 'Landed', null, '$x');")
w=$(q "$(as $R1) select booking_id from desk_withdraw_request('$CLUB', '$x');")
[ "$w" = "$f" ] && [ "$(q "select count(*) from bookings where guest_name = 'Landed' and status = 'confirmed';")" = 1 ] \
  && ok "D2 Discard of a request that landed: its booking is returned (the desk says saved), nothing withdrawn or cancelled" || bad "D2" "$f / $w"
# the request is mid-booking (holding its lock) when Discard is pressed: Discard waits and sees it landed
x=$(rid)
( printf '%s\n' "begin;" "$(as $R1) select booking_id from staff_book_req('$CLUB', '$(CT 4)', $(at 20:00), $(at 20:00) + interval '1 hour', 'Midway', null, '$x');" "select pg_sleep(1);" "commit;" | $PSQL -d $DB -X -q -At >/dev/null 2>&1 ) &
sleep 0.4; w=$(q "$(as $R1) select coalesce(booking_id::text, '-') from desk_withdraw_request('$CLUB', '$x');"); wait
[ -n "$w" ] && [ "$w" != "-" ] && [ "$w" = "$(q "select id from bookings where guest_name = 'Midway';")" ] && ok "D3 Discard while the request is being booked: it waits for it and reports it saved (one booking)" || bad "D3" "$w"
x=$(rid); q "$(as $R1) select count(*) from desk_withdraw_request('$CLUB', '$x');" >/dev/null
[ "$(q "$(as $R2) select count(*) from desk_withdraw_request('$CLUB', '$x');")" = "ERR request_conflict" ] && [ "$(q "$(as $R3) select count(*) from desk_withdraw_request('$CLUB', '$x');")" = "ERR forbidden" ] \
  && [ "$(q "$(as $R1) select count(*) from desk_request_outcome('$CLUB', '$x');")" = 0 ] \
  && ok "D4 a withdrawn id: another receptionist's withdrawal is refused, another club's staff forbidden, the outcome shows nothing" || bad "D4"
# §4 the cases a desk meets
x=$(rid); f=$(breq $R1 5 19:00 Pat $x); r=$(breq $R1 5 19:00 Pat $x); y=$(rid); g=$(breq $R2 5 19:00 Pat $y)
[ "${f%% *}" = "${r%% *}" ] && [ "$g" = "ERR slot_taken" ] && [ "$(q "select count(*) from bookings where guest_name = 'Pat';")" = 1 ] \
  && ok "M1 two receptionists enter the same walk-in (each with its own request id): one booking, the second is told the slot is taken" || bad "M1" "$f / $g"
x=$(rid); f=$(breq $R1 6 19:00 Sam $x); r=$(breq $R1 6 19:00 "Sam Two" $x)
[ "$r" = "ERR request_conflict" ] && ok "M2 changed input under the same id: request_conflict (a changed form is a new submission with a new id)" || bad "M2" "$r"
[ $status = 0 ] && echo "walk-in request ids: all checks passed" || echo "walk-in request ids: FAILURES"
exit $status
