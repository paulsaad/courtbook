#!/usr/bin/env bash
# WS11 (16 Dec night): bounded, reproducible failure-recovery checks on the 0.9.0 release stage (s9). Each case states
# the expected recovery. LOCAL ONLY: a scratch copy of courtbook_test (all migrations); every case takes seconds.
#   F1 the connection dies in the middle of a club approval: nothing of it remains; the retry approves once
#   F2 the connection dies in the middle of a booking: no booking, the slot stays free; the retry books once
#   F3 a booking committed but its answer lost: the retry with the same request token gets the same booking, not a second
#   F4 a slow answer: a second admin's call gives up on the lock wait (lock_timeout) with nothing written; retried after
#      the first commits, it is answered as replayed
#   F5 ten players book the same court and time at once: exactly one booking (database exclusion constraint)
#   F6 the connection dies in the middle of an account deletion of a sole owner: nothing half done; the retry is held
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/reliability_s9.sh
# CONTROL=no_exclusion: the court exclusion constraint is dropped -> F5 must fail.
# CONTROL=no_token: the request token is ignored (lookup and unique index) -> F3 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=reliability_s9_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = no_exclusion ] && mutate_sql $T no_exclusion "alter table bookings drop constraint no_double_booking_court" "select not exists (select 1 from pg_constraint where conname = 'no_double_booking_court')"
if [ "${CONTROL:-}" = no_token ]; then   # both layers: the function's lookup of the request token, and the unique index
  mutate_fn $T book_at_desk_core "where player_id = v_player and client_token = p_token;" "where player_id = v_player and client_token = p_token and false;"
  mutate_sql $T no_token_index "drop index bookings_one_per_client_token" "select to_regclass('bookings_one_per_client_token') is null"
