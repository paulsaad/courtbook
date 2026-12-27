#!/usr/bin/env bash
# M7 (Paul, 27 Dec): account-deletion interactions NOT already covered by m86 (bookings, games, payments, pipeline),
# deletion_races, staff_deletion and S16's closing_cleanup (lessons). Scratch copy of club090 + 0154..0174 (S17 state).
#   G1 a 24-hour request, "Keep my account", then a new request: the second is a new request and its lesson clean-up runs
#      again; the first request stays on record as cancelled. FINDING kept visible: lesson places and a coach's lessons
#      cancelled at the first request are NOT restored by "Keep my account" (behaviour of 0160/0170; wording, §report)
#   G2 a locked (24-hour) player with an upcoming booking INSIDE the club's cutoff: processing cancels it as
#      'account_deleted', never as a late cancellation owed to the club (cancel_owes false); the booking row is kept
#      without the name; an earlier booking's payment record is kept
#   G3 a club receptionist who is also a player with an upcoming booking and a game they organise: immediate close ends
#      the role at once; processing cancels the booking and the game (players told); records kept without the name
#   G4 concurrent: the player cancels their booking while asking for deletion (24-hour route, same locks), both orders: the second waits; cancel
#      first -> both succeed; request first, still open -> no shared lock, the cancel is serialised first and succeeds;
#      a cancel after the request committed is refused (G2)
#   PSQL="sudo -u postgres psql" PG_MODULE=<dir with pg> bash supabase/tests/lifecycle/deletion_lifecycle.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=lifecycle; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql supabase/migrations/017[0-4]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/lc.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/lc.err; exit 2; }
done
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
claims() { echo "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text, false)"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "$(claims "$1")" -c "$2" 2>&1 \
       | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(QUERY|DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]' | tail -1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@lc.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web', rules_accepted_at = now() where id = '$id'" >/dev/null; echo "$id"; }
HOURS='[{"weekday":0,"start":"07:00","end":"22:00"},{"weekday":1,"start":"07:00","end":"22:00"},{"weekday":2,"start":"07:00","end":"22:00"},{"weekday":3,"start":"07:00","end":"22:00"},{"weekday":4,"start":"07:00","end":"22:00"},{"weekday":5,"start":"07:00","end":"22:00"},{"weekday":6,"start":"07:00","end":"22:00"}]'
at() { echo "((current_date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
K1=$(db "select id from clubs where active and fixture_retired_at is null order by name limit 1")
CT=$(db "select id from courts where club_id = '$K1' and active order by sort, name limit 1")
CT2=$(db "select id from courts where club_id = '$K1' and active order by sort, name offset 1 limit 1")
st() { db "select coalesce(string_agg(status, ',' order by requested_at), 'none') from account_deletions where subject_id = '$1'"; }
booking() { db "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, cancel_cutoff_hours, created_by) values ('$K1', '$2', '$1', $3, $4, 'confirmed', 'app', 30, $5, '$1') returning id"; }
process() { db "update account_deletions set requested_at = now() - interval '25 hours' where subject_id = '$1' and status = 'requested'; select promote_due_requests()" >/dev/null; db "select delete_account_data('$1')::text" ; }

# G1
CU=$(mk g1coach); C=$(db "insert into coaches (profile_id, sports, levels, price_usd, independent_at, active) values ('$CU', '{padel}', '{beginner}', 25, now(), true) returning id")
as "$CU" "select set_coach_hours('$HOURS'::jsonb)" >/dev/null; db "insert into coach_clubs (coach_id, club_id, status) values ('$C', '$K1', 'approved')" >/dev/null
P=$(mk g1player); CL=$(db "insert into coach_clients (coach_id, profile_id, name) values ('$C', '$P', 'g1') returning id")
L=$(as "$CU" "select create_lesson('group', 'padel', $(at 6 '10:00'), 60, 6, '$K1', null, null, array['$CL']::uuid[], 20, null)")
as "$P" "select request_account_deletion('web')" >/dev/null; S1=$(db "select status from lesson_participants where lesson_id = '$L' and client_id = '$CL'")
K=$(as "$P" "select cancel_account_deletion()::text"); S2=$(db "select status from lesson_participants where lesson_id = '$L' and client_id = '$CL'")
L2=$(as "$CU" "select create_lesson('group', 'padel', $(at 7 '10:00'), 60, 6, '$K1', null, null, array['$CL']::uuid[], 20, null)")
R2=$(as "$P" "select request_account_deletion('web')::text"); S3=$(db "select status from lesson_participants where lesson_id = '$L2' and client_id = '$CL'")
ok "G1 request → keep → request: a new request (first kept as cancelled), its lesson clean-up runs again" \
  "$( [ "$(st "$P")" = "cancelled,requested" ] && [ "$S3" = removed ] && echo yes)" "$(st "$P") | $S3 | $R2"
ok "G1 FINDING (by design today): the place removed at the first request stays removed after \"Keep my account\"" \
  "$( [ "$S1" = removed ] && [ "$S2" = removed ] && echo yes)" "$S1 → $S2 | $K"

# G2 locked player, booking inside the cutoff (tomorrow, 48 h cutoff)
P2=$(mk g2player)
B0=$($PSQL -X -At -q -d $T -c "set session_replication_role = replica" -c "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, cancel_cutoff_hours, created_by) values ('$K1', '$CT', '$P2', $(at -3 '10:00'), $(at -3 '11:00'), 'confirmed', 'app', 30, 12, '$P2') returning id" | tail -1)   # history: written past the slot checks, as fixtures do
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" -c "insert into payments (booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, currency, status, paid_at, collected, kind) values ('$B0', '$P2', '$K1', 'simulated', 30, 0, 30, 'USD', 'paid', now() - interval '3 days', false, 'court_and_fee')" >/dev/null || { echo "fixture G2 payment"; exit 2; }
B1=$(booking "$P2" "$CT" "$(at 1 '10:00')" "$(at 1 '11:00')" 48)   # tomorrow, inside a 48 h cutoff
as "$P2" "select request_account_deletion('web')" >/dev/null
CX=$(as "$P2" "select cancel_booking('$B1', false)::text")
PR=$(process "$P2")
ok "G2 locked player can't cancel (account_closed); processing cancels as 'account_deleted', not owed to the club; rows kept without the name; earlier payment kept" \
  "$(echo "$CX" | grep -q account_closed && [ "$(db "select status || '/' || cancelled_cause || '/' || coalesce(cancel_owes::text, 'null') || '/' || coalesce(player_id::text, 'nobody') from bookings where id = '$B1'")" = "cancelled/account_deleted/false/nobody" ] && [ "$(db "select count(*) from payments where booking_id = '$B0'")" = 1 ] && [ "$(db "select count(*) from bookings where id = '$B0' and player_id is null")" = 1 ] && echo yes)" \
  "$CX | $(db "select status || '/' || coalesce(cancelled_cause, '-') || '/' || coalesce(cancel_owes::text, 'null') || '/' || coalesce(player_id::text, 'nobody') from bookings where id = '$B1'") | ${PR:0:120}"

# G3 receptionist who also plays
R3=$(mk g3recep); db "insert into club_staff (club_id, profile_id, role) values ('$K1', '$R3', 'receptionist')" >/dev/null
B3=$(booking "$R3" "$CT2" "$(at 4 '18:00')" "$(at 4 '19:00')" 12)
J=$(mk g3joiner)
M=$(as "$R3" "select post_match('$K1', 'padel', $(at 4 '18:00'), $(at 4 '19:00'), null, null, 3, 'g3', '$B3')::text")
db "insert into match_players (match_id, profile_id, status) values ('$M', '$J', 'accepted')" >/dev/null 2>&1
C3=$(as "$R3" "select close_my_account('web')::text")
ROLE=$(db "select count(*) from club_staff where profile_id = '$R3'")
PR=$(db "select delete_account_data('$R3')::text")
ok "G3 receptionist + player: role ends at the close; processing cancels the booking and the game (the joined player is told); records kept" \
  "$( [ "$ROLE" = 0 ] && [ "$(db "select status from bookings where id = '$B3'")" = cancelled ] && [ "$(db "select status from matches where id = '$M'")" = cancelled ] && [ "$(db "select count(*) from notifications where profile_id = '$J' and match_id = '$M' and kind = 'match_cancelled'")" = 1 ] && [ "$(db "select count(*) from bookings where id = '$B3' and player_id is null")" = 1 ] && echo yes)" \
  "$C3 | role=$ROLE | $(db "select status from bookings where id = '$B3'")/$(db "select status from matches where id = '$M'") | ${PR:0:100}"

# G4 races
if [ -n "${PG_MODULE:-}" ]; then
  LS() { sudo -u postgres env PG_MODULE="$PG_MODULE" node supabase/tests/lib/lockstep.mjs "$T" "$1" "$2" "$3" "$4"; }
  for order in cancel close; do
    P4=$(mk "g4$order"); B4=$(booking "$P4" "$CT" "$(at 8 "$( [ $order = cancel ] && echo 10:00 || echo 14:00)")" "$(at 8 "$( [ $order = cancel ] && echo 11:00 || echo 15:00)")" 12)
    CN="select cancel_booking('$B4', false)::text"; CL4="select request_account_deletion('web')::text"   # same profile lock and lock-out as the immediate close
    if [ $order = cancel ]; then J=$(LS "$P4" "$CN" "$P4" "$CL4"); else J=$(LS "$P4" "$CL4" "$P4" "$CN"); fi
    W=$(echo "$J" | jq -r .waited); A=$(echo "$J" | jq -r .a.ok); BE=$(echo "$J" | jq -r '.b.error // "ok"')
    if [ $order = cancel ]; then
      ok "G4 cancel first: both finish; booking cancelled by the player before the close" "$( [ "$(db "select cancelled_cause from bookings where id = '$B4'")" = player ] && [ "$(st "$P4")" = requested ] && [ "$A" = true ] && [ "$BE" = ok ] && echo yes)" "$J"
    else
      # no shared lock (the request locks the profile, the cancel the court and booking): the cancel that started before the
      # request committed is serialised before it and goes through; one that starts after is refused (G2). Either way the
      # end state is consistent: cancelled once, by the player, and the request recorded.
      ok "G4 request first (uncommitted while the cancel runs): no wait, no error; cancelled once by the player; request recorded" "$( [ "$A" = true ] && [ "$BE" = ok ] && [ "$(db "select status || '/' || cancelled_cause from bookings where id = '$B4'")" = cancelled/player ] && [ "$(st "$P4")" = requested ] && echo yes)" "$J | waited=$W"
    fi
  done
else echo "info G4 skipped (PG_MODULE not set)"; fi

echo "deletion lifecycle (M7): $pass passed, $fail failed"
[ $fail = 0 ]
