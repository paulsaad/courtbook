#!/usr/bin/env bash
# 0123 booking confirmations: exactly one per booking, recovery from committed bookings, concurrent cancellation,
# ledger uniqueness, no historical notices, no money touched (PR #292 §1.1; Paul, 6 Dec). LOCAL ONLY / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/confirmations/c0123.sh
# Builds its own database at 0122 with a confirmed booking (must stay in the baseline) and a pending hold (C6), applies
# 0123 on that data, then tests. Faults are injected with test-only triggers driven by two session settings:
#   test.fail_notice = on  -> inserting a notification fails;   test.fail_queue = on -> inserting into notice_outbox fails.
# CONTROL=noledger  the ledger is not unique and the writer does not rely on it: C3b must FAIL.
# CONTROL=keyshare  recovery takes FOR KEY SHARE (does not exclude another recovery run): C3 must FAIL.
# CONTROL=noskip    recovery waits for a busy booking instead of skipping it: C11a must FAIL.
# CONTROL=starve    recovery as reviewed at fedafa7c (one candidate, no back-off): V2 must FAIL (review 10.3).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
DB=courtbook_c0123
status=0
QUIET="-c 'set client_min_messages to warning'"
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '"'"'$DB'"'"' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 $QUIET -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do
  [ "$(basename $f | cut -c1-4)" \> "0122" ] && continue
  eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 $QUIET -f "$f" >/dev/null || { echo "MIGRATION FAILED: $f"; exit 2; }
done
eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 $QUIET -f supabase/seed.sql >/dev/null || exit 2

q() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$'; }
check() { if echo "$2" | tr "\n" " " | sed "s/ $//" | grep -Eq "$3"; then echo "ok   $1"; else echo "FAIL $1"; echo "     got: $(echo "$2" | tr '\n' ' ')"; status=1; fi; }
as() { echo "set local role authenticated; set local request.jwt.claim.sub = '$1'; set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}';"; }
svc() { echo "set local role service_role; set local request.jwt.claim.sub = '';"; }
U() { printf 'c1230000-0000-4000-8000-%012d' "$1"; }
P=$(U 1); P2=$(U 2); P3=$(U 3); P4=$(U 4); STAFF=$(U 9)
T0="((date_trunc('day', now() at time zone 'Asia/Beirut') + interval '2 day 9 hours') at time zone 'Asia/Beirut')"
slot() { echo "$T0 + interval '$1 hours'"; }    # tomorrow+1, 09:00 + n hours, Beirut

$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL || exit 2
insert into auth.users (id, phone) values ('$P','+96172990001'), ('$P2','+96172990002'), ('$P3','+96172990003'), ('$P4','+96172990004'), ('$STAFF','+96172990009');
update profiles set name = 'zz c ' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in ('$P','$P2','$P3','$P4','$STAFF');
insert into club_staff (club_id, profile_id) select id, '$STAFF' from clubs where slug = 'batroun';
update clubs set max_upcoming_bookings = 20 where slug = 'batroun';   -- many bookings per player here
SQL
COURT() { $PSQL -At -d $DB -c "select id from courts where name = 'Padel $1'"; }
C1=$(COURT 1); C2=$(COURT 2); C3=$(COURT 3)
CLUB=$($PSQL -At -d $DB -c "select id from clubs where slug = 'batroun'")
mode() { $PSQL -q -d $DB -c "update clubs set payment_mode = '$1' where id = '$CLUB'" >/dev/null; }
desk() {  # <player> <court> <hour>: a pay-at-the-club booking, its id
  mode at_desk
  q "$(as $1) select booking_id from book_at_desk('$2', $(slot $3), $(slot $3) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$'
}
nconf() { q "select count(*) from notifications where booking_id = '$1' and kind = 'booking_confirmed';"; }
ledger() { q "select coalesce((select via from booking_confirmations where booking_id = '$1'), 'none');"; }
within() { if [ "$1" -ge "$2" ] && [ "$1" -lt "$3" ]; then echo in_time; else echo "took_${1}ms"; fi; }   # <ms> <min> <max>
backdate() { $PSQL -q -d $DB -c "update bookings set created_at = now() - interval '10 minutes' where id = '$1'" >/dev/null; }

