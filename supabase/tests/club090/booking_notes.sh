#!/usr/bin/env bash
# Draft 0145: private desk-only booking notes. Scratch copy of club090 (build.sh). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/booking_notes.sh        (SRC=<built db> to choose)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_notes_t
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
anon() { $PSQL -X -q -At -d $T -c "set role anon;" -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | tail -1; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004
# a player's app booking at Cedars, and that player
read -r B PL <<< "$(q "select id || ' ' || player_id from bookings where club_id = '$CED' and player_id is not null and source = 'app' and status = 'confirmed' and end_at > now() order by start_at limit 1" | tr '|' ' ')"
[ -n "$B" ] && [ -n "$PL" ] || { echo "SETUP: no app booking"; exit 2; }
R1=$(q "select gen_random_uuid()")
SECRET="paid half by phone, rest at the desk $(date +%s)"

echo "== writing and reading (club staff)"
N1=$(as $REC "select add_booking_note('$B', '  $SECRET  ', '$R1')")
chk "N1 a receptionist adds a note; the owner reads it, trimmed, with its author" \
  "$(as $OWN "select body || '|' || created_by_name || '|' || mine::text from booking_notes_list('$B')")" "$SECRET|$(q "select name from profiles where id = '$REC'")|false"
chk "N2 the same request again: the first note (idempotent, one row)" "$(as $REC "select add_booking_note('$B', '$SECRET', '$R1')") $(q "select count(*) from booking_notes where booking_id = '$B'")" "$N1 1"
chk "N2b another text under the same request id: request_conflict" "$(as $REC "select add_booking_note('$B', 'other', '$R1')")" "ERR request_conflict"
chk "N2c no request id: request_required; empty: note_empty; 501 characters: note_too_long" \
  "$(as $REC "select add_booking_note('$B', 'x', null)") / $(as $REC "select add_booking_note('$B', '   ', gen_random_uuid())") / $(as $REC "select add_booking_note('$B', repeat('a', 501), gen_random_uuid())")" \
  "ERR request_required / ERR note_empty / ERR note_too_long"

echo "== never anyone else"
chk "N3 the booking's own player: list, add and withdraw refused (forbidden); the table itself: permission denied" \
  "$(as $PL "select count(*) from booking_notes_list('$B')") / $(as $PL "select add_booking_note('$B', 'x', gen_random_uuid())") / $(as $PL "select withdraw_booking_note($N1)") / $(as $PL "select count(*) from booking_notes")" \
  "ERR forbidden / ERR forbidden / ERR forbidden / ERR permission denied for table booking_notes"
chk "N4 staff of another club: forbidden, and the same answer as a booking that does not exist" \
  "$(as $OTH "select count(*) from booking_notes_list('$B')") / $(as $OTH "select count(*) from booking_notes_list(gen_random_uuid())") / $(as $OTH "select add_booking_note('$B', 'x', gen_random_uuid())")" \
  "ERR forbidden / ERR forbidden / ERR forbidden"
chk "N5 anon: no function, no table" \
  "$(anon "select count(*) from booking_notes_list('$B')") / $(anon "select count(*) from booking_notes")" \
  "ERR permission denied for function booking_notes_list / ERR permission denied for table booking_notes"
chk "N6 only the four note functions read or write the table (no player-facing function can reach it)" \
  "$(q "select string_agg(proname, ' ' order by proname) from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ '\mbooking_notes\M' and proname <> 'booking_notes_list'") $(q "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'booking_notes_list'")" \
  "add_booking_note purge_booking_notes withdraw_booking_note 1"
leak=$(for f in my_booking my_bookings_money my_booking_payment; do as $PL "select $f(array['$B']::uuid[])::text" ; as $PL "select $f('$B')::text"; done 2>/dev/null | grep -c "$SECRET")
chk "N7 the player's own booking answers (my_booking, my_booking_payment, my_bookings_money) never carry the note" "$leak" "0"
chk "N7b ...nor any booking answer the desk's player view could show (desk_booking as staff has no note field)" \
  "$(as $REC "select (desk_booking('$B')::text like '%$SECRET%')::text")" "false"

echo "== withdrawing, retention, audit"
chk "N8 another receptionist cannot withdraw it (too_late_ask_owner); the manager neither" \
  "$(as $MAN "select withdraw_booking_note($N1)")" "ERR too_late_ask_owner"
R2=$(q "select gen_random_uuid()"); N2=$(as $REC "select add_booking_note('$B', 'second note', '$R2')")
chk "N8b its author withdraws it within 24 h: text erased, row kept with who and when" \
  "$(as $REC "select withdraw_booking_note($N2)") $(q "select (body is null)::text || '|' || (withdrawn_by = '$REC')::text || '|' || length from booking_notes where id = $N2")" " true|true|11"
q "update booking_notes set created_at = now() - interval '25 hours' where id = $N1" >/dev/null
chk "N8c after 24 h its author cannot; an owner can" \
  "$(as $REC "select withdraw_booking_note($N1)") / $(as $OWN "select withdraw_booking_note($N1)") $(q "select (body is null)::text from booking_notes where id = $N1")" "ERR too_late_ask_owner /  true"
chk "N8d the list shows withdrawn notes without their text, and who withdrew them" \
  "$(as $OWN "select count(*) filter (where body is null and withdrawn_at is not null and withdrawn_by_name is not null) || '/' || count(*) from booking_notes_list('$B')")" "2/2"
# retention: an old booking's note is erased by the worker; a closing player's notes are erased at once
R3=$(q "select gen_random_uuid()"); as $REC "select add_booking_note('$B', 'third', '$R3')" >/dev/null
OLD=$(q "select id from bookings where club_id = '$CED' and end_at < now() - interval '1 day' and status = 'confirmed' order by end_at limit 1")
q "insert into booking_notes (booking_id, club_id, body, length, created_by, request_id) values ('$OLD', '$CED', 'old note', 8, '$REC', gen_random_uuid())" >/dev/null
q "update bookings set end_at = end_at - interval '401 days', start_at = start_at - interval '401 days' where id = '$OLD'" >/dev/null 2>&1 || true
chk "N9 retention: the worker erases notes of bookings ended more than 400 days ago (and only those)" \
  "$(q "select purge_booking_notes(now() - interval '400 days')") $(q "select count(*) from booking_notes where booking_id = '$OLD' and body is null and purged_at is not null") $(q "select count(*) from booking_notes where booking_id = '$B' and body is not null")" "1 1 1"
chk "N9b a closing player's notes are erased at once (purge for that player)" "$(q "select purge_booking_notes(now(), '$PL') >= 1") $(q "select count(*) from booking_notes where booking_id = '$B' and body is not null")" "t 0"
chk "N9c purge is the service role's only" "$(as $OWN "select purge_booking_notes(now())")" "ERR permission denied for function purge_booking_notes"
chk "N10 every note keeps who wrote it and when (audit), even erased" "$(q "select count(*) from booking_notes where created_by is null or created_at is null or length is null")" "0"
R4=$(q "select gen_random_uuid()")
q "insert into booking_notes (booking_id, club_id, body, length, created_by, request_id) select '$B', '$CED', 'n' || g, 2, '$REC', gen_random_uuid() from generate_series(1, 50) g" >/dev/null
chk "N10b at most 50 live notes per booking: too_many_notes" "$(as $REC "select add_booking_note('$B', 'one more', '$R4')")" "ERR too_many_notes"
q "delete from booking_notes where body like 'n%' and length = 2" >/dev/null

echo "== the same request sent twice at once"
R5=$(q "select gen_random_uuid()")
( $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$REC';" -c "begin" -c "select add_booking_note('$B', 'concurrent', '$R5')" -c "select pg_sleep(1.5)" -c "commit" > /tmp/notes_a.out 2>&1 ) &
for i in $(seq 1 50); do [ "$(q "select count(*) from pg_stat_activity where query like '%pg_sleep(1.5)%' and state = 'active'")" -ge 1 ] && break; sleep 0.05; done
second=$(as $REC "select add_booking_note('$B', 'concurrent', '$R5')"); wait
chk "N11 two adds with one request id at once: the second waits, then answers the first note; one row" \
  "$([ "$second" = "$(grep -E '^[0-9]+$' /tmp/notes_a.out | head -1)" ] && echo same) $(q "select count(*) from booking_notes where request_id = '$R5'")" "same 1"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "BOOKING NOTES: PASS" || echo "BOOKING NOTES: FAIL"
[ $fails = 0 ]
