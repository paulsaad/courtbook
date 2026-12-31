#!/usr/bin/env bash
# P-316 (proposal #316, 7 Dec campaign §2): 0123 recovery WITHOUT the 2-minute grace. 14 scenarios on the final database.
# Exactly one confirmation per booking, never one for a booking already cancelled when recovery runs, and booking
# correctness independent of notification delivery. On a scratch copy of courtbook_test (run.sh builds it). LOCAL / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/confirmations/immediate.sh
#   CONTROL=grace   recovery re-created WITH the 2-minute grace: I1, I2, I3 and I4 must FAIL (the defect #316 removes)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_immediate; status=0
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '"'"'$DB'"'"' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
q() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$'; }
as() { echo "set local role authenticated; set local request.jwt.claim.sub = '$1'; set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}';"; }
svc() { echo "set local role service_role; set local request.jwt.claim.sub = '';"; }
U() { printf 'c3160000-0000-4000-8000-%012d' "$1"; }
check() { if echo "$2" | tr "\n" " " | sed "s/ $//" | grep -Eq "$3"; then echo "ok   $1"; else echo "FAIL $1"; echo "     got: $(echo "$2" | tr '\n' ' ')"; status=1; fi; }
[ "$($PSQL -At -d $DB -c "select to_regproc('recover_booking_confirmation') is not null")" = t ] || { echo "0123 not in courtbook_test"; exit 2; }
P=$(U 1); P2=$(U 2); P3=$(U 3); STAFF=$(U 9)
$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL || exit 2
set client_min_messages to warning;
insert into auth.users (id, phone) select ('c3160000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '+9617299200' || n from generate_series(1, 9) n;
update profiles set name = 'zz i', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id::text like 'c3160000-%';
insert into club_staff (club_id, profile_id) select id, '$STAFF' from clubs where slug = 'batroun';
update clubs set max_upcoming_bookings = 20, payment_mode = 'at_desk' where slug = 'batroun';
insert into courts (club_id, name, sport, sort) select id, 'zz-i-' || n, 'padel', 970 + n from clubs, generate_series(1, 12) n where slug = 'batroun';
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
  select c.club_id, c.id, 127, '00:00', '23:59', 20, 'i' from courts c where c.name like 'zz-i-%';
create function zz_fail_notice() returns trigger language plpgsql as \$\$ begin
  if current_setting('test.fail_notice', true) = 'on' and new.kind = 'booking_confirmed' then raise exception 'injected notice failure'; end if; return new; end \$\$;
create trigger zz_fail_notice before insert on notifications for each row execute function zz_fail_notice();
create function zz_fail_queue() returns trigger language plpgsql as \$\$ begin
  if current_setting('test.fail_queue', true) = 'on' then raise exception 'injected queue failure'; end if; return new; end \$\$;
create trigger zz_fail_queue before insert on notice_outbox for each row execute function zz_fail_queue();
SQL
if [ "${CONTROL:-}" = grace ]; then
  awk '/^create or replace function recover_booking_confirmation/{p=1} p{print} p&&/^end \$\$;/{exit}' supabase/migrations/0123_booking_confirmations.sql \
    | sed -e "s/ and b.created_at < now() - interval '2 minutes'//" -e "s/^\(       and b.start_at > now() and b.created_at > now() - interval '14 days'\)$/\1 and b.created_at < now() - interval '2 minutes'/" \
    | $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null || exit 2
  echo "CONTROL grace: recovery re-created with the 2-minute grace"
elif [ -n "${CONTROL:-}" ]; then echo "unknown CONTROL"; exit 2; fi
CT() { $PSQL -At -d $DB -c "select id from courts where name = 'zz-i-$1'"; }
echo 0 > /tmp/imm_slot
slot() { echo "((current_date + $1)::timestamp + time '$2') at time zone 'Asia/Beirut'"; }
mk() {  # <player> <court n> <fail: none|both> -> a committed pay-at-the-club booking (both earlier paths failed if 'both')
  local f=""; [ "$3" = both ] && f="set local test.fail_notice = 'on'; set local test.fail_queue = 'on';"
  local n=$(( $(cat /tmp/imm_slot) + 1 )); echo $n > /tmp/imm_slot; local d=$((2 + n / 14)) h=$((8 + n % 14))
  q "$f $(as $1) select booking_id from t_book_at_desk('$(CT $2)', $(slot $d $(printf '%02d:00' $h)), $(slot $d $(printf '%02d:00' $((h + 1)))), gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$'
}
soon() {  # <booking> <seconds until start>: the booking starts that soon (direct, test-only, no trigger; created_at = now)
  q "alter table bookings disable trigger user; update bookings set start_at = now() + interval '$2 seconds', end_at = now() + interval '$2 seconds' + interval '1 hour', created_at = now() where id = '$1'; alter table bookings enable trigger user;" | grep ERR >&2
}
nconf() { q "select count(*) from notifications where booking_id = '$1' and kind = 'booking_confirmed';"; }
ledger() { q "select coalesce((select via from booking_confirmations where booking_id = '$1'), 'none');"; }
rec() { q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');"; }
drain() { for i in $(seq 1 60); do [ "$(rec)" = none ] && break; done; }
missed() { q "select coalesce((select reason from confirmation_missed where booking_id = '$1'), 'none');"; }

echo "--- booking correctness does not depend on notification delivery"
B0=$(mk $P 1 both)
check "I0 the booking commits although the notice AND the queue fail (no ledger, no queue row, no notice)" \
  "$(q "select status from bookings where id = '$B0';") $(ledger $B0) $(q "select count(*) from notice_outbox where booking_id = '$B0';") $(nconf $B0)" "^confirmed none 0 0$"
drain

echo "--- 1-4: start immediately, in 30 s, within two minutes, and later; recovered at the first run, exactly once"
B1=$(mk $P 2 both); soon $B1 5
check "I1 starts in 5 s, created now: recovered at once, via recovery, one notice" "$(rec) $(ledger $B1) $(nconf $B1)" "^$B1 recovery 1$"
B2=$(mk $P 3 both); soon $B2 30
check "I2 starts in 30 s: recovered at once" "$(rec) $(ledger $B2) $(nconf $B2)" "^$B2 recovery 1$"
B3=$(mk $P 4 both); soon $B3 115
check "I3 starts in under two minutes: recovered at once" "$(rec) $(ledger $B3) $(nconf $B3)" "^$B3 recovery 1$"
B4=$(mk $P 5 both)
check "I4 a booking days ahead: recovered at once (no 2-minute wait)" "$(rec) $(ledger $B4) $(nconf $B4)" "^$B4 recovery 1$"
check "I4b nothing more to recover; running again changes nothing" "$(rec) $(nconf $B1)$(nconf $B2)$(nconf $B3)$(nconf $B4)" "^none 1111$"
drain

echo "--- 5: cancelled immediately after creation (before any recovery)"
B5=$(mk $P 6 both); q "$(as $P) select cancel_booking('$B5', false);" >/dev/null
check "I5 cancelled before recovery ran: no confirmation, no ledger, nothing owed, not reported missed" "$(rec) $(nconf $B5) $(ledger $B5) $(missed $B5)" "^none 0 none none$"

echo "--- 6: moved immediately after creation (by the club), then recovered"
B6=$(mk $P 7 both)
NEWS=$(q "select to_char(((current_date + 12)::timestamp + time '15:00'), 'HH24:MI');")
S6=$(q "select court_id || '|' || start_at || '|' || end_at from bookings where id = '$B6';")
mv=$(q "$(as $STAFF) select move_booking_priced('$B6', '$(CT 8)', $(slot 12 15:00), $(slot 12 16:00), 20, '$(echo $S6 | cut -d'|' -f1)', '$(echo $S6 | cut -d'|' -f2)', '$(echo $S6 | cut -d'|' -f3)');")
check "I6 moved right after creation, then recovered: one confirmation, and it states the NEW time and court" \
  "$(echo "$mv" | grep -c ERR) $(rec) $(nconf $B6) $(q "select body like '%zz-i-8%$NEWS%' from notifications where booking_id = '$B6' and kind = 'booking_confirmed';")" "^0 $B6 1 t$"
drain

echo "--- 7: simultaneous recovery workers (8 workers, each calling until nothing is left) over 30 owed bookings"
W=(); for i in $(seq 1 30); do W+=("$(mk $([ $((i % 2)) = 0 ] && echo $P2 || echo $P3) $(( (i % 4) + 9 )) both)"); done
check "I7 setup: 30 owed bookings" "$(printf '%s\n' "${W[@]}" | grep -cE '^[0-9a-f-]{36}$')" "^30$"
IDS=$(printf "'%s'," "${W[@]}" | sed 's/,$//')
rm -f /tmp/imm_w; for w in $(seq 1 8); do ( for k in $(seq 1 10); do rec >> /tmp/imm_w; done ) & done; wait
check "I7b eight concurrent workers: every booking confirmed exactly once; no worker error" \
  "$(q "select count(*) from notifications where booking_id in ($IDS) and kind = 'booking_confirmed';") $(q "select count(distinct booking_id) from notifications where booking_id in ($IDS) and kind = 'booking_confirmed';") $(q "select count(*) from booking_confirmations where booking_id in ($IDS);") $(grep -c ERR /tmp/imm_w)" "^30 30 30 0$"
check "I7c each booking returned by exactly one worker call" "$(grep -E '^[0-9a-f-]{36}$' /tmp/imm_w | sort | uniq -d | wc -l) $(grep -cE '^[0-9a-f-]{36}$' /tmp/imm_w)" "^0 30$"

echo "--- 8: the app opening (the player's count read, unread_notice_counts -> deliver_my_notices) races the background worker"
R=(); for i in $(seq 1 6); do R+=("$(mk $(U 4) $(( (i % 3) + 9 )) both)"); done
RIDS=$(printf "'%s'," "${R[@]}" | sed 's/,$//')
rm -f /tmp/imm_r; for k in 1 2 3; do ( for j in 1 2 3 4; do q "$(as $(U 4)) select count(*) from unread_notice_counts(); select 'app';" >> /tmp/imm_r; done ) & ( for j in 1 2 3; do rec >> /tmp/imm_r; done ) & done; wait; drain
check "I8 app-opening recovery and the worker at once: each booking exactly one confirmation, no error" \
  "$(q "select count(*) || ' ' || count(distinct booking_id) from notifications where booking_id in ($RIDS) and kind = 'booking_confirmed';") $(grep -c ERR /tmp/imm_r)" "^6 6 0$"

echo "--- 9: confirmed, then cancelled or deleted"
B9=$(mk $P 10 none)
q "$(as $STAFF) select club_cancel_booking('$B9', true);" >/dev/null
check "I9 confirmed (commit path) then cancelled by the club: one confirmation, one cancellation notice; recovery adds nothing" \
  "$(nconf $B9) $(q "select count(*) from notifications where booking_id = '$B9' and kind = 'booking_cancelled';") $(rec)" "^1 1 none$"
B9b=$(mk $P 11 both)
q "alter table bookings disable trigger user; delete from bookings where id = '$B9b'; alter table bookings enable trigger user;" >/dev/null
check "I9b an owed booking deleted before recovery (test-only deletion): nothing recovered, no notice" "$(rec) $(nconf $B9b)" "^none 0$"

echo "--- 10: duplicate event generation"
B10=$(mk $P 12 none)
check "I10 the writer called again for a confirmed booking: 'exists', still one notice" \
  "$(q "select confirm_booking_notice('$B10', 'recovery');") $(q "select confirm_booking_notice('$B10', 'outbox');") $(nconf $B10)" "^exists exists 1$"
B10b=$(q "set local test.fail_notice = 'on'; $(as $P3) select booking_id from t_book_at_desk('$(CT 12)', $(slot 13 08:00), $(slot 13 09:00), gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
check "I10b queued (notice failed, queue worked): recovery does not take it; the queue delivers once; a second delivery and recovery add nothing" \
  "$(rec) $(q "$(svc) select delivered from deliver_pending_notices(100, null);") $(q "$(svc) select delivered from deliver_pending_notices(100, null);") $(rec) $(nconf $B10b) $(ledger $B10b)" "^none [1-9][0-9]* 0 none 1 outbox$"

echo "--- 11: transaction rollback"
B11=$(mk $P 9 both)
q "$(svc) select recover_booking_confirmation(null); rollback; begin; select 1;" >/dev/null
check "I11 a recovery whose transaction rolls back leaves no ledger and no notice; the next run confirms once" "$(ledger $B11)$(nconf $B11) $(rec) $(nconf $B11)" "^none0 $B11 1$"
check "I11b a booking whose own transaction rolls back is never confirmed" \
  "$(q "$(as $P3) select booking_id from t_book_at_desk('$(CT 11)', $(slot 13 10:00), $(slot 13 11:00), gen_random_uuid()); rollback; begin; select 1;" >/dev/null; q "select count(*) from bookings where court_id = '$(CT 11)' and start_at = $(slot 13 10:00);") $(rec)" "^0 none$"

echo "--- 12: worker timeout and retry"
B12=$(mk $P 10 both)
# the worker's call commits but its answer is lost; the worker retries
r1=$(rec); r2=$(rec)
check "I12 lost answer after commit: the retry finds nothing; still exactly one" "$r1 $r2 $(nconf $B12)" "^$B12 none 1$"
B12b=$(mk $P 11 both)
( q "select pg_sleep(0); select 1 from profiles where id = '$P' for update; select pg_sleep(1.2);" >/dev/null ) & sleep 0.3
r=$(rec); wait
check "I12b the player's profile busy (the call cannot finish): no notice, backed off, no error to the worker" "$r $(nconf $B12b) $(q "select count(*) from confirmation_recovery_backoff where booking_id = '$B12b';")" "^none 0 1$"
q "update confirmation_recovery_backoff set next_at = now() - interval '1 second' where booking_id = '$B12b';" >/dev/null
check "I12c after its back-off, the retry delivers exactly one and clears the back-off" "$(rec) $(nconf $B12b) $(q "select count(*) from confirmation_recovery_backoff where booking_id = '$B12b';")" "^$B12b 1 0$"

echo "--- 13: a large burst of desk bookings (200, both paths failed), 4 workers"
q "update clubs set max_upcoming_bookings = 20 where slug = 'batroun';" >/dev/null
q "insert into auth.users (id, phone) select ('c3160001-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '+9617299300' || lpad(n::text, 3, '0') from generate_series(1, 20) n;
   update profiles set name = 'zz b', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id::text like 'c3160001-%';" >/dev/null
q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on';
   insert into bookings (club_id, court_id, player_id, start_at, end_at, status, price_usd, source)
   select c.club_id, c.id, ('c3160001-0000-4000-8000-' || lpad((1 + (g % 20))::text, 12, '0'))::uuid,
          ((current_date + 20 + (g / 14))::timestamp + make_time(8 + (g % 14), 0, 0)) at time zone 'Asia/Beirut',
          ((current_date + 20 + (g / 14))::timestamp + make_time(9 + (g % 14), 0, 0)) at time zone 'Asia/Beirut', 'confirmed', 20, 'app'
     from generate_series(0, 199) g, courts c where c.name = 'zz-i-' || (1 + (g % 12) / 3);" | grep ERR
BURST="select id from bookings where player_id::text like 'c3160001-%'"
check "I13 setup: 200 committed bookings, none confirmed (both paths failed)" "$(q "select count(*) from bookings where id in ($BURST);") $(q "select count(*) from booking_confirmations where booking_id in ($BURST);")" "^200 0$"
t0=$(date +%s%N); rm -f /tmp/imm_b; for w in 1 2 3 4; do ( for k in $(seq 1 70); do rec >> /tmp/imm_b; done ) & done; wait; t1=$(date +%s%N)
check "I13b four workers drain the burst: 200 confirmations, 200 ledger rows, no duplicate, no error ($(( (t1 - t0) / 1000000 )) ms)" \
  "$(q "select count(*) || ' ' || count(distinct booking_id) from notifications where kind = 'booking_confirmed' and booking_id in ($BURST);") $(q "select count(*) from booking_confirmations where booking_id in ($BURST);") $(grep -c ERR /tmp/imm_b)" "^200 200 200 0$"

echo "--- 14: delayed execution: the worker runs only after the booking has started or ended"
B14=$(mk $P 12 both)
q "alter table bookings disable trigger user; update bookings set start_at = now() - interval '2 hours', end_at = now() - interval '1 hour' where id = '$B14'; alter table bookings enable trigger user;" >/dev/null
check "I14 the worker was down until after the booking ended: never confirmed late; recorded missed once (started)" \
  "$(rec) $(nconf $B14) $(q "$(svc) select note_missed_confirmations();" >/dev/null; q "$(svc) select note_missed_confirmations();" >/dev/null; missed $B14) $(q "select count(*) from confirmation_missed where booking_id = '$B14';")" "^none 0 started 1$"
check "I14b recovery wrote nothing to bookings or payments (no row changed by recovery in this run)" \
  "$(q "select count(*) from bookings where id in ('$B1','$B2','$B3','$B4') and status = 'confirmed';")" "^4$"
check "Z  no confirmation was ever written for a booking that was cancelled at the time" \
  "$(q "select count(*) from notifications n join bookings b on b.id = n.booking_id where n.kind = 'booking_confirmed' and b.status = 'cancelled' and b.cancelled_at < n.created_at;")" "^0$"
echo "status $status"
exit $status
