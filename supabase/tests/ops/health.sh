#!/usr/bin/env bash
# Local failure injection for the operational health checks (campaign WS9). On a synthetic 'busy' database (WS5):
# clean, nothing fails; then each failure is injected inside a transaction that is rolled back, and the check that must
# see it does. Then the tool's own read-only guarantee.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/ops/health.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_health; status=0
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
PSQL="$PSQL" bash supabase/tools/synth/generate.sh busy $DB 42 "$(date -u -d '+2 days' +%F)" >/dev/null 2>&1 || { echo "synthetic data failed"; exit 2; }
trap '$PSQL -q -X -d postgres -c "drop database if exists $DB" >/dev/null 2>&1' EXIT
run() {   # injection SQL → the health rows inside the same (rolled-back) transaction
  printf '%s\n' "\\set ON_ERROR_STOP 1" "begin;" "set local session_replication_role = replica;" "$1" "set local session_replication_role = origin;" \
    "\\i supabase/tools/health/health.sql" "rollback;" | $PSQL -X -q -At -F'|' -d $DB 2>&1 | grep '|' | grep -vE '^(t|f)\|'
}
expect() {   # name, injection, area|check, status
  local out row; out=$(run "$2"); row=$(echo "$out" | grep -F "$3|" | head -1)
  if [ "$(echo "$row" | cut -d'|' -f3)" = "$4" ]; then ok "$1 → $3: $4 ($(echo "$row" | cut -d'|' -f4))"
  else bad "$1 (expected $3 $4)" "${row:-no such row} $(echo "$out" | grep -E '^ERROR|psql' | head -2)"; fi
}
clean=$(PSQL="$PSQL" DB=$DB bash supabase/tools/health/health.sh 2>&1); rc=$?
[ $rc = 0 ] && ! echo "$clean" | grep -q '^FAIL' && ok "H0 synthetic busy data: nothing failing ($(echo "$clean" | tail -1))" || bad "H0 clean data fails" "$(echo "$clean" | grep -E '^(FAIL|WARN)' | head -5)"

K="(select court_id from bookings where status = 'confirmed' and start_at > now() order by start_at, court_id limit 1)"
B="(select id from bookings where status = 'confirmed' and start_at > now() order by start_at, court_id limit 1)"
expect "H1 a court booked twice at once (constraint bypassed)" \
  "alter table bookings drop constraint no_double_booking_court; insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, created_by, price_usd, fee_usd)
   select club_id, court_id, start_at, end_at, 'confirmed', 'staff', 'Injected', created_by, 0, 0 from bookings where id = $B;" "bookings|double booked courts" fail
expect "H2 a confirmed booking over a block" \
  "insert into blocks (club_id, court_id, start_at, end_at, reason) select club_id, court_id, start_at, end_at, 'injected' from bookings where id = $B;" "bookings|booked over a block" fail
expect "H3 a future booking on a court switched off" "update courts set active = false where id = $K;" "bookings|future bookings on inactive courts" warn
expect "H4 a migration missing below applied ones (0114 removed)" "drop table platform_fault_cancellations cascade;" "migrations|no gap" fail
expect "H5 a player never told of a booking (missed confirmation)" \
  "insert into confirmation_missed (booking_id, noted_at, reason) select id, now(), 'started' from bookings where id = $B;" "confirmations|missed in 7 days" fail
expect "H6 a notice given up after retries, unresolved" \
  "insert into notice_outbox (tx, source, profile_id, kind, body, status, attempts, escalated_at, created_at)
   select 1, 'notice', id, 'match_message', 'injected', 'pending', 5, now(), now() - interval '1 hour' from profiles where name like 'Synth Player%' order by id limit 1;" "notices|escalated, unresolved" fail
expect "H7 an account deletion stuck after retries" \
  "insert into account_deletions (subject_id, requested_via, status, attempts, next_attempt_at, requested_at) select id, 'web', 'closing', 3, now() - interval '1 hour', now() - interval '3 days' from profiles where name like 'Synth Player%' order by id limit 1;" "deletions|stuck after retries" fail
expect "H8 a deletion request two days old" \
  "insert into account_deletions (subject_id, requested_via, status, requested_at) select id, 'web', 'requested', now() - interval '2 days' from profiles where name like 'Synth Player%' order by id offset 1 limit 1;" "deletions|requests older than 24 h" warn
expect "H9 a photo waiting two days for screening" \
  "insert into player_photo_pending (profile_id, image, width, height, version, uploaded_at) select id, '\x52494646' || '\x00000000'::bytea || '\x57454250' || decode(repeat('00', 60), 'hex'), 128, 128, 1, now() - interval '2 days' from profiles where name like 'Synth Player%' order by id limit 1;" "screening|photos waiting over 24 h" warn
expect "H10 a fee owed back for eight days" \
  "update fee_charges set disposition = 'refund_due', reason = 'club_cancelled', refund_due_at = now() - interval '8 days', collected = true where id = (select id from fee_charges where disposition = 'kept' limit 1);" "finance|refunds overdue (7 days)" warn
expect "H11 a confirmed booking whose notice was never written" \
  "with b as (select b.id from bookings b join booking_confirmations c on c.booking_id = b.id where b.player_id is not null and b.status = 'confirmed' and b.start_at > now() order by b.start_at limit 1)
   , d as (delete from booking_confirmations where booking_id in (select id from b))
   update bookings set created_at = now() - interval '1 hour' where id in (select id from b);" "confirmations|owed now" warn
# the tool cannot write: a write slipped into its query fails in the read-only transaction
cp supabase/tools/health/health.sql /tmp/health_write.sql; echo "delete from bookings;" >> /tmp/health_write.sql
n0=$($PSQL -At -X -d $DB -c "select count(*) from bookings")
out=$(PGOPTIONS="-c default_transaction_read_only=on" $PSQL -X -q -At -d $DB -v ON_ERROR_STOP=1 -c "begin transaction read only" -f /tmp/health_write.sql -c rollback 2>&1); rc=$?
[ $rc != 0 ] && echo "$out" | grep -q "read-only transaction" && [ "$($PSQL -At -X -d $DB -c "select count(*) from bookings")" = "$n0" ] && ok "H12 the checks run read-only: a write slipped in fails, nothing changes" || bad "H12" "rc=$rc"
out=$(PSQL="$PSQL" DB="postgresql://postgres@203.0.113.9/postgres?connect_timeout=2" bash supabase/tools/health/health.sh 2>&1); rc=$?
[ $rc = 2 ] && ok "H13 anything but a local database is refused (or unreachable): exit 2" || bad "H13" "rc=$rc"
echo; [ $status = 0 ] && echo "HEALTH CHECKS: PASS" || echo "HEALTH CHECKS: FAIL"
exit $status
