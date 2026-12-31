#!/usr/bin/env bash
# WS6 (overnight 14 Dec): second-pass security probes from an untrusted client, on a scratch copy of club090 (final
# 0.9.0 schema with 0144). Each probe runs in its own transaction as the PostgREST role (authenticated or anon) with the
# JWT subject set, exactly what a modified app or a hand-written HTTP call can do. Every probe is rolled back.
# A probe PASSES when the attempt is refused or returns nothing. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/untrusted_client_ws6.sh
#   CONTROL=rolesguard   protect_profile_roles disabled          → U1 must FAIL
#   CONTROL=crossclub    club_can looks the member's role up in any club, not this one → U8 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_ws6
. supabase/tests/lib/mutate.sh
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
case "${CONTROL:-}" in
  "") ;;
  rolesguard) mutate_sql $T rolesguard "alter table profiles disable trigger profiles_protect_roles" \
                "select tgenabled = 'D' from pg_trigger where tgname = 'profiles_protect_roles'";;
  crossclub)  def=$($PSQL -X -At -d $T -c "select pg_get_functiondef('club_can(uuid,integer)'::regprocedure)")
              # a realistic defect: the member's role looked up in ANY club, not in this one
              mutate_text $T crossclub "$def" "$(printf '%s' "$def" | sed 's/from club_staff where club_id = p_club and profile_id = auth.uid() for share;/from club_staff where profile_id = auth.uid() order by rank_of(role) desc limit 1;/')";;
  *) echo "unknown CONTROL"; exit 2;;
esac
mutation_required
PLY=c9000000-0000-4000-8000-00000000a006; REC=c9000000-0000-4000-8000-00000000a003; MAN=c9000000-0000-4000-8000-00000000a002
TRI_REC=c9000000-0000-4000-8000-00000000a004; CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002
NEW=c9000000-0000-4000-8000-0000000c0003
n=0; f=0; REFUSALS=""
REFUSAL='forbidden|not_found|permission denied|row-level security|not_staff|not_authenticated|not_a_member|not_member|rank|not_allowed|no_access|club_not|denied|must be|admin only|not your|not_your|only (the|an?) '

# probe NAME ROLE SUB SQL EXPECT   EXPECT: 'refused' (an error) | 'empty' (no error, empty/0/f/null answer) | 'refused-or-empty'
probe() {
  local name=$1 role=$2 sub=$3 sql=$4 exp=$5 out rc
  out=$($PSQL -X -At -v ON_ERROR_STOP=1 -d $T 2>&1 <<SQL
begin;
set local role $role;
select set_config('request.jwt.claim.sub', '$sub', true);
select set_config('request.jwt.claims', json_build_object('sub', '$sub', 'role', '$role')::text, true);
$sql;
rollback;
SQL
); rc=$?
  out=$(printf '%s' "$out" | grep -v '^$' | grep -vx "$sub" | grep -v '^{"sub"' | grep -vE '^(BEGIN|SET|ROLLBACK|UPDATE [0-9]+|INSERT [0-9]+ [0-9]+|DELETE [0-9]+)$' | tail -3)
  # a refusal must be an authorization refusal, not a typo in the probe (a wrong column would also "fail")
  local refusal=0; [ $rc -ne 0 ] && printf '%s' "$out" | grep -qiE "$REFUSAL" && refusal=1
  local ok=0
  case $exp in
    refused) [ $refusal = 1 ] && ok=1;;
    refused-or-empty) { [ $refusal = 1 ] || { [ $rc -eq 0 ] && { [ -z "$out" ] || [ "$out" = 0 ] || [ "$out" = f ]; }; }; } && ok=1;;
  esac
  [ $refusal = 1 ] && REFUSALS="$REFUSALS
  $name: $(printf '%s' "$out" | grep -m1 -oiE "$REFUSAL")"
  n=$((n+1)); [ $ok = 1 ] && echo "ok   $name" || { f=$((f+1)); echo "FAIL $name — rc=$rc ${out:0:160}"; }
}
B_CED=$($PSQL -X -At -d $T -c "select id from bookings where club_id = '$CED' and player_id is distinct from '$PLY' and status = 'confirmed' limit 1")
B_TRI=$($PSQL -X -At -d $T -c "select id from bookings where club_id = '$TRI' and status = 'confirmed' limit 1")
M_OTHER=$($PSQL -X -At -d $T -c "insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, level_min, level_max) values ('$CED', 'padel', '$MAN', now() + interval '3 days', now() + interval '3 days 90 minutes', 3, 1, 7) returning id" | head -1)
[ -n "$M_OTHER" ] || { echo "setup: could not create the other game"; exit 2; }
COACH_P=c9000000-0000-4000-8000-0000000f9001
$PSQL -X -q -d $T -c "insert into auth.users (id, email) values ('$COACH_P', 'ws6coach@example.test') on conflict do nothing" >/dev/null
COACH=$($PSQL -X -At -d $T -c "insert into coaches (profile_id, sports, price_usd) values ('$COACH_P', '{padel}', 30) returning id" | head -1)
$PSQL -X -q -d $T -c "update coaches set blocked_at = now(), block_reason = 'ws6 probe' where id = '$COACH'" >/dev/null 2>&1