echo "--- before 0123: a confirmed booking (baseline) and a pending hold (C6)"
BASE=$(desk $P $C1 0)
mode simulated
HOLD=$(q "$(as $P2) select booking_id from hold_slot('$CLUB', '$C1', $(slot 2), $(slot 2) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
HOLDPAY=$($PSQL -At -d $DB -c "select id from payments where booking_id = '$HOLD'")
check "setup: one confirmed booking and one pending hold exist before 0123" "$(q "select (select status from bookings where id = '$BASE') || ' ' || (select status from bookings where id = '$HOLD');")" "^confirmed pending$"

echo "--- apply 0123"
eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 $QUIET -f supabase/migrations/0123_booking_confirmations.sql >/dev/null || { echo "FAIL 0123 did not apply"; exit 1; }
# INTEGRATED=1 (review item 10.10, 7 Dec): the same checks on the FINAL database: 0124, 0125 and 0126 (M1 restrict:
# owner-only bookings, cancel_booking owner-only) applied right after 0123, in the release order. Staff then cancel
# through club_cancel_booking, the only staff path after 0126.
STAFF_CANCEL=cancel_booking
if [ "${INTEGRATED:-}" = 1 ]; then
  for f in $(ls supabase/migrations/*.sql | sort); do
    [ "$(basename $f | cut -c1-4)" \> "0123" ] || continue
    eval $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 $QUIET -f "$f" >/dev/null || { echo "FAIL $f did not apply after 0123"; exit 1; }
  done
  STAFF_CANCEL=club_cancel_booking
  echo "INTEGRATED: $(ls supabase/migrations/*.sql | sort | tail -1 | xargs basename) applied; staff cancel through $STAFF_CANCEL"
fi
# test-only fault injection
$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<'SQL' || exit 2
create function pg_temp_fail_notice() returns trigger language plpgsql as $$ begin
  if (current_setting('test.fail_notice', true) = 'on' and new.kind = 'booking_confirmed') or current_setting('test.fail_notice', true) = 'all' then
    raise exception 'injected notice failure'; end if; return new; end $$;
create trigger zz_test_fail_notice before insert on notifications for each row execute function pg_temp_fail_notice();
create function pg_temp_fail_queue() returns trigger language plpgsql as $$ begin
  if current_setting('test.fail_queue', true) = 'on' then raise exception 'injected queue failure'; end if; return new; end $$;
create trigger zz_test_fail_queue before insert on notice_outbox for each row execute function pg_temp_fail_queue();
-- review §3 (7 Dec): the diagnostic record of a failure can fail too (notice_failures)
create function pg_temp_fail_diag() returns trigger language plpgsql as $$ begin
  if current_setting('test.fail_diag', true) = 'on' then raise exception 'injected diagnostic failure'; end if; return new; end $$;
create trigger zz_test_fail_diag before insert on notice_failures for each row execute function pg_temp_fail_diag();
create function pg_temp_slow_notice() returns trigger language plpgsql as $$ begin
  if current_setting('test.slow_notice', true) = 'on' then perform pg_sleep(1); end if; return new; end $$;
create trigger zz_test_slow_notice before insert on notifications for each row execute function pg_temp_slow_notice();
-- the moment a booking's status actually became cancelled (bookings.cancelled_at is its transaction's START: a
-- cancellation that waited for recovery's lock started before the confirmation was written, yet changed the row after)
create table zz_test_cancel_clock (booking_id uuid primary key, at timestamptz not null);
create function pg_temp_cancel_clock() returns trigger language plpgsql security definer set search_path = public as $$ begin
  insert into zz_test_cancel_clock values (new.id, clock_timestamp()) on conflict do nothing; return null; end $$;
create trigger zz_test_cancel_clock after update of status on bookings for each row when (new.status = 'cancelled') execute function pg_temp_cancel_clock();
SQL
case "${CONTROL:-}" in
  "") ;;
  noledger) $PSQL -q -d $DB -c "alter table booking_confirmations drop constraint booking_confirmations_pkey;" >/dev/null
            sed -e 's/  on conflict (booking_id) do nothing//' supabase/migrations/0123_booking_confirmations.sql \
              | awk '/^create or replace function confirm_booking_notice/{p=1} p{print} p&&/^end \$\$;/{exit}' | $PSQL -q -d $DB >/dev/null
            echo "CONTROL: the ledger is not unique" ;;
  noskip) sed -e 's/for no key update of b skip locked;/for no key update of b;/' supabase/migrations/0123_booking_confirmations.sql \
            | awk '/^create or replace function recover_booking_confirmation/{p=1} p{print} p&&/^end \$\$;/{exit}' | $PSQL -q -d $DB >/dev/null
          echo "CONTROL: recovery waits for a busy booking instead of skipping it" ;;
  keyshare) sed -e 's/for no key update of b skip locked;/for key share of b skip locked;/' supabase/migrations/0123_booking_confirmations.sql \
            | awk '/^create or replace function recover_booking_confirmation/{p=1} p{print} p&&/^end \$\$;/{exit}' | $PSQL -q -d $DB >/dev/null
          echo "CONTROL: recovery runs do not exclude each other" ;;
  starve) awk '/^create or replace function recover_booking_confirmation/{p=1} p{print} p&&/^end \$\$;/{exit}' supabase/migrations/0123_booking_confirmations.sql \
            | sed -e '/confirmation_recovery_backoff k where k.booking_id = b.id/d' -e 's/^      continue;$/      return null;/' | $PSQL -q -d $DB >/dev/null
          echo "CONTROL: recovery as reviewed at fedafa7c (stops at a failing candidate, no back-off)" ;;
  *) echo "unknown CONTROL=$CONTROL"; exit 2 ;;
esac

check "B1 the baseline holds the booking confirmed before 0123, not the hold" \
  "$(q "select count(*) filter (where booking_id = '$BASE') || ' ' || count(*) filter (where booking_id = '$HOLD') from confirmation_baseline;")" "^1 0$"
check "B2 no historical notice: the baseline booking gets none, even from recovery" \
  "$(backdate $BASE; q "$(svc) select recover_booking_confirmation(null);") $(nconf $BASE)" "^0$|^ 0$"

echo "--- the commit path"
B=$(desk $P $C2 1)
check "C12 a pay-at-the-club booking: exactly one confirmation at once, ledger via commit, with the payment line" \
  "$(nconf $B) $(ledger $B) $(q "select body from notifications where booking_id = '$B';")" "^1 commit Your booking at .+, Padel 2, .+ is confirmed\. Pay \\\$[0-9]+ at the club\.$"
check "C12b the player's own booking is confirmed too (P3b); no other notice" "$(q "select count(*) from notifications where profile_id = '$P' and booking_id = '$B';")" "^1$"
check "C6 the hold that existed when 0123 was applied, confirmed by its demo payment: exactly one confirmation" \
  "$(mode simulated; q "$(svc) select confirm_payment('$HOLDPAY', 'c6-ref', (select total_usd from payments where id = '$HOLDPAY'));") $(nconf $HOLD) $(q "select body from notifications where booking_id = '$HOLD';")" \
  "^confirmed 1 .*Paid \\\$[0-9.]+ \(demo payment\)\.$"
check "C9 the old 0119 branch no longer adds a second one (hold confirmed by someone else)" "$(nconf $HOLD)" "^1$"
G=$(q "select gen_random_uuid();")
check "C14 confirmed and cancelled in one transaction: no confirmation" \
  "$(q "$(as $P3) select booking_id from book_at_desk('$C3', $(slot 3), $(slot 3) + interval '1 hour', '$G'); select cancel_booking((select id from bookings where client_token = '$G'), false);" >/dev/null; mode at_desk; q "select count(*) from notifications n join bookings b on b.id = n.booking_id where b.client_token = '$G' and n.kind = 'booking_confirmed';")" "^0$"
check "C13 a desk walk-in (no player) gets nothing" \
  "$(W=$(q "$(as $STAFF) select staff_book('$CLUB', '$C3', $(slot 5), $(slot 5) + interval '1 hour', 'Walk In', null);" | grep -E '^[0-9a-f-]{36}$'); nconf $W)" "^0$"

echo "--- path 2: the queue (notice insert fails at commit)"
mode at_desk
B1=$(q "set local test.fail_notice = 'on'; $(as $P4) select booking_id from book_at_desk('$C2', $(slot 4), $(slot 4) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
check "C1 the booking committed although the notice failed; one queued confirmation, no ledger yet" \
  "$(q "select status from bookings where id = '$B1';") $(nconf $B1) $(ledger $B1) $(q "select count(*) from notice_outbox where booking_id = '$B1' and kind = 'booking_confirmed' and status = 'pending';")" "^confirmed 0 none 1$"
check "C15 a later change notice does not supersede the queued confirmation (a staff move first)" \
  "$(q "$(as $STAFF) select move_booking_priced('$B1', '$C3', $(slot 6), $(slot 6) + interval '1 hour', quote_price('$C3', $(slot 6), $(slot 6) + interval '1 hour'), '$C2', $(slot 4), $(slot 4) + interval '1 hour') is not null;") $(q "$(svc) select delivered || '/' || superseded from deliver_pending_notices(100, null);") $(nconf $B1) $(ledger $B1)" \
  "^t 1/0 1 outbox$"
check "C1b delivered once; delivering again changes nothing" "$(q "$(svc) select delivered from deliver_pending_notices(100, null);") $(nconf $B1)" "^0 1$"

echo "--- path 3: recovery (the notice AND the queue fail at commit)"
B2=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P4) select booking_id from book_at_desk('$C2', $(slot 7), $(slot 7) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
check "C2 the booking committed although both failed: no notice, no queue row, no ledger" \
  "$(q "select status from bookings where id = '$B2';") $(nconf $B2) $(q "select count(*) from notice_outbox where booking_id = '$B2';") $(ledger $B2)" "^confirmed 0 0 none$"
H0=$(q "select md5(string_agg(b::text, ',' order by b.id)) from bookings b; select md5(coalesce(string_agg(p::text, ',' order by p.id), '')) from payments p;" | tr '\n' ' ')
# proposal (7 Dec, §4): no grace. Both earlier paths failed inside the booking's own transaction, so the booking is owed
# the moment it commits; recovery takes it at once (the commit and queue paths never race it: see grace.sh on #315)
H1=$(q "select md5(string_agg(b::text, ',' order by b.id)) from bookings b; select md5(coalesce(string_agg(p::text, ',' order by p.id), '')) from payments p;" | tr '\n' ' ')
check "C2b immediately after commit (no grace), recovery creates exactly one, via recovery" "$(q "$(svc) select recover_booking_confirmation(null) = '$B2';") $(nconf $B2) $(ledger $B2)" "^t 1 recovery$"
H2=$(q "select md5(string_agg(b::text, ',' order by b.id)) from bookings b; select md5(coalesce(string_agg(p::text, ',' order by p.id), '')) from payments p;" | tr '\n' ' ')
check "C2d recovery changed no booking and no payment (row digests identical)" "$([ "$H1" = "$H2" ] && echo same || echo "changed: $H1 / $H2")" "^same$"
check "C2e nothing more to recover" "$(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');")" "^none$"

echo "--- review §3 (7 Dec): the notice, the queue AND the diagnostic record all fail at commit"
DF0=$(q "select count(*) from notice_failures;")
B3=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; set local test.fail_diag = 'on'; $(as $P4) select booking_id from book_at_desk('$C2', $(slot 26), $(slot 26) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$|ERR')
check "C16 the booking committed although all three failed (no error reached the booking): confirmed, nothing queued or recorded" \
  "$(q "select status from bookings where id = '$B3';") $(nconf $B3) $(q "select count(*) from notice_outbox where booking_id = '$B3';") $(ledger $B3) $(( $(q "select count(*) from notice_failures;") - DF0 ))" "^confirmed 0 0 none 0$"
backdate $B3
check "C16b recovery still delivers exactly one confirmation afterwards" "$(q "$(svc) select recover_booking_confirmation(null) = '$B3';") $(nconf $B3) $(ledger $B3)" "^t 1 recovery$"
# the same for a payment confirmation (the booking confirmed inside confirm_payment's transaction): the money record stands
mode simulated
HP=$(q "$(as $P3) select payment_id from hold_slot('$CLUB', '$C3', $(slot 27), $(slot 27) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
HB=$(q "select booking_id from payments where id = '$HP';")
r=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; set local test.fail_diag = 'on'; $(svc) select confirm_payment('$HP', 'c16-ref', (select total_usd from payments where id = '$HP'));")
check "C16c a payment confirmation with all three failing: confirmed and paid, nothing lost" "$r $(q "select status from bookings where id = '$HB';") $(q "select status || ' ' || provider_ref from payments where id = '$HP';")" "^confirmed (WARNING: .*)?confirmed paid c16-ref$"
backdate $HB   # its confirmation is owed now: recovered here, so no later check meets it (with or without P-316's grace)
check "C16c2 ... and recovery delivers that payment's confirmation once" "$(q "$(svc) select recover_booking_confirmation(null) = '$HB';") $(nconf $HB)" "^t 1$"
mode at_desk
# and a staff cancellation's notice (notify_booking_player): the cancellation stands
B4=$(desk $P2 $C3 28)
DF1=$(q "select count(*) from notice_failures;")
# the desk's cancellation call: club_cancel_booking from 0125 on (M1; integration/m1_0123.sh runs this file on that
# schema, where cancel_booking refuses staff), cancel_booking before it
CANCEL=$([ "$(q "select to_regproc('club_cancel_booking') is not null;")" = t ] && echo "club_cancel_booking('$B4', false)" || echo "cancel_booking('$B4', true)")
r=$(q "set local test.fail_notice = 'all'; set local test.fail_queue = 'on'; set local test.fail_diag = 'on'; $(as $STAFF) select $CANCEL;")
check "C16d a staff cancellation with its notice, the queue and the diagnostic all failing: the cancellation commits, nothing recorded" \
  "$(echo "$r" | grep -q ERR && echo "$r" || echo ok) $(q "select status from bookings where id = '$B4';") $(q "select count(*) from notifications where booking_id = '$B4' and kind = 'booking_cancelled';") $(( $(q "select count(*) from notice_failures;") - DF1 ))" "^ok cancelled 0 0$"
# Not an error PL/pgSQL can catch (WHEN OTHERS excludes query_canceled): a statement timeout during the commit-time
# confirmation. It cannot happen: PostgreSQL disarms statement_timeout before COMMIT runs deferred triggers, so a slow
# confirmation (1 s here, under a 300 ms timeout) neither fails nor half-writes the booking. Only an explicit
# pg_cancel_backend could interrupt it, and that rolls the whole transaction back (no booking without its records).
TK=$(q "select gen_random_uuid();")
r=$(q "set local statement_timeout = '300ms'; set local test.slow_notice = 'on'; $(as $P4) select booking_id from book_at_desk('$C1', $(slot 29), $(slot 29) + interval '1 hour', '$TK');")
check "C17 a slow commit-time confirmation under a short statement timeout: booked, with exactly one confirmation" \
  "$(echo "$r" | grep -c 'statement timeout') $(q "select count(*) from bookings where client_token = '$TK' and status = 'confirmed';") $(nconf "$(q "select id from bookings where client_token = '$TK';")")" "^0 1 1$"
check "C17b the client's retry with the same token returns that booking (already), still one" \
  "$(q "$(as $P4) select (book_at_desk('$C1', $(slot 29), $(slot 29) + interval '1 hour', '$TK')).already;") $(q "select count(*) from bookings where client_token = '$TK';")" "^t 1$"

echo "--- deletion, uniqueness and concurrency"
q "$(as $P4) select delete_notification(id) from notifications where booking_id = '$B2';" >/dev/null   # Activity: delete one (0042)
check "C4 the player deletes the confirmation; recovery never re-creates it (the ledger row stays)" \
  "$(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');") $(nconf $B2) $(ledger $B2)" "^none 0 recovery$"
B3=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P3) select booking_id from book_at_desk('$C1', $(slot 8), $(slot 8) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
backdate $B3
F0=$(q "select count(*) from notice_failures;")
# six recovery runs whose transactions overlap (each stays open 0.6 s): never two on one booking, and nobody fails
for i in 1 2 3 4 5 6; do ( printf '%s\n' "begin;" "$(svc) select recover_booking_confirmation(null);" "select pg_sleep(0.6);" "commit;" | $PSQL -d $DB -X -q >/dev/null 2>&1 ) & done; wait
check "C3 six overlapping recoveries: one ledger row, one notice, no failure recorded" \
  "$(q "select count(*) from booking_confirmations where booking_id = '$B3';") $(nconf $B3) $(( $(q "select count(*) from notice_failures;") - F0 ))" "^1 1 0$"
# two writers on one booking at once (as the queue and recovery could be): the ledger lets exactly one through
B4=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P3) select booking_id from book_at_desk('$C1', $(slot 6), $(slot 6) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
for i in 1 2; do ( printf '%s\n' "begin;" "select confirm_booking_notice('$B4', 'outbox');" "select pg_sleep(0.6);" "commit;" | $PSQL -d $DB -X -q -At 2>&1 | grep -E 'created|exists|ERROR' > /tmp/c0123_w$i ) & sleep 0.1; done; wait
check "C3b two writers at once: one created, the other did not write (exists, or gave up)" \
  "$(cat /tmp/c0123_w1 /tmp/c0123_w2 | sort | tr '\n' ' ' | sed 's/ *$//') $(nconf $B4)" "^created (ERROR.*|exists) 1$"
check "C10 a player's own count read recovers their owed confirmation" \
  "$(B5=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P3) select booking_id from book_at_desk('$C1', $(slot 10), $(slot 10) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$'); backdate $B5; q "$(as $P3) select notices > 0 from unread_notice_counts();"; nconf $B5; ledger $B5)" "^t 1 recovery$"
check "C10b another player's count read never recovers someone else's (p_profile); the worker then does" \
  "$(B6=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P3) select booking_id from book_at_desk('$C3', $(slot 11), $(slot 11) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$'); backdate $B6; q "$(as $P2) select 1 from unread_notice_counts();" >/dev/null; nconf $B6; q "$(svc) select recover_booking_confirmation(null) = '$B6';"; nconf $B6)" "^0 t 1$"

echo "--- concurrent cancellation (Paul, 6 Dec)"
B7=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P) select booking_id from book_at_desk('$C3', $(slot 12), $(slot 12) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
backdate $B7
# (a) the cancellation is in flight (its transaction holds the booking FOR UPDATE): recovery skips it at once
( printf '%s\n' "begin;" "$(as $P) select cancel_booking('$B7', false);" "select pg_sleep(1.5);" "commit;" | $PSQL -d $DB -X -q >/dev/null 2>&1 ) &
sleep 0.4
t0=$(date +%s%N); r=$(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');"); ms=$(( ($(date +%s%N) - t0) / 1000000 ))
wait
check "C11a cancellation in flight: recovery skips the booking without waiting (under 1 s; the cancellation holds it 1.5 s)" "$r $(within $ms 0 1000)" "^none in_time$"
check "C11b after the cancellation commits: no confirmation, no ledger, nothing to recover" \
  "$(q "select status from bookings where id = '$B7';") $(nconf $B7) $(ledger $B7) $(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');")" "^cancelled 0 none none$"
# (b) recovery's transaction is in flight first: a cancellation starting then waits only for that one short transaction,
#     and the confirmation (true until the cancellation) precedes it
B8=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P) select booking_id from book_at_desk('$C2', $(slot 13), $(slot 13) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
backdate $B8
( printf '%s\n' "begin;" "$(svc) select recover_booking_confirmation(null);" "select pg_sleep(0.8);" "commit;" | $PSQL -d $DB -X -q >/dev/null 2>&1 ) &
sleep 0.3
t0=$(date +%s%N); c=$(q "$(as $P) select cancel_booking('$B8', false); select status from bookings where id = '$B8';"); ms=$(( ($(date +%s%N) - t0) / 1000000 ))
wait
check "C11c recovery first: the cancellation waits for recovery's transaction (it holds the booking) and then commits (0.3 to 2 s)" "$c $(within $ms 300 2000)" "^cancelled in_time$"
check "C11d the confirmation was written before the status changed to cancelled, and only once" \
  "$(nconf $B8) $(ledger $B8) $(q "select c.created_at < k.at from booking_confirmations c join zz_test_cancel_clock k using (booking_id) where booking_id = '$B8';")" "^1 recovery t$"
check "C11e a cancellation (own) leaves no later confirmation: recovery has nothing to do" "$(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');")" "^none$"

echo "--- stress: cancellations racing recovery runs"
T1=$($PSQL -At -d $DB -c "select id from courts where name = 'Tennis 1'"); T2=$($PSQL -At -d $DB -c "select id from courts where name = 'Tennis 2'")
SB=(); SP=()
for i in 0 1 2 3 4 5 6 7 8 9 10 11; do
  pl=$( case $((i % 3)) in 0) echo $P;; 1) echo $P2;; 2) echo $P4;; esac ); ct=$([ $((i % 2)) = 0 ] && echo $T1 || echo $T2)
  id=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $pl) select booking_id from book_at_desk('$ct', $(slot $((i / 2))), $(slot $((i / 2))) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
  SB+=("$id"); SP+=("$pl")
done
check "S0 twelve owed bookings set up (both earlier paths failed for each)" "$(printf '%s\n' "${SB[@]}" | grep -cE '^[0-9a-f-]{36}$')" "^12$"
for id in "${SB[@]}"; do backdate $id; done
F1=$(q "select count(*) from notice_failures;")
rm -f /tmp/c0123_s_*
for r in 1 2 3 4; do   # four recovery runs, five calls each, each call its own transaction
  ( for k in 1 2 3 4 5; do q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');" >> /tmp/c0123_s_rec; done ) &
done
for i in "${!SB[@]}"; do   # every booking is cancelled at the same moment: half by the player, half by the club
  ( if [ $((i % 2)) = 0 ]; then r=$(q "$(as ${SP[$i]}) select cancel_booking('${SB[$i]}', false);");
    else r=$(q "$(as $STAFF) select $STAFF_CANCEL('${SB[$i]}', true);"); fi
    echo "${r:-done}" >> /tmp/c0123_s_can ) &
done
wait
IDS=$(printf "'%s'," "${SB[@]}" | sed 's/,$//')
check "S1 every cancellation succeeded (none refused or timed out because of recovery)" "$(grep -c . /tmp/c0123_s_can) $(grep -vc '^done$' /tmp/c0123_s_can)" "^12 0$"
check "S2 every booking ends cancelled" "$(q "select count(*) from bookings where id in ($IDS) and status = 'cancelled';")" "^12$"
check "S3 no confirmation written after its booking became cancelled (the ledger's write time vs the moment of the status change); never two for one booking" \
  "$(q "select count(*) from booking_confirmations c join bookings b on b.id = c.booking_id join zz_test_cancel_clock k on k.booking_id = c.booking_id where b.id in ($IDS) and c.created_at > k.at;") $(q "select count(*) from (select booking_id from notifications where booking_id in ($IDS) and kind = 'booking_confirmed' group by 1 having count(*) > 1) x;")" "^0 0$"
check "S4 each confirmation written has its ledger row, and each ledger row its confirmation (written together)" \
  "$(q "select (select count(*) from booking_confirmations where booking_id in ($IDS)) = (select count(*) from notifications where booking_id in ($IDS) and kind = 'booking_confirmed');")" "^t$"
check "S5 the recovery runs answered cleanly (a booking id or none; no error) and recorded no failure" \
  "$(grep -c . /tmp/c0123_s_rec) $(grep -vcE '^(none|[0-9a-f-]{36})$' /tmp/c0123_s_rec) $(( $(q "select count(*) from notice_failures;") - F1 ))" "^20 0 0$"
check "S6 nothing owed afterwards" "$(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');")" "^none$"

echo "--- skipping, health and catalogue"
B9=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P2) select booking_id from book_at_desk('$C1', $(slot 9), $(slot 9) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
backdate $B9
( printf '%s\n' "begin;" "select 1 from profiles where id = '$P2' for update;" "select pg_sleep(1.2);" "commit;" | $PSQL -d $DB -X -q >/dev/null 2>&1 ) &
sleep 0.3
t0=$(date +%s%N); r=$(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');"); ms=$(( ($(date +%s%N) - t0) / 1000000 ))
wait
check "C7 the player's profile row is busy: recovery gives up within its lock timeout and records nothing" "$r $(within $ms 0 1000) $(nconf $B9) $(ledger $B9)" "^none in_time 0 none$"
q "update confirmation_recovery_backoff set next_at = now() - interval '1 second' where booking_id = '$B9';" >/dev/null   # its short wait is over
check "C7b the next run (after its short back-off) delivers it" "$(q "$(svc) select recover_booking_confirmation(null) = '$B9';") $(nconf $B9)" "^t 1$"
B10=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P2) select booking_id from book_at_desk('$C3', $(slot 1), $(slot 1) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
backdate $B10
$PSQL -q -d $DB -c "alter table bookings disable trigger user; update bookings set start_at = now() - interval '3 hours', end_at = now() - interval '2 hours' where id = '$B10'; alter table bookings enable trigger user;" >/dev/null
check "C5 a booking that has already started is never recovered" "$(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');") $(nconf $B10)" "^none 0$"
check "C5b no confirmation was ever written after its booking was cancelled, or for a booking without a player" \
  "$(q "select count(*) from booking_confirmations c join bookings b on b.id = c.booking_id left join zz_test_cancel_clock k on k.booking_id = c.booking_id where c.created_at > k.at or b.player_id is null;")" "^0$"
check "H1 health: recoveries in 24 h counted; nothing owed or queued now" \
  "$(q "$(svc) select recovered_24h || '/' || queued_pending || '/' || owed_now from booking_confirmation_health();")" "^[1-9][0-9]*/0/0$"
check "H2 health is admin-only for signed-in users" "$(q "$(as $P) select * from booking_confirmation_health();")" "ERR forbidden"
check "C8 recovery and the writer never write bookings, payments, credits, fees or payouts" \
  "$(q "select count(*) from pg_proc where proname in ('recover_booking_confirmation','confirm_booking_notice','booking_confirmation_at_commit') and prosrc ~* '(update|insert into|delete from)\s+(bookings|payments|credit_transactions|fee_charges|club_payouts|payment_attempts)\M';")" "^0$"
check "C8b players and visitors cannot touch the ledger or the baseline" \
  "$(q "$(as $P) select count(*) from booking_confirmations;") $(q "$(as $P) select count(*) from confirmation_baseline;")" "^ERR permission denied.* ERR permission denied"
check "C8c recovery is not callable by players (worker and the count read only)" "$(q "$(as $P) select recover_booking_confirmation(null);")" "ERR permission denied"

echo "--- independent review, 7 Dec (10.1-10.9)"
owed() {  # <player> <court> <hour>: a booking whose confirmation AND queue both failed, created 10 minutes ago
  local id; id=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $1) select booking_id from book_at_desk('$2', $(slot $3), $(slot $3) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
  [ -n "$id" ] || return 1
  backdate $id; echo $id
}
q "$(svc) select recover_booking_confirmation(null);" >/dev/null   # nothing else owed before this section
mode at_desk
# 10.7: the fee line only says "paid" when the payment is paid
FB=$(owed $P4 $T1 5)
for st in paid pending refunded failed; do
  e=$(q "alter table payments disable trigger user; delete from payments where booking_id = '$FB'; insert into payments (booking_id, club_id, profile_id, provider, kind, amount_usd, fee_usd, total_usd, currency, status) values ('$FB', '$CLUB', '$P4', 'whish', 'fee_only', 0, 1.5, 1.5, 'USD', '$st'); alter table payments enable trigger user;"); [ -z "$e" ] || echo "V1 setup: $e"
  echo "$st:$(q "select booking_confirmation_text('$FB');")" >> /tmp/c0123_fee
done
check "V1 fee-only payment: 'Service fee \$1.50 paid' only when paid; pending, refunded, failed never say paid (10.7)" \
  "$(grep -c '^paid:.*Service fee \$1\.50 paid; pay \$[0-9]* at the club\.$' /tmp/c0123_fee) $(grep -v '^paid:' /tmp/c0123_fee | grep -c 'paid')" "^1 0$"
rm -f /tmp/c0123_fee
q "update bookings set price_usd = null where id = '$FB'; alter table payments disable trigger user; delete from payments where booking_id = '$FB'; alter table payments enable trigger user;" >/dev/null
check "V1b no payment and no price: a plain confirmation, never a null text" "$(q "select booking_confirmation_text('$FB') like '%is confirmed.';")" "^t$"
drain() { while [ "$(q "$(svc) select recover_booking_confirmation(null) is not null;")" = t ]; do :; done; }
drain
# 10.3: the oldest owed booking fails every time; the others are still recovered, in the same call
S1=$(owed $P2 $T1 6); S2=$(owed $P2 $T2 6); S3=$(owed $P4 $T2 7)
q "update bookings set created_at = now() - interval '20 minutes' where id = '$S1';" >/dev/null
$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL
create function zz_fail_one() returns trigger language plpgsql as \$\$ begin
  if new.booking_id = '$S1' and new.kind = 'booking_confirmed' then raise exception 'injected: always fails for this one'; end if; return new; end \$\$;
create trigger zz_fail_one before insert on notifications for each row execute function zz_fail_one();
SQL
r1=$(q "$(svc) select recover_booking_confirmation(null);"); r2=$(q "$(svc) select recover_booking_confirmation(null);"); r3=$(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');")
check "V2 the oldest candidate always fails: the next call recovers the others anyway, then nothing is left (10.3, no starvation)" \
  "$(echo "$r1 $r2" | grep -c "$S2") $(echo "$r1 $r2" | grep -c "$S3") $r3 $(nconf $S1)" "^1 1 none 0$"
check "V2b the failing one is backed off (retried later), its failures recorded, and shown in the health check" \
  "$(q "select attempts >= 1 and next_at > now() from confirmation_recovery_backoff where booking_id = '$S1';") $(q "$(svc) select backing_off from booking_confirmation_health();")" "^t 1$"
q "drop trigger zz_fail_one on notifications; drop function zz_fail_one(); update confirmation_recovery_backoff set next_at = now() - interval '1 second';" >/dev/null
check "V2c once the fault is gone and its wait is over, it is recovered and its backoff cleared" \
  "$(q "$(svc) select recover_booking_confirmation(null) = '$S1';") $(q "select count(*) from confirmation_recovery_backoff where booking_id = '$S1';")" "^t 0$"
# 10.1: an owed booking that starts before recovery, and one past the 14-day window: never confirmed, reported once
drain; q "$(svc) select note_missed_confirmations();" >/dev/null   # earlier sections' started bookings noted first
M1b=$(owed $P2 $C3 8); M2b=$(owed $P4 $C3 9)
q "alter table bookings disable trigger user; update bookings set start_at = now() - interval '1 hour', end_at = now() where id = '$M1b'; update bookings set created_at = now() - interval '15 days' where id = '$M2b'; alter table bookings enable trigger user;" >/dev/null
check "V3 owed but started / past the 14-day window: recovery never confirms them; they are recorded once (started, past_window) (10.1)" \
  "$(q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');") $(q "$(svc) select note_missed_confirmations();") $(q "$(svc) select note_missed_confirmations();") $(q "select string_agg(reason, ',' order by reason) from confirmation_missed where booking_id in ('$M1b', '$M2b');") $(nconf $M1b)$(nconf $M2b)" \
  "^none 2 0 past_window,started 00$"
check "V3b the health check shows them (missed in 7 days)" "$(q "$(svc) select missed_7d >= 2 from booking_confirmation_health();")" "^t$"
# 10.6: record_notice_failure itself fails, together with the notice and the queue: the booking still commits
q "create function zz_fail_rec() returns trigger language plpgsql as \$\$ begin raise exception 'injected: failures table down'; end \$\$; create trigger zz_fail_rec before insert on notice_failures for each row execute function zz_fail_rec();" >/dev/null
EB=$(q "set local test.fail_notice = 'on'; set local test.fail_queue = 'on'; $(as $P2) select booking_id from book_at_desk('$T1', $(slot 8), $(slot 8) + interval '1 hour', gen_random_uuid());" | grep -E '^[0-9a-f-]{36}$')
q "drop trigger zz_fail_rec on notice_failures; drop function zz_fail_rec();" >/dev/null
check "V4 notice, queue AND the failure record all fail: the booking commits; recovery delivers later (10.6)" \
  "$(q "select status from bookings where id = '$EB';") $(backdate $EB; q "$(svc) select recover_booking_confirmation(null) = '$EB';") $(nconf $EB)" "^confirmed t 1$"
# 10.4: the recovery row lock lives as long as the ENCLOSING transaction (the player's count read)
LB=$(owed $P3 $T2 9)
( printf '%s\n' "begin;" "$(as $P3) select notices from unread_notice_counts();" "select pg_sleep(1.2);" "commit;" | $PSQL -d $DB -X -q >/dev/null 2>&1 ) &
sleep 0.3
# the status is read afterwards with full rights: after 0126 (INTEGRATED) the desk can no longer read bookings directly
t0=$(date +%s%N); q "$(as $STAFF) select $STAFF_CANCEL('$LB', true);" >/dev/null; ms=$(( ($(date +%s%N) - t0) / 1000000 )); wait
c=$(q "select status from bookings where id = '$LB';")
check "V5 a count read that recovers and then stays open 1.2 s holds the booking for that long: a cancellation waits for it, then commits (10.4: measured ${ms} ms)" \
  "$c $(within $ms 600 2500) $(nconf $LB)" "^cancelled in_time 1$"
t0=$(date +%s%N); for i in 1 2 3 4 5 6 7 8 9 10; do q "$(as $P3) select notices from unread_notice_counts();" >/dev/null; done; ms=$(( ($(date +%s%N) - t0) / 10000000 ))
echo "info V5b a plain count read (recovery included, psql start-up included) takes about ${ms} ms"
# 10.5: no function claims a statement_timeout it cannot enforce
check "V6 no 0123 function sets statement_timeout (it would not bound the function; 10.5)" \
  "$(q "select count(*) from pg_proc where proname in ('recover_booking_confirmation','confirm_booking_notice','booking_confirmation_at_commit','note_missed_confirmations') and array_to_string(proconfig, ',') like '%statement_timeout%';")" "^0$"
# 10.2: capacity, measured. N confirmed bookings whose confirmation never happened (the commit trigger switched off while
# they are written), on distinct days and hours of Tennis 2, all created 10 minutes ago.
cap() {  # <n>: owed bookings created, then recovered one per call inside ONE session; prints calls/ms
  q "alter table bookings disable trigger bookings_confirmation;
     insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd, created_at)
     select '$CLUB', '$T2', case when g % 2 = 0 then '$P' else '$P2' end::uuid,
            $(slot 0) + make_interval(days => 3 + g / 12, hours => g % 12), $(slot 0) + make_interval(days => 3 + g / 12, hours => g % 12 + 1),
            'confirmed', 'staff', '$STAFF', 20, 0, now() - interval '10 minutes'
       from generate_series(0, $1 - 1) g;
     alter table bookings enable trigger bookings_confirmation;" >/dev/null
  $PSQL -d $DB -X -q -At -c "set role service_role" -c "
    do \$\$ declare t timestamptz := clock_timestamp(); k int := 0; begin
      while recover_booking_confirmation(null) is not null loop k := k + 1; end loop;
      raise notice 'CAP %/%', k, round(extract(epoch from clock_timestamp() - t) * 1000);
    end \$\$" 2>&1 | sed -n 's/.*CAP //p'
  q "delete from notifications where booking_id in (select id from bookings where court_id = '$T2' and created_by = '$STAFF' and source = 'staff');
     delete from booking_confirmations where booking_id in (select id from bookings where court_id = '$T2' and created_by = '$STAFF' and source = 'staff');
     alter table bookings disable trigger user; delete from bookings where court_id = '$T2' and created_by = '$STAFF' and source = 'staff'; alter table bookings enable trigger user;" >/dev/null
}
drain
for n in 1 20 21 50 100; do
  r=$(cap $n); k=${r%/*}; ms=${r#*/}
  echo "info V7 capacity: $n owed -> recovered $k, ${ms} ms in the database ($(awk -v m="$ms" -v k="$k" 'BEGIN { printf "%.1f", (k > 0 ? m / k : 0) }') ms per booking); worker runs needed at 50 per run: $(( (n + 49) / 50 ))"
  [ "$k" = "$n" ] && ok_cap="${ok_cap:-}ok" || ok_cap="${ok_cap:-}x$n"
done
check "V7 1, 20, 21, 50 and 100 owed: every one recovered, one per call (10.2)" "${ok_cap}" "^(ok){5}$"

[ $status = 0 ] && echo "0123: all checks passed" || echo "0123: FAILURES"
exit $status
