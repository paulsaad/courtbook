#!/usr/bin/env bash
# WS3 (9 Dec): the provisional 24-hour cross-payment rule (0132 rule P, decision D1) at and around its boundary, and
# what its expiry must never do. LOCAL ONLY, on a scratch copy of courtbook_test (dropped after).
#   PSQL="sudo -u postgres psql" bash supabase/tests/payments/d1_window.sh
# Every time comparison is the database's own: created_at is stamped by now() in start_payment_attempt and compared with
# now() in payment_state_for, so no other component's clock takes part (W1-W3 below set created_at inside the same
# transaction as the check, which makes "exactly 24 hours" exact).
# CONTROL=nowindow: payment_state_for without the 24-hour bound (an unresolved attempt blocks for ever): B3 must FAIL.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_d1
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
q() { $PSQL -X -q -At -d $DB -v ON_ERROR_STOP=1 -c "$1" 2>&1 | grep -v '^CONTEXT:\|^PL/pgSQL\|^SQL statement' | sed 's/^.*ERROR:  //'; }
n=0; status=0
expect() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1"; echo "     wanted [$3]"; echo "     got    [$2]"; status=1; fi; }

# ---------------------------------------------------------------- fixtures (scratch helpers in schema zz)
$PSQL -X -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<'SQL' || exit 2
update app_settings set value = 'refused' where key = 'legacy_booking';
update clubs set payment_mode = 'fee_online', service_fee_usd = 1, max_upcoming_bookings = 20 where slug = 'batroun';
create schema zz;
create table zz.ids (k text primary key, v uuid);
insert into auth.users (id, phone) select ('d1000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, '+96172' || lpad(g::text, 6, '0')
  from generate_series(1, 12) g on conflict do nothing;
update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id::text like 'd1000000-%';
-- act as a player for one statement
create function zz.as_player(p uuid, sql text) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claim.sub', p::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  execute sql into r;
  execute 'reset role';
  return r;
exception when others then
  execute 'reset role';
  return jsonb_build_object('error', sqlerrm);
end $$;
create function zz.court(n text) returns uuid language sql as $$
  insert into courts (club_id, name, sport, sort) select id, 'zz-d1-' || n, 'padel', 900 from clubs where slug = 'batroun' returning id $$;
create function zz.at(days int, hh text) returns timestamptz language sql as $$
  select ((current_date + days)::timestamp + hh::time) at time zone 'Asia/Beirut' $$;
-- a pending fee hold for player p on a new court; returns the payment id
create function zz.hold(p uuid, n text, days int default 3) returns uuid language plpgsql as $$
declare c uuid := zz.court(n); r jsonb;
begin
  r := zz.as_player(p, format('select reserve_quoted(%L, %L, %L, gen_random_uuid(), booking_quote(%L, %L, %L))',
       c, zz.at(days, '10:00'), zz.at(days, '11:00'), c, zz.at(days, '10:00'), zz.at(days, '11:00')));
  if r ? 'error' or r->>'result' <> 'held' then raise exception 'hold failed: %', r; end if;
  return (select id from payments where booking_id = (r->>'booking_id')::uuid);
end $$;
create function zz.attempt(p uuid, pay uuid) returns jsonb language sql as $$
  select zz.as_player(p, format('select to_jsonb(x) from start_payment_attempt(%L, gen_random_uuid()) x', pay)) $$;
create function zz.state(p uuid) returns text language sql as $$
  select (zz.as_player(p, 'select my_payment_state(null)'))->>'state' $$;
SQL
if [ "${CONTROL:-}" = nowindow ]; then
  def=$($PSQL -At -d $DB -c "select pg_get_functiondef('payment_state_for(uuid,uuid)'::regprocedure)")
  echo "$def" | sed "s/ or a.created_at > now() - payment_uncertainty_window()/ or true/" | $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null || exit 2
  echo "CONTROL: payment_state_for without the 24-hour bound"
fi
P() { echo "d1000000-0000-4000-8000-$(printf %012d "$1")"; }
# player 1: payment A with an attempt left unresolved by CourtBook's own timeout
A=$(q "select zz.hold('$(P 1)', 'a1')")
AT=$(q "select (zz.attempt('$(P 1)', '$A'))->>'attempt_id'")
q "select record_attempt_result('$AT', 'unknown_timeout')" >/dev/null
q "update bookings set status = 'expired' where id = (select booking_id from payments where id = '$A')" >/dev/null   # its hold ended
q "update payments set status = 'expired' where id = '$A'" >/dev/null
age() { q "update payment_attempts set created_at = now() - interval '$2' where id = '$1'" >/dev/null; }
# a second payment for player 1. A player has one live hold at a time and rule P refuses a new online-fee hold while A
# is unresolved, so B can only exist if it was made before; that order is staged by aging A past the window while B is
# made, then bringing it back inside (defence in depth: the attempt check must hold on its own)
age "$AT" "25 hours"
B=$(q "select zz.hold('$(P 1)', 'b1', 4)")

# ---------------------------------------------------------------- W: the boundary (one transaction: exact)
edge() { q "begin; update payment_attempts set created_at = now() - interval '$1' where id = '$AT'; select payment_state_for('$(P 1)', '$B')->>'state'; rollback;" | tail -1; }
expect "W1 one second before 24 hours: another payment is refused (state unresolved)" "$(edge '23 hours 59 minutes 59 seconds')" "unresolved"
expect "W2 exactly 24 hours: the restriction has ended (younger than the window blocks; the window is half-open)" "$(edge '24 hours')" "clear"
expect "W3 one second after 24 hours: clear" "$(edge '24 hours 1 second')" "clear"
age "$AT" "23 hours"
expect "B1 within 24 hours: a new attempt on another payment is refused" "$(q "select (zz.attempt('$(P 1)', '$B'))->>'error'")" "other_payment_unresolved"
C=$(q "select zz.court('c1')")
expect "B2 within 24 hours: a new online-fee hold is refused" \
  "$(q "select (zz.as_player('$(P 1)', format('select reserve_quoted(%L, %L, %L, gen_random_uuid(), booking_quote(%L, %L, %L))', '$C', zz.at(5,'10:00'), zz.at(5,'11:00'), '$C', zz.at(5,'10:00'), zz.at(5,'11:00'))))->>'error'")" \
  "other_payment_unresolved"
D=$(q "update clubs set payment_mode = 'at_desk' where slug = 'other' returning id")
DC=$(q "insert into courts (club_id, name, sport, sort) values ('$D', 'zz-d1-desk', 'padel', 900) returning id")
q "insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ('$D', '$DC', 127, '06:00', '23:59', 20, 'd1')" >/dev/null
expect "B3 within 24 hours: an at-club booking (nothing paid online) is still allowed" \
  "$(q "select (zz.as_player('$(P 1)', format('select reserve_quoted(%L, %L, %L, gen_random_uuid(), booking_quote(%L, %L, %L))', '$DC', zz.at(5,'10:00'), zz.at(5,'11:00'), '$DC', zz.at(5,'10:00'), zz.at(5,'11:00'))))->>'result'")" \
  "booked"
expect "B4 within 24 hours: ordinary reads still work (my bookings, my payment state)" \
  "$(q "select (zz.as_player('$(P 1)', 'select to_jsonb(count(*)) from bookings where player_id = auth.uid()'))::int > 0")/$(q "select zz.state('$(P 1)')")" "t/unresolved"

# ---------------------------------------------------------------- after the window: what expiry must never do
age "$AT" "25 hours"
BA=$(q "select (zz.attempt('$(P 1)', '$B'))->>'attempt_id'")
expect "E1 after 24 hours: another payment may start" "$(echo "$BA" | grep -cE '^[0-9a-f-]{36}$')" "1"
expect "E2 ...the old attempt is NOT resolved (provider_final_at still empty, still expired/unknown_timeout)" \
  "$(q "select coalesce(provider_final_at::text, 'null') || '/' || status || '/' || end_reason from payment_attempts where id = '$AT'")" "null/expired/unknown_timeout"
expect "E3 ...it stays in the reconciliation sweep (attempts_to_check, whatever its age)" \
  "$(q "select count(*) from attempts_to_check(interval '0', interval '1 hour', 1000) where attempt_id = '$AT'")" "1"
expect "E4 ...no second attempt on the SAME payment while it is unresolved (rule S, no time limit)" \
  "$(q "select exists (select 1 from payment_attempts where payment_id = '$A' and id <> '$AT')")" "f"
q "select record_attempt_result('$BA', 'expired')" >/dev/null   # B's attempt resolved by its provider: not part of what follows
expect "E5 ...its own page still reads 'unresolved' (never 'failed', never 'clear')" \
  "$(q "select (zz.as_player('$(P 1)', format('select my_payment_state(%L)', '$A')))->>'state'")" "unresolved"
expect "E6 ...reconciliation health still sees it (overdue, and the oldest unresolved is at least this old)" \
  "$(q "select overdue_attempts >= 1 and oldest_unresolved <= (select created_at from payment_attempts where id = '$AT') from payment_reconciliation_health('simulated', interval '1 hour')")" "t"

# a late success on the old attempt after the window: recorded once, owed back; the player is never told it failed
q "select record_attempt_result('$AT', 'succeeded', 'd1-late-1', 1, 'USD')" >/dev/null
expect "E7 a success after the window: one charge, owed back, the payment says refund_due (not failed)" \
  "$(q "select count(*) || '/' || min(disposition) || '/' || (select status from payments where id = '$A') from fee_charges where attempt_id = '$AT'")" "1/refund_due/refund_due"
expect "E8 ...and no existing refund obligation is erased by later windows or answers" \
  "$(q "select record_attempt_result('$AT', 'expired')")/$(q "select disposition from fee_charges where attempt_id = '$AT'")" "ignored/refund_due"

# ---------------------------------------------------------------- several attempts, ordering, resolution in the window
q "select record_attempt_result(id, 'expired') from payment_attempts where provider_final_at is null" >/dev/null
O1=$(q "select zz.hold('$(P 2)', 'o1')"); OA1=$(q "select (zz.attempt('$(P 2)', '$O1'))->>'attempt_id'")
q "select record_attempt_result('$OA1', 'unknown_timeout')" >/dev/null; age "$OA1" "30 hours"
O2=$(q "select zz.hold('$(P 2)', 'o2', 4)"); OA2=$(q "select (zz.attempt('$(P 2)', '$O2'))->>'attempt_id'")
q "select record_attempt_result('$OA2', 'unknown_timeout')" >/dev/null; age "$OA2" "2 hours"
expect "M1 an old unresolved attempt (30 h) and a newer one (2 h): the newer one blocks a new online-fee hold" \
  "$(q "select zz.hold('$(P 2)', 'o3', 5)" | grep -c other_payment_unresolved)" "1"
expect "M2 ...the state names the newer attempt, and both stay in the sweep" \
  "$(q "select (payment_state_for('$(P 2)')->>'attempt_id') = '$OA2'")/$(q "select count(*) from attempts_to_check(interval '0', interval '1 hour', 1000) where attempt_id in ('$OA1', '$OA2')")" "t/2"
q "select record_attempt_result('$OA2', 'expired')" >/dev/null
O3=$(q "select zz.hold('$(P 2)', 'o3b', 5)")
expect "M3 the provider resolves the newer one inside the window: the restriction ends at once (the old one is past 24 h)" "$(q "select (zz.attempt('$(P 2)', '$O3'))->>'attempt_id' is not null")" "t"
expect "M4 ...the 30-hour one is still unresolved and still swept" "$(q "select count(*) from attempts_to_check(interval '0', interval '1 hour', 1000) where attempt_id = '$OA1'")" "1"

# ---------------------------------------------------------------- D2: the player releases the hold, the page stays open
q "select record_attempt_result(id, 'expired') from payment_attempts where provider_final_at is null" >/dev/null
R1=$(q "select zz.hold('$(P 3)', 'r1')"); RA=$(q "select (zz.attempt('$(P 3)', '$R1'))->>'attempt_id'")
q "select open_payment_attempt('$RA', 'https://pay.example/r', 's')" >/dev/null
expect "D1 the player releases the hold while the payment page is open" "$(q "select zz.as_player('$(P 3)', format('select to_jsonb(release_hold(%L))', (select booking_id from payments where id = '$R1')))")" '"released"'
R2=$(q "select zz.hold('$(P 3)', 'r2', 4)" 2>&1)
expect "D2 ...the open page still blocks another online payment (decision D2; the page may still take money)" "$(echo "$R2" | grep -c other_payment_unresolved)" "1"
q "select record_attempt_result('$RA', 'succeeded', 'd1-d2-1', 1, 'USD')" >/dev/null
expect "D3 ...if it is paid, the money is recorded and owed back (the hold is gone)" "$(q "select disposition from fee_charges where attempt_id = '$RA'")" "refund_due"

# ---------------------------------------------------------------- account deletion and a new account
q "select record_attempt_result(id, 'expired') from payment_attempts where provider_final_at is null" >/dev/null
X1=$(q "select zz.hold('$(P 4)', 'x1')"); XA=$(q "select (zz.attempt('$(P 4)', '$X1'))->>'attempt_id'")
q "select record_attempt_result('$XA', 'unknown_timeout')" >/dev/null
q "select close_account_internal('$(P 4)', 'web')" >/dev/null
q "select delete_account_data('$(P 4)', false)" >/dev/null
expect "X1 deleting an account keeps its unresolved attempt, unresolved and swept (the obligation is not deleted)" \
  "$(q "select coalesce(provider_final_at::text, 'null') from payment_attempts where id = '$XA'")/$(q "select count(*) from attempts_to_check(interval '0', interval '1 hour', 1000) where attempt_id = '$XA'")" "null/1"
q "select record_attempt_result('$XA', 'succeeded', 'd1-x-1', 1, 'USD')" >/dev/null
expect "X2 ...a later success on it is recorded and owed back (never confirms a deleted account's booking)" "$(q "select disposition from fee_charges where attempt_id = '$XA'")" "refund_due"
expect "X3 a new account (a new profile) is not blocked by the deleted one's attempt: rule P is per account (residual, documented)" \
  "$(q "select payment_state_for('$(P 5)')->>'state'")" "clear"

# ---------------------------------------------------------------- a reconciliation backlog of several days
q "select record_attempt_result(id, 'expired') from payment_attempts where provider_final_at is null" >/dev/null
for d in 2 3 5; do
  H=$(q "select zz.hold('$(P $((5 + d)))', 'k$d')"); K=$(q "select (zz.attempt('$(P $((5 + d)))', '$H'))->>'attempt_id'")
  q "select record_attempt_result('$K', 'unknown_timeout')" >/dev/null; age "$K" "$d days"
done
expect "K1 attempts unresolved for 2, 3 and 5 days are all still returned to the sweep (no age limit, rule Q)" \
  "$(q "select count(*) from attempts_to_check(interval '0', interval '1 hour', 1000) a join payment_attempts x on x.id = a.attempt_id where x.created_at < now() - interval '1 day'")" "3"
expect "K2 ...the oldest-checked first, so none starves (last_checked_at rotates)" \
  "$(q "select record_attempt_result(attempt_id, 'pending') from attempts_to_check(interval '0', interval '1 hour', 1) ; select count(distinct attempt_id) from (select attempt_id from attempts_to_check(interval '0', interval '1 hour', 3)) s" | tail -1)" "3"

echo "$n checks, status $status"
exit $status
