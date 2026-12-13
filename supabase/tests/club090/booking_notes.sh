#!/usr/bin/env bash
# Draft 0145: private desk-only booking notes. Scratch copy of club090 (build.sh). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/booking_notes.sh        (SRC=<built db> to choose)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_notes_t
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | tail -1; }
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
# CONTROL=nopurge (11 Dec): the closure trigger removed → N12 must fail (B7 not wired)
[ "${CONTROL:-}" = nopurge ] && mutate_sql $T nopurge "drop trigger booking_notes_purge_on_closure on bookings" "select not exists (select 1 from pg_trigger where tgname = 'booking_notes_purge_on_closure')"
# CONTROL=noremoved (WS2): add_booking_note without its customer_removed refusal → N13 and N15 must fail
[ "${CONTROL:-}" = noremoved ] && mutate_fn $T add_booking_note 'if b.customer_removed_at is not null then' 'if false then'
mutation_required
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
chk "N6 only the note functions (the closure trigger through booking_privacy_erase, B7; the retention run and its health count) read or write the table (no player-facing function can reach it)" \
  "$(q "select string_agg(proname, ' ' order by proname) from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ '\mbooking_notes\M' and proname <> 'booking_notes_list'") $(q "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'booking_notes_list'")" \
  "add_booking_note booking_privacy_erase club_retention_health club_retention_maintenance purge_booking_notes withdraw_booking_note 1"
chk "N6b the WS2 additions: erasure and the retention run are not executable signed in; the health answer is admins' (counts only)" \
  "$(q "select string_agg(p || ':' || has_function_privilege('authenticated', p, 'execute'), ' ' order by p) from unnest(array['booking_privacy_erase(uuid)', 'club_retention_maintenance(integer)', 'purge_booking_notes(timestamp with time zone,uuid,integer)']) p") $(as $OWN "select club_retention_health()")" \
  "booking_privacy_erase(uuid):false club_retention_maintenance(integer):false purge_booking_notes(timestamp with time zone,uuid,integer):false ERR forbidden"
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

echo "== B7 (11 Dec): account closure through the real deletion step erases the player's notes at once"
PL2=$(q "select player_id from bookings where club_id = '$CED' and player_id is not null and player_id <> '$PL' and status = 'confirmed' and start_at > now() limit 1")
B2=$(q "select id from bookings where player_id = '$PL2' and club_id = '$CED' and status = 'confirmed' and start_at > now() limit 1")
BP=$(q "select id from bookings where club_id = '$CED' and player_id is not null and player_id <> '$PL2' and status = 'confirmed' and start_at > now() limit 1")
BW=$(q "select id from bookings where club_id = '$CED' and player_id is null and guest_name is not null and guest_name <> 'Former player' and status = 'confirmed' limit 1")
for b in $B2 $BP $BW; do as $REC "select add_booking_note('$b', 'closure check $b', gen_random_uuid())" >/dev/null; done
STAFFNOTE=$(q "select count(*) from booking_notes where created_by = '$REC' and body is not null")
q "insert into account_deletions (subject_id, requested_via, status) values ('$PL2', 'web', 'closing')" >/dev/null   # the request, as the app makes it
DEL=$(q "select (delete_account_data('$PL2') is not null)::text")
chk "N12 the closing player's booking: note text erased by the deletion step itself (purged, audit row kept)" \
  "$DEL $(q "select player_id is null from bookings where id = '$B2'") $(q "select count(*) from booking_notes where booking_id = '$B2' and body is null and purged_at is not null")$(q "select count(*) from booking_notes where booking_id = '$B2' and body is not null")" "true t 10"
chk "N12b another player's and a walk-in guest's notes are untouched (the walk-in follows the 400-day rule only)" \
  "$(q "select count(*) from booking_notes where booking_id in ('$BP', '$BW') and body like 'closure check %'")" "2"
chk "N12c control: the trigger fires only on that anonymisation (a cancelled booking keeps its notes)" \
  "$(q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where id = '$BP' returning 1") $(q "select count(*) from booking_notes where booking_id = '$BP' and body is not null")" "1 1"

echo "== WS2 (review round 2): no note can restore what the closure erased, in either order"
chk "N13 a note on the closed account's booking afterwards: customer_removed; nothing written" \
  "$(as $REC "select add_booking_note('$B2', 'Jana Probe +961 70 123 456', gen_random_uuid())") $(q "select count(*) from booking_notes where booking_id = '$B2' and body is not null") $(q "select customer_removed_at is not null from bookings where id = '$B2'")" \
  "ERR customer_removed 0 t"
LS() { sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$@"; }
pick() { q "select b.player_id || ' ' || b.id from bookings b where b.club_id = '$CED' and b.player_id is not null and b.player_id not in ('$PL', '$PL2'${1:-}) and b.status = 'confirmed' and b.start_at > now()
            and not exists (select 1 from account_deletions d where d.subject_id = b.player_id) order by b.start_at limit 1" | tr '|' ' '; }
read -r PL3 B3 <<< "$(pick)"
q "insert into account_deletions (subject_id, requested_via, status) values ('$PL3', 'web', 'closing')" >/dev/null
J=$(LS $REC "select add_booking_note('$B3', 'note first $PL3', gen_random_uuid())" - "select (delete_account_data('$PL3') is not null)::text")
chk "N14 the note first, the closure meanwhile: the closure waited for the note, then erased it (no text left on the booking)" \
  "$(echo "$J" | python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); print(d["waited"], d["a"]["ok"], d["b"].get("value"))') $(q "select count(*) from booking_notes where booking_id = '$B3' and body is null and purged_at is not null")/$(q "select count(*) from booking_notes where booking_id = '$B3' and body is not null")" \
  "True True true 1/0"
read -r PL4 B4 <<< "$(pick ", '$PL3'")"
q "insert into account_deletions (subject_id, requested_via, status) values ('$PL4', 'web', 'closing')" >/dev/null
J=$(LS - "select (delete_account_data('$PL4') is not null)::text" $REC "select add_booking_note('$B4', 'note second $PL4', gen_random_uuid())")
chk "N15 the closure first, the note meanwhile: the note waited, then was refused (customer_removed); nothing written" \
  "$(echo "$J" | python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); print(d["waited"], d["a"].get("value"), d["b"].get("error", "no error"))') $(q "select count(*) from booking_notes where booking_id = '$B4' and body is not null")" \
  "True true customer_removed 0"
echo "== the same request sent twice at once (deterministic: the second proven waiting before the first commits)"
R5=$(q "select gen_random_uuid()")
J=$(sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T \
     $REC "select add_booking_note('$B', 'concurrent', '$R5')" $REC "select add_booking_note('$B', 'concurrent', '$R5')")
chk "N11 two adds with one request id at once: the second waits, then answers the first note; one row" \
  "$(echo "$J" | python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); print(d["waited"], d["a"]["value"] == d["b"]["value"])') $(q "select count(*) from booking_notes where request_id = '$R5'")" "True True 1"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "BOOKING NOTES: PASS" || echo "BOOKING NOTES: FAIL"
[ $fails = 0 ]