# a player
probe "U1 a player cannot make themself admin or staff (profiles.roles)" authenticated $PLY "update profiles set roles = array_append(array_append(roles, 'admin'::app_role), 'staff'::app_role) where id = '$PLY' returning ('admin' = any(roles) or 'staff' = any(roles))" refused-or-empty
probe "U1b ... and the row is unchanged afterwards" authenticated $PLY "update profiles set roles = array_append(roles, 'admin'::app_role) where id = '$PLY'; select 'admin' = any(roles) from profiles where id = '$PLY'" refused-or-empty
probe "U2 a player cannot change another player's profile" authenticated $PLY "with u as (update profiles set name = 'pwned' where id = '$REC' returning 1) select count(*) from u" refused-or-empty
probe "U3 a player cannot read the club ledger directly" authenticated $PLY "select count(*) from club_ledger" refused
probe "U3b ... nor cash sessions, the staff access log, booking notes, customers' guest records" authenticated $PLY "select (select count(*) from cash_sessions) + (select count(*) from club_access_log) + (select count(*) from booking_notes)" refused-or-empty
probe "U4 a player cannot book as the desk (staff_book_req)" authenticated $PLY "select * from staff_book_req('$CED', (select id from courts where club_id = '$CED' limit 1), now() + interval '30 days', now() + interval '30 days 1 hour', 'x', null, gen_random_uuid())" refused
probe "U4b a player cannot search the club's bookings" authenticated $PLY "select * from club_find_bookings('$CED', 'a', 10, 0, null, null)" refused-or-empty
probe "U4c a player cannot list the club's customers" authenticated $PLY "select * from club_customers('$CED', null, 10, 0)" refused-or-empty
probe "U4d a player cannot read the club's money day" authenticated $PLY "select * from club_money_day('$CED', current_date)" refused-or-empty
probe "U4e a player cannot read the club overview" authenticated $PLY "select club_overview('$CED', current_date)" refused-or-empty
probe "U4f a player cannot read the desk calendar with names and phones" authenticated $PLY "select * from desk_bookings('$CED', now() - interval '30 days', now() + interval '30 days', null)" refused-or-empty
probe "U4g a player cannot cancel someone else's booking through the club door" authenticated $PLY "select club_cancel_booking('$B_CED', false)" refused
probe "U4h a player cannot record a payment" authenticated $PLY "select * from record_reception_payment('$B_CED', 100, 'cash', gen_random_uuid(), 0, 0)" refused
probe "U4i a player cannot change a staff role" authenticated $PLY "select club_set_role('$CED', '$REC', 'manager')" refused
probe "U4j a player cannot mark a stranger's booking arrived" authenticated $PLY "select mark_arrived('$B_CED')" refused
probe "U5 a player cannot see other players' bookings (rows with player ids)" authenticated $PLY "select count(*) from bookings where player_id is distinct from '$PLY'" refused-or-empty
probe "U5b a player cannot cancel another player's booking (player door)" authenticated $PLY "select cancel_booking('$B_CED', false)" refused
probe "U6 a player cannot read a game chat they are not in" authenticated $PLY "select count(*) from match_messages where match_id = '$M_OTHER'" refused-or-empty
probe "U6b a player cannot post into a game chat they are not in" authenticated $PLY "insert into match_messages (match_id, profile_id, body) values ('$M_OTHER', '$PLY', 'hi')" refused
probe "U6c a player cannot post as someone else" authenticated $PLY "insert into match_messages (match_id, profile_id, body) values ('$M_OTHER', '$REC', 'hi')" refused
probe "U7 a player cannot change or close courts directly" authenticated $PLY "with u as (update courts set name = 'x', active = false where club_id = '$CED' returning 1) select count(*) from u" refused-or-empty
probe "U7b ... nor insert a price rule" authenticated $PLY "insert into price_rules (club_id, price_usd) values ('$CED', 1)" refused
probe "U7c ... nor delete bookings" authenticated $PLY "with d as (delete from bookings where club_id = '$CED' returning 1) select count(*) from d" refused-or-empty
probe "U7d ... nor publish a club" authenticated $PLY "with u as (update clubs set active = true where id = '$NEW' returning 1) select count(*) from u" refused-or-empty
probe "U9 a blocked coach cannot unblock themself" authenticated $COACH_P "with u as (update coaches set blocked_at = null, block_reason = null where id = '$COACH' returning 1) select count(*) from u; select blocked_at is null from coaches where id = '$COACH'" refused-or-empty
probe "U10 the unpublished club's courts are not discoverable (club_discovery)" anon 00000000-0000-0000-0000-000000000000 "select count(*) from club_discovery(null, null, null, null) d where d::text like '%$NEW%'" refused-or-empty
probe "U10b ... nor readable by id (club_id_readable_by_me)" anon 00000000-0000-0000-0000-000000000000 "select club_id_readable_by_me('$NEW')" refused-or-empty
probe "U10c ... its occupancy is not public" anon 00000000-0000-0000-0000-000000000000 "select count(*) from public_occupancy where club_id = '$NEW'" refused-or-empty
probe "U11 anonymous cannot read profiles (phones)" anon 00000000-0000-0000-0000-000000000000 "select count(*) from profiles where phone is not null" refused-or-empty
probe "U11b anonymous cannot read bookings" anon 00000000-0000-0000-0000-000000000000 "select count(*) from bookings" refused-or-empty
probe "U11c anonymous cannot call a staff function" anon 00000000-0000-0000-0000-000000000000 "select * from club_customers('$CED', null, 10, 0)" refused
# staff of another club
probe "U8 Tripoli's receptionist cannot search Cedars' bookings" authenticated $TRI_REC "select * from club_find_bookings('$CED', 'a', 10, 0, null, null)" refused-or-empty
probe "U8b ... nor list Cedars' customers" authenticated $TRI_REC "select * from club_customers('$CED', null, 10, 0)" refused-or-empty
probe "U8c ... nor read Cedars' desk calendar" authenticated $TRI_REC "select * from desk_bookings('$CED', now() - interval '30 days', now() + interval '30 days', null)" refused-or-empty
probe "U8d ... nor Cedars' money day or period report" authenticated $TRI_REC "select (select count(*) from club_money_day('$CED', current_date)) + (select count(*) from club_period_report('$CED', current_date - 30, current_date))" refused-or-empty
probe "U8e ... nor book a walk-in at Cedars" authenticated $TRI_REC "select * from staff_book_req('$CED', (select id from courts where club_id = '$CED' limit 1), now() + interval '31 days', now() + interval '31 days 1 hour', 'x', null, gen_random_uuid())" refused
probe "U8f ... nor cancel a Cedars booking" authenticated $TRI_REC "select club_cancel_booking('$B_CED', false)" refused
probe "U8g ... nor record a payment on a Cedars booking" authenticated $TRI_REC "select * from record_reception_payment('$B_CED', 100, 'cash', gen_random_uuid(), 0, 0)" refused
probe "U8h ... nor read Cedars' staff access log" authenticated $TRI_REC "select * from club_access_log_list('$CED', 10, null)" refused-or-empty
probe "U8i ... nor change a Cedars role" authenticated $TRI_REC "select club_set_role('$CED', '$REC', 'manager')" refused
# rank inside one club
probe "U12 Cedars' receptionist cannot promote themself to manager" authenticated $REC "select club_set_role('$CED', '$REC', 'manager')" refused
probe "U12b ... nor change or close courts directly" authenticated $REC "with u as (update courts set name = 'x', active = false where club_id = '$CED' returning 1) select count(*) from u" refused-or-empty
probe "U12c ... nor read the period report (owner/manager)" authenticated $REC "select * from club_period_report('$CED', current_date - 30, current_date)" refused-or-empty
echo "refusal messages seen (each probe's first match):$REFUSALS" | head -60
echo "$((n - f)) of $n probes refused as expected"; [ $f = 0 ]