fi
mutation_required
FRESH="json_build_object('sub', '\$WHO', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text"
claims() { echo "select set_config('request.jwt.claims', ${FRESH//\$WHO/$1}, false)"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$(claims "$1")" -c "$2" 2>&1 \
       | sed -n '3,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
# killed <tag> <who> <sql>: run sql in a transaction that stays open, then kill that connection before it commits
killed() { ( $PSQL -X -At -q -d $T -c "set application_name = 'kill_$1'" -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$2', false)" \
             -c "$(claims "$2")" -c "begin" -c "$3" -c "select pg_sleep(30)" -c "commit" > /tmp/rel_$1.txt 2>&1 ) &
           local pid=$!; for i in $(seq 1 40); do sleep 0.25; [ "$(db "select count(*) from pg_stat_activity where application_name = 'kill_$1' and query like '%pg_sleep%'")" = 1 ] && break; done
           db "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'kill_$1'" >/dev/null; wait $pid 2>/dev/null; }
held() { ( $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$2', false)" -c "$(claims "$2")" \
           -c "begin" -c "$3" -c "select pg_sleep($4)" -c "commit" 2>&1 | sed 's/^ERROR: *//' > "$1" ) & }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
jget() { echo "$1" | sed -n "s/.*\"$2\": *\"\{0,1\}\([^\",}]*\).*/\1/p"; }
rev() { db "select revision from club_applications where id = '$1'"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@rel.test', now()) returning id")
       db "update profiles set name = '$1', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
ADM=$(mk admin1); ADM2=$(mk admin2); AP=$(mk applicant); AP2=$(mk applicant2); OWN=$(mk owner); db "update profiles set roles = '{player,admin}' where id in ('$ADM', '$ADM2')" >/dev/null
TOWN=$(db "select id from towns limit 1")
submitted() { local id; id=$(jget "$(as "$1" "select club_application_save(null, 1, '{\"kind\":\"new_club\",\"country\":\"LB\",\"club_name\":\"$2\",\"sports\":[\"padel\"]}'::jsonb)")" id)
  as "$1" "select club_application_save('$id', 2, '{\"revision\":$(rev "$id"),\"town_id\":\"$TOWN\",\"address\":\"Port road\",\"lat\":\"34.25\",\"lng\":\"35.66\",\"phone\":\"+961 6 555 555\"}'::jsonb)" >/dev/null
  as "$1" "select club_application_save('$id', 3, '{\"revision\":$(rev "$id"),\"applicant_name\":\"Applicant One\",\"applicant_phone\":\"+961 3 555 555\",\"relationship\":\"owner\",\"verification_method\":\"club_phone_callback\",\"evidence\":\"landline\",\"declaration\":true}'::jsonb)" >/dev/null
  as "$1" "select club_application_submit('$id', $(rev "$id"))" >/dev/null; echo "$id"; }

# F1
A=$(submitted "$AP" "Killed Approval Club"); V=$(rev "$A")
killed f1 "$ADM" "select admin_decide_club_application('$A', 'approve', 'called the club landline', $V, 'club_phone_callback')"
S1=$(db "select status || '|' || (club_id is null) || '|' || (select count(*) from clubs where name = 'Killed Approval Club') || '|' || (select count(*) from club_application_events where application_id = '$A' and action = 'approved')
        from club_applications where id = '$A'")
R=$(as "$ADM" "select admin_decide_club_application('$A', 'approve', 'called the club landline', $V, 'club_phone_callback')")
ok "F1 connection lost during an approval: nothing remains (still submitted, no club, no event); the retry approves exactly once" \
   "$( [ "$S1" = "submitted|true|0|0" ] && has "$R" '"status": "approved"' && [ "$(db "select count(*) from clubs where name = 'Killed Approval Club'")" = 1 ] && echo yes)" "$S1 / $R"
CLUB=$(db "select id from clubs where name = 'Killed Approval Club'")
# a court to book at a published club (the approved one, set up and published by its owner)
as "$AP" "select update_club_settings('$CLUB', '08:00', '23:00', 30, 60, 120, 6, 10, 14, 'x', '$TOWN', 34.25, 35.66)" >/dev/null
COURT=$(as "$AP" "insert into courts (club_id, name, sport) values ('$CLUB', 'Court 1', 'padel') returning id")
as "$AP" "select set_club_base_prices('$CLUB', 20, '[]'::jsonb, true)" >/dev/null; as "$AP" "select set_club_contact('$CLUB', '+961 6 555 555', 'c@rel.test')" >/dev/null
as "$AP" "select club_set_published('$CLUB', true, null)" >/dev/null
S=$(db "select to_char(((current_date + 2) + time '18:00') at time zone 'Asia/Beirut', 'YYYY-MM-DD\"T\"HH24:MI:SSOF')")
P1=$(mk player1); TOK=$(db "select gen_random_uuid()")
# F2
killed f2 "$P1" "select booking_id from book_at_desk('$COURT', '$S'::timestamptz, '$S'::timestamptz + interval '1 hour', '$TOK')"
N0=$(db "select count(*) from bookings where court_id = '$COURT'")
B1=$(as "$P1" "select booking_id from book_at_desk('$COURT', '$S'::timestamptz, '$S'::timestamptz + interval '1 hour', '$TOK')")
ok "F2 connection lost during a booking: no booking and the slot stays free; the retry (same token) books once" \
   "$( [ "$N0" = 0 ] && [ -n "$B1" ] && [ "$(db "select count(*) from bookings where court_id = '$COURT' and status = 'confirmed'")" = 1 ] && echo yes)" "$N0 / $B1"
# F3
B2=$(as "$P1" "select booking_id from book_at_desk('$COURT', '$S'::timestamptz, '$S'::timestamptz + interval '1 hour', '$TOK')")
ok "F3 the answer lost after the booking committed: the retry with the same token returns the same booking; still one" \
   "$( [ "$B2" = "$B1" ] && [ "$(db "select count(*) from bookings where court_id = '$COURT' and status = 'confirmed'")" = 1 ] && echo yes)" "$B1 / $B2"
# F4
A2=$(submitted "$AP2" "Slow Answer Club"); V2=$(rev "$A2")
held /tmp/rel_f4.txt "$ADM" "select admin_decide_club_application('$A2', 'approve', 'called the club landline', $V2, 'club_phone_callback')" 3
sleep 0.5; R1=$(as "$ADM2" "set lock_timeout = '1s'; select admin_decide_club_application('$A2', 'approve', 'called the club landline', $V2, 'club_phone_callback')")
MID=$(db "select status from club_applications where id = '$A2'"); wait
R2=$(as "$ADM2" "select admin_decide_club_application('$A2', 'approve', 'called the club landline', $V2, 'club_phone_callback')")
ok "F4 a slow answer: the waiting call gives up (lock timeout) with nothing written; retried after the first commits, it is replayed; one club" \
   "$(has "$R1" 'lock timeout' && [ "$MID" = submitted ] && has "$R2" '"replayed": true' && [ "$(db "select count(*) from clubs where name = 'Slow Answer Club'")" = 1 ] && echo yes)" "$R1 / $MID / $R2"
# F5
S5=$(db "select to_char(((current_date + 3) + time '18:00') at time zone 'Asia/Beirut', 'YYYY-MM-DD\"T\"HH24:MI:SSOF')")
PLS=""; for i in $(seq 1 10); do PLS="$PLS $(mk racer$i)"; done
for p in $PLS; do as "$p" "select booking_id from book_at_desk('$COURT', '$S5'::timestamptz, '$S5'::timestamptz + interval '1 hour', gen_random_uuid())" > /tmp/rel_f5_$p.txt & done; wait
N5=$(db "select count(*) from bookings where court_id = '$COURT' and start_at = '$S5'::timestamptz and status in ('confirmed', 'pending')")
ok "F5 ten players book the same court and time at once: exactly one booking" "$( [ "$N5" = 1 ] && echo yes)" "$N5 bookings"
# F6
db "insert into club_staff (club_id, profile_id, role) values ('$CLUB', '$OWN', 'manager')" >/dev/null
db "delete from club_staff where club_id = '$CLUB' and profile_id = '$AP'; update club_staff set role = 'owner' where club_id = '$CLUB' and profile_id = '$OWN'" >/dev/null
killed f6 "$OWN" "select close_my_account('web')"
D0=$(db "select count(*) from account_deletions where subject_id = '$OWN'")
R=$(as "$OWN" "select close_my_account('web')")
ok "F6 connection lost while a sole owner deletes the account: nothing half done; the retry is held for a hand-over, club still owned" \
   "$( [ "$D0" = 0 ] && [ "$(db "select status || ':' || held_reason from account_deletions where subject_id = '$OWN'")" = "held:ownership_handover" ] && [ "$(db "select count(*) from club_staff where club_id = '$CLUB' and role = 'owner'")" = 1 ] && echo yes)" "$D0 / $R"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "RELIABILITY (s9): PASS" || { echo "RELIABILITY (s9): FAIL"; exit 1; }
