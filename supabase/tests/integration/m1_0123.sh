#!/usr/bin/env bash
# Review item 10.10 (7 Dec): 0123 (booking confirmations) together with M1 (0125 expand, 0126 restrict). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/integration/m1_0123.sh
# I1  the same cancellation scenarios give IDENTICAL money, status and notice outcomes before M1 (staff use
#     cancel_booking's staff path) and after (staff use club_cancel_booking): desk club/player, online court and fee
#     club-caused / before cutoff / after cutoff, online fee only club-caused / player, walk-in, a player's own.
# I2  after 0126 the desk cannot use cancel_booking for a player's booking; the player still can for their own.
# I3  staff cancellations notify the player (booking_cancelled), on the final database.
# I4  a player's own cancellation sends them no cancellation notice.
# I5  recovery reopens nothing: players see only their own bookings and notices; recovery is not callable by players.
# The concurrent cancellation/recovery stress and every recovery path on the final database: confirmations/c0123.sh
# with INTEGRATED=1 (run by this script as I6).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; status=0
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "$2" | sed 's/^/     /'; status=1; }
build() {  # <db> <last migration number to include>
  $PSQL -q -d postgres -c "drop database if exists $1" -c "create database $1" >/dev/null || exit 2
  $PSQL -q -d $1 -v ON_ERROR_STOP=1 -c "set client_min_messages to warning" -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
  for f in $(ls supabase/migrations/*.sql | sort); do
    [ "$(basename $f | cut -c1-4)" \> "$2" ] && continue
    $PSQL -q -d $1 -v ON_ERROR_STOP=1 -1 -c "set client_min_messages to warning" -f "$f" >/dev/null 2>&1 || { echo "BUILD FAILED: $1 $f"; exit 2; }
  done
  $PSQL -q -d $1 -v ON_ERROR_STOP=1 -c "set client_min_messages to warning" -f supabase/seed.sql >/dev/null || exit 2
}
OLD=courtbook_i_old; NEW=courtbook_i_new
trap '$PSQL -q -d postgres -c "drop database if exists $OLD" -c "drop database if exists $NEW" >/dev/null 2>&1' EXIT
build $OLD 0124
build $NEW 9999
if [ "${CONTROL:-}" = money ]; then   # planted fault: club_cancel_booking treats a club-caused cancellation as the player's
  awk '/^create or replace function club_cancel_booking\(/{p=1} p{print} p&&/^end \$\$;/{exit}' supabase/migrations/0125_m1_expand.sql \
    | sed "s/case when p_club_caused then 'club' else 'player' end/'player'/" | $PSQL -q -d $NEW >/dev/null
  echo "CONTROL money: club_cancel_booking settles every cancellation as the player's"
fi
LAST=$(ls supabase/migrations/*.sql | sort | tail -1 | xargs basename | cut -c1-4)
echo "OLD: through 0124 (before M1), staff cancel with cancel_booking; NEW: through $LAST, staff cancel with club_cancel_booking"
o=$($PSQL -d $OLD -X -q -v cancel_fn=cancel_booking -f supabase/tests/integration/m1_0123_scenarios.sql 2>&1 | grep ' | ')
n=$($PSQL -d $NEW -X -q -v cancel_fn=club_cancel_booking -f supabase/tests/integration/m1_0123_scenarios.sql 2>&1 | grep ' | ')
if [ "$(echo "$o" | grep -c ' | ')" != 9 ] || [ "$(echo "$n" | grep -c ' | ')" != 9 ]; then
  bad "setup: nine scenarios on each database" "$(printf 'OLD:\n%s\nNEW:\n%s' "$o" "$n")"; echo "integration m1+0123: FAILURES"; exit 1
fi
if [ "$o" = "$n" ]; then ok "I1 identical outcomes before and after M1 for all nine scenarios (status, payment, fee charge, credits, notices)"
else bad "I1 outcomes differ" "$(diff <(echo "$o") <(echo "$n"))"; fi
echo "$n" | sed 's/^/     /' | cut -c1-260
# sanity: the scenarios really did what they claim (not an identical failure on both sides)
row() { echo "$n" | grep "^$1 "; }
row desk_club | grep -q "cancel=ok | booking=cancelled" && row sim_club_h | grep -q "payment=court_and_fee/refund_due/club-caused" \
  && row sim_far_h | grep -q "payment=court_and_fee/refund_due/cancelled before cutoff" && row sim_near_h | grep -q "payment=court_and_fee/paid/" \
  && row fee_club_h | grep -q "payment=fee_only/refund_due/club-caused.*fee=refund_due:club_cancelled:true" \
  && row fee_player_h | grep -q "payment=fee_only/paid/.*fee=kept::none" && row walkin | grep -q "cancel=ok | booking=cancelled/staff" \
  && ok "I1b the scenarios are real: refunds owed when club-caused or before the cutoff, kept after it and on the player's choice" \
  || bad "I1b a scenario did not reach its intended state" "$n"
for k in desk_club desk_player sim_club_h sim_far_h fee_club_h fee_player_h; do
  row $k | grep -q "booking_cancelled>true:" || bad "I3 staff cancellation of $k notified the player" "$(row $k)"
done; [ $status = 0 ] && ok "I3 every staff cancellation of a player's booking notifies that player (booking_cancelled), after M1"
if row own | grep -q "cancel=ok | booking=cancelled" && ! row own | grep -q "booking_cancelled"; then ok "I4 a player's own cancellation (done) sends them no cancellation notice"
else bad "I4 own cancellation" "$(row own)"; fi
q() { $PSQL -d $NEW -X -At -v ON_ERROR_STOP=0 -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /'; }
as() { echo "set local role authenticated; select set_config('request.jwt.claim.sub', '$1', true);"; }
U() { printf 'e1000000-0000-4000-8000-%012d' "$1"; }
B2=$(q "select id from bookings where player_id = '$(U 2)' limit 1")
r=$(printf '%s\n' "begin;" "$(as $(U 11))" "select cancel_booking('$B2', false);" "rollback;" | $PSQL -d $NEW -X -q -At 2>&1 | grep -o 'ERROR:.*' | head -1)
echo "$r" | grep -qE "forbidden|not_found" && ok "I2 after 0126 the desk cannot cancel a player's booking with cancel_booking ($r)" || bad "I2 desk cancel_booking not refused" "$r"
vis=$(printf '%s\n' "begin;" "$(as $(U 1))" "select (select count(*) from bookings where player_id is distinct from '$(U 1)') || ' ' || (select count(*) from notifications where profile_id <> '$(U 1)') || ' ' || (select count(*) from my_booking('$B2'));" "commit;" | $PSQL -d $NEW -X -q -At 2>&1 | tail -1)
[ "$vis" = "0 0 0" ] && ok "I5 a player sees none of another's bookings or notices, directly or through my_booking (after recovery ran in the scenarios)" || bad "I5 visibility" "$vis"
ex=$(q "select has_function_privilege('authenticated', 'recover_booking_confirmation(uuid)', 'execute')::int || ' ' || has_function_privilege('anon', 'recover_booking_confirmation(uuid)', 'execute')::int")
[ "$ex" = "0 0" ] && ok "I5b players and visitors cannot call recover_booking_confirmation" || bad "I5b recovery callable" "$ex"
echo "--- I6 confirmations/c0123.sh on the final database (INTEGRATED=1)"
out=$(CONTROL= INTEGRATED=1 bash supabase/tests/confirmations/c0123.sh 2>&1); rc=$?   # this script's CONTROL is not c0123's
echo "$out" | grep -E "^(FAIL|INTEGRATED)|^     got|S1|S2|S3|V5 " | sed "s/^/     /" | cut -c1-200
[ $rc = 0 ] && ok "I6 every 0123 check, including the concurrent cancellation/recovery stress, passes through 0126 ($(echo "$out" | grep -c '^ok') checks)" || bad "I6 c0123 INTEGRATED failed"
[ $status = 0 ] && echo "integration m1+0123: all checks passed" || echo "integration m1+0123: FAILURES"
exit $status
