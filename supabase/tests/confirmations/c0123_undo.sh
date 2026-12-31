#!/usr/bin/env bash
# 0123 staging package rehearsal (LOCAL ONLY, scratch databases, dropped after):
#   1. the preflight passes on 0001–0122 and fails once 0123 is there
#   2. 0123 applies; the postcheck passes, also after a booking (confirmed at commit, nothing owed)
#   3. supabase/rollback/0123_down.sql gives a schema identical to 0001–0122 (fingerprint); 0123 applies again
#   4. with a confirmation waiting in the queue the undo refuses and changes nothing
#   5. after an undo and a re-apply, bookings confirmed meanwhile are in the new baseline: no late confirmations
#   PSQL="sudo -u postgres psql" bash supabase/tests/confirmations/c0123_undo.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
A=courtbook_c123a; B=courtbook_c123b; FAILS=0; MIG=supabase/migrations/0123_booking_confirmations.sql; DOWN=supabase/rollback/0123_down.sql
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
trap '$PSQL -q -d postgres -c "drop database if exists $A" -c "drop database if exists $B" -c "drop database if exists ${A}c" >/dev/null 2>&1' EXIT
$PSQL -q -d postgres -c "drop database if exists $A" -c "drop database if exists $B" -c "create database $A" >/dev/null 2>&1
$PSQL -q -d $A -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  [ "$(basename "$f" | cut -c1-4)" \< 0123 ] || continue
  $PSQL -q -d $A -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; exit 2; }
done
$PSQL -q -d $A -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null 2>&1 || exit 2
P=c1230000-0000-4000-8000-0000000000a1
$PSQL -q -d $A -v ON_ERROR_STOP=1 >/dev/null 2>&1 <<SQL || exit 2
insert into auth.users (id, phone) values ('$P', '+96172990101');
update profiles set name = 'zz undo', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$P';
update clubs set payment_mode = 'at_desk', max_upcoming_bookings = 20 where slug = 'batroun';
SQL
$PSQL -q -d postgres -c "create database $B template $A" >/dev/null
fp() { $PSQL -At -d $1 -f supabase/tests/schema_fingerprint.sql; }
bad() { $PSQL -X -At -F '|' -d $1 -c "set default_transaction_read_only = on" -f supabase/live/confirmations_0123_$2.sql 2>&1 | awk -F'|' '$NF != "OK" && $0 != "SET" { print }'; }
T0="((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '2 day 10 hours') at time zone 'Asia/Beirut')"
book() {  # <db> <hours after 10:00>: a pay-at-the-club booking as the player; its id
  printf '%s\n' "begin;" "set local role authenticated; set local request.jwt.claim.sub = '$P';" \
    "select booking_id from book_at_desk((select id from courts where name = 'Padel 1'), $T0 + interval '$2 hours', $T0 + interval '$2 hours' + interval '1 hour', gen_random_uuid());" "commit;" \
    | $PSQL -d $1 -X -q -At 2>&1 | grep -E '^[0-9a-f-]{36}$'
}
nconf() { $PSQL -At -d $1 -c "select count(*) from notifications where kind = 'booking_confirmed'"; }

