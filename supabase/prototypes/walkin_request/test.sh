#!/usr/bin/env bash
# §6 (7 Dec): deterministic reproductions of desk walk-in lost-answer recovery, the current heuristic
# (desk_walk_in_landed: court, start, end, name) against the request-id prototype (proto.sql). LOCAL ONLY, disposable DB.
#   PSQL="sudo -u postgres psql" bash supabase/prototypes/walkin_request/test.sh     (needs courtbook_test: run.sh)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_walkin_proto; status=0
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template courtbook_test" >/dev/null || { echo "needs courtbook_test (run supabase/tests/run.sh)"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/prototypes/walkin_request/proto.sql >/dev/null || exit 2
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
echo; row "scenario" "current heuristic (court,time,name)" "request id (prototype)"; row "--------" "--------" "--------"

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

# safety of the prototype itself
x=$(rid); breq $R1 1 16:00 Ivo $x >/dev/null
[ "$(breq $R1 1 17:00 Ivo $x)" = "ERR request_conflict" ] && ok "P1 the same id with another payload: request_conflict, nothing booked" || bad "P1"
[ "$(breq $R2 1 16:00 Ivo $x)" = "ERR request_conflict" ] && ok "P2 the same id from another account: request_conflict (never someone else's booking)" || bad "P2"
[ "$(q "$(as $R2) select count(*) from desk_request_outcome('$CLUB', '$x');")" = 0 ] && ok "P3 another account cannot look up my request" || bad "P3"
[ "$(q "$(as $R3) select count(*) from desk_request_outcome('$CLUB', '$x');")" = "ERR not_found" ] && ok "P4 staff of another club: not_found" || bad "P4"
q "delete from club_staff where profile_id = '$R1';" >/dev/null
[ "$(breq $R1 1 16:00 Ivo $x)" = "ERR forbidden" ] && ok "P5 removed staff: even a replay is refused (authorization re-checked on every attempt)" || bad "P5"
[ "$(q "$(as $R2) select staff_book_req('$CLUB', '$(CT 1)', $(at 18:00), $(at 18:00) + interval '1 hour', 'Jo', null, null);")" = "ERR request_required" ] && ok "P6 the new call requires an id; the old staff_book is unchanged for old builds" || bad "P6"
[ "$(q "select count(*) from information_schema.role_table_grants where table_name = 'staff_book_requests' and grantee in ('anon', 'authenticated');")" = 0 ] && ok "P7 the request ledger is closed (no grants; RLS on)" || bad "P7"
[ $status = 0 ] && echo "walk-in request id prototype: all checks passed" || echo "walk-in request id prototype: FAILURES"
exit $status