PRE=$(book $B 0)   # confirmed before 0123
b=$(bad $B preflight); [ -z "$b" ]; ok "the preflight passes on 0001–0122${b:+ — $b}" $?
$PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $MIG >/dev/null 2>&1; ok "0123 applies on 0001–0122" $?
b=$(bad $B postcheck); [ -z "$b" ]; ok "the postcheck passes${b:+ — $b}" $?
bad $B preflight | grep -q "P1 nothing of 0123 is here yet"; ok "the preflight fails once 0123 is there" $?
[ "$($PSQL -At -d $B -c "select count(*) from confirmation_baseline where booking_id = '$PRE'")" = 1 ] && [ "$(nconf $B)" = 0 ]; ok "the booking confirmed before 0123 is in the baseline and got no notice" $?
NEW=$(book $B 2)
[ "$(nconf $B)" = 1 ]; ok "a booking after 0123 is confirmed at commit" $?
b=$(bad $B postcheck); [ -z "$b" ]; ok "the postcheck still passes after it${b:+ — $b}" $?
$PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $DOWN >/dev/null 2>&1; ok "the undo applies" $?
[ "$(nconf $B)" = 1 ]; ok "...and keeps the delivered confirmation" $?
$PSQL -q -d $A -v ON_ERROR_STOP=1 -c "select 1" >/dev/null
diff <(fp $A) <(fp $B) >/dev/null; ok "after the undo the schema is identical to 0001–0122" $?
MID=$(book $B 4)   # confirmed while 0123 is undone (0119: no confirmation for the player's own booking)
$PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $MIG >/dev/null 2>&1; ok "0123 applies again after the undo" $?
[ "$($PSQL -At -d $B -c "select count(*) from confirmation_baseline where booking_id in ('$PRE', '$NEW', '$MID')")" = 3 ]; ok "the re-apply puts every booking confirmed by then into the baseline" $?
$PSQL -q -d $B -c "update bookings set created_at = now() - interval '10 minutes'" >/dev/null
[ "$($PSQL -At -d $B -c "set role service_role; select coalesce(recover_booking_confirmation(null)::text, 'none')" | tail -1)" = none ] && [ "$(nconf $B)" = 1 ]; ok "...so recovery owes none of them (no late confirmations)" $?
b=$(bad $B postcheck); [ -z "$b" ]; ok "the postcheck passes after the re-apply${b:+ — $b}" $?
# a confirmation waiting in the queue: the undo refuses and changes nothing
$PSQL -q -d $B -c "insert into notice_outbox (source, profile_id, booking_id, kind) values ('booking', '$P', '$MID', 'booking_confirmed')" >/dev/null
before=$(fp $B | md5sum)
out=$($PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $DOWN 2>&1)
echo "$out" | grep -q "refused: 1 booking confirmation(s) still waiting in notice_outbox"; ok "with a confirmation waiting in the queue the undo refuses" $?
[ "$(fp $B | md5sum)" = "$before" ]; ok "...and nothing changed" $?
# review 7 Dec 10.8: a RE-application never turns an owed confirmation into a "historical" one
$PSQL -q -d $B -v ON_ERROR_STOP=1 >/dev/null <<SQL
delete from notice_outbox;
alter table bookings disable trigger bookings_confirmation;
insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd, created_at)
select c.club_id, c.id, '$P', $T0 + interval '20 days', $T0 + interval '20 days 1 hour', 'confirmed', 'app', '$P', 20, 0, now() - interval '10 minutes'
  from courts c where c.name = 'Padel 2';
alter table bookings enable trigger bookings_confirmation;
SQL
OWED=$($PSQL -At -d $B -c "select id from bookings where start_at = $T0 + interval '20 days' and status = 'confirmed'")
$PSQL -q -d $B -v ON_ERROR_STOP=1 -1 -f $MIG >/dev/null 2>&1; ok "0123 re-applied on top of itself" $?
[ "$($PSQL -At -d $B -c "select count(*) from confirmation_baseline where booking_id = '$OWED'")" = 0 ] \
  && [ "$($PSQL -At -d $B -c "set role service_role; select recover_booking_confirmation(null) = '$OWED'" | tail -1)" = t ]
ok "the re-application did not put the owed booking into the baseline; recovery still confirms it (10.8)" $?
# review 10.9: the migration's lock on bookings is bounded (5 s); behind a long booking transaction it fails and changes nothing
$PSQL -q -d postgres -c "drop database if exists ${A}c" -c "create database ${A}c template $A" >/dev/null
C=${A}c
( printf '%s\n' "begin;" "update bookings set price_usd = price_usd where id = '$PRE';" "select pg_sleep(8);" "commit;" | $PSQL -d $C -X -q >/dev/null 2>&1 ) &
sleep 0.5
t0=$(date +%s%N); out=$($PSQL -q -d $C -v ON_ERROR_STOP=1 -1 -f $MIG 2>&1); rc=$?; ms=$(( ($(date +%s%N) - t0) / 1000000 ))
[ $rc != 0 ] && echo "$out" | grep -q "lock timeout" && [ $ms -lt 7000 ] && [ "$($PSQL -At -d $C -c "select to_regclass('public.booking_confirmations') is null")" = t ]
ok "behind an 8 s booking transaction the migration gives up after its 5 s lock timeout (${ms} ms) and changes nothing" $?
wait
t0=$(date +%s%N); $PSQL -q -d $C -v ON_ERROR_STOP=1 -1 -f $MIG >/dev/null 2>&1; rc=$?; ms=$(( ($(date +%s%N) - t0) / 1000000 ))
[ $rc = 0 ]; ok "once that transaction ended it applies; the whole migration (the lock's lifetime) took ${ms} ms on this database" $?
$PSQL -q -d postgres -c "drop database if exists $C" >/dev/null 2>&1

echo "RESULT: $([ $FAILS = 0 ] && echo PASS || echo FAIL)"
[ $FAILS = 0 ]
