#!/usr/bin/env bash
# WS6 (16 Dec night): account deletion and club ownership continuity beyond staff_deletion.sh — ownership changing while
# a deletion starts (real overlapping sessions, both orders), an owner of two clubs taken through both hand-overs and
# the background worker to the end, booking records kept, and the invariant that no published club is left without an
# owner. LOCAL ONLY: a scratch copy of courtbook_test (all migrations).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/deletion_races.sh
# CONTROL=no_sole: staff_close_internal does not recognise sole owners (no hand-over is opened) -> D3 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=deletion_races_q
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = no_sole ] && mutate_fn $T 'staff_close_internal(uuid,text)' 'sole := sole || m.club_id;' 'null;'
mutation_required
FRESH="json_build_object('sub', '\$WHO', 'amr', json_build_array(json_build_object('method', 'otp', 'timestamp', extract(epoch from now())::bigint)))::text"
claims() { echo "select set_config('request.jwt.claims', ${FRESH//\$WHO/$1}, false)"; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$(claims "$1")" -c "$2" 2>&1 \
       | sed -n '3,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE [0-9]+:|PL/pgSQL|SQL statement)|^[[:space:]]*\^' | tail -1; }
held() { ( $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$2', false)" -c "$(claims "$2")" \
           -c "begin" -c "$3" -c "select pg_sleep($4)" -c "commit" 2>&1 | sed 's/^ERROR: *//' > "$1" ) & }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
mk() { local id; id=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1@delr.test', now()) returning id")
       db "update profiles set name = '$1', age_confirmed_at = now(), age_confirmed_via = 'web' where id = '$id'" >/dev/null; echo "$id"; }
club() { db "insert into clubs (name, slug, active) values ('$1', '$2', true) returning id"; }
staff() { db "insert into club_staff (club_id, profile_id, role) values ('$1', '$2', '$3')" >/dev/null; }
role() { db "select coalesce((select role from club_staff where club_id = '$1' and profile_id = '$2'), 'none')"; }
dstat() { db "select coalesce((select status || ':' || coalesce(held_reason, '') from account_deletions where subject_id = '$1'), 'none')"; }
ownerless() { db "select count(*) from clubs c where c.active and c.slug like '%-delr' and not exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner')"; }

ADM=$(mk admin1); ADM2=$(mk admin2); db "update profiles set roles = '{player,admin}' where id in ('$ADM', '$ADM2')" >/dev/null
O1=$(mk owner1); Q1=$(mk recipient1); O2=$(mk owner2); Q2=$(mk recipient2); MULTI=$(mk multi_owner); N1=$(mk new_owner1); N2=$(mk new_owner2); PL=$(mk player)
E=$(club "Echo Courts" echo-delr); F=$(club "Foxtrot Courts" foxtrot-delr); G=$(club "Golf Courts" golf-delr); H=$(club "Hotel Courts" hotel-delr)
staff "$E" "$O1" owner; staff "$E" "$Q1" manager; staff "$F" "$O2" owner; staff "$F" "$Q2" manager; staff "$G" "$MULTI" owner; staff "$H" "$MULTI" owner

# D1/D2: an admin approves a transfer of ownership while its recipient deletes the account, both orders
transfer() { local t; t=$(as "$1" "select request_ownership_transfer('$2', '$3', 'manager')"); as "$3" "select accept_ownership_transfer('$t')" >/dev/null; echo "$t"; }
T1=$(transfer "$O1" "$E" "$Q1")
held /tmp/dr_d1.txt "$ADM" "select approve_ownership_transfer('$T1', true, 'verified the new owner')" 1.5
sleep 0.4; C=$(as "$Q1" "select close_my_account('web')"); wait
if [ "$(dstat "$Q1")" = none ] && has "$C" staff_role; then C="$C, retried: $(as "$Q1" "select close_my_account('web')")"; fi
ok "D1 approval first, the new owner deletes during it: the new owner's deletion is held for a hand-over; the club is never ownerless" \
   "$( [ "$(role "$E" "$Q1")" = owner ] && [ "$(dstat "$Q1")" = "held:ownership_handover" ] && [ "$(ownerless)" = 0 ] && echo yes)" "Q1=$(role "$E" "$Q1") O1=$(role "$E" "$O1") del=$(dstat "$Q1") / $(tail -1 /tmp/dr_d1.txt) / $C"
T2=$(transfer "$O2" "$F" "$Q2")
held /tmp/dr_d2.txt "$Q2" "select close_my_account('web')" 1.5
sleep 0.4; AP=$(as "$ADM" "select approve_ownership_transfer('$T2', true, 'verified the new owner')"); wait
ok "D2 deletion first, the approval during it: the transfer closes as stale; the old owner keeps the club; the deletion continues" \
   "$( [ "$AP" = stale ] && [ "$(role "$F" "$O2")" = owner ] && [ "$(role "$F" "$Q2")" = none ] && [ "$(dstat "$Q2")" != none ] && [ "$(dstat "$Q2")" != "held:ownership_handover" ] && echo yes)" "$AP / O2=$(role "$F" "$O2") Q2=$(role "$F" "$Q2") / $(dstat "$Q2")"

# D3-D6: the sole owner of two published clubs deletes the account; both clubs keep an owner until MatchSlot decides;
# the background worker waits, then finishes once both are resolved; the person's bookings stay, without the name
COURT=$(db "insert into courts (club_id, name, sport) values ('$G', 'G1', 'padel') returning id")
# a past booking (a fixture written past the slot checks, as history is): the person played at Golf three days ago
BK=$($PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" -c "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd) values ('$G', '$COURT', '$MULTI', date_trunc('hour', now()) - interval '3 days', date_trunc('hour', now()) - interval '3 days' + interval '1 hour', 'confirmed', 'app', 20) returning id" 2>&1)
R=$(as "$MULTI" "select close_my_account('web')")
NH=$(db "select count(*) from club_ownership_handovers where from_profile = '$MULTI' and status = 'pending'")
ok "D3 the sole owner of two published clubs: held, two pending hand-overs, both clubs published and still owned" \
   "$( [ "$(dstat "$MULTI")" = "held:ownership_handover" ] && [ "$NH" = 2 ] && [ "$(role "$G" "$MULTI")$(role "$H" "$MULTI")" = ownerowner ] && [ "$(ownerless)" = 0 ] && echo yes)" "$R / $(dstat "$MULTI") / handovers $NH"
W1=$(db "select delete_account_data('$MULTI', false)")
ok "D4 the worker's data step waits while hand-overs are pending (no partial deletion)" "$(has "$W1" ownership_handover && [ "$(dstat "$MULTI")" = "held:ownership_handover" ] && echo yes)" "$W1"
HG=$(db "select id from club_ownership_handovers where from_profile = '$MULTI' and club_id = '$G'"); HH=$(db "select id from club_ownership_handovers where from_profile = '$MULTI' and club_id = '$H'")
r1=$(as "$ADM" "select admin_resolve_ownership_handover('$HG', 'new_owner', '$N1', 'verified by phone call')")
S1=$(dstat "$MULTI")
r2=$(as "$ADM2" "select admin_resolve_ownership_handover('$HH', 'club_hidden', null, 'no owner reachable, hidden')")
S2=$(dstat "$MULTI")
ok "D5 one hand-over resolved: still held; both resolved (new owner / club hidden): released for the worker; never an active club without an owner" \
   "$( [ "$S1" = "held:ownership_handover" ] && [ "$S2" != "held:ownership_handover" ] && [ "$(role "$G" "$N1")" = owner ] && [ "$(db "select active from clubs where id = '$H'")" = f ] && [ "$(ownerless)" = 0 ] && echo yes)" "$r1 / $S1 / $r2 / $S2"
for i in 1 2 3; do W=$(db "select delete_account_data('$MULTI', false)"); done
echo "info D6: $(db "select coalesce(player_id::text, 'null') || ' guest=' || coalesce(guest_name, '-') from bookings where id = '$BK'") profile=$(db "select coalesce(name,'-') || '/' || coalesce(phone,'-') from profiles where id = '$MULTI'")"
ok "D6 the worker finishes: personal data removed; the past booking at Golf stays (club record), without the person" \
   "$(db "select status from account_deletions where subject_id = '$MULTI'" | grep -qE 'data_removed|done' && [ "$(db "select count(*) from bookings where id = '$BK' and player_id is null")" = 1 ] && [ "$(db "select coalesce(name, '') from profiles where id = '$MULTI'")" != multi_owner ] && echo yes)" "$W / $(dstat "$MULTI") / booking $(db "select count(*) || ' ' || coalesce(player_id::text, 'no player') from bookings where id = '$BK'") / name $(db "select coalesce(name, '-') from profiles where id = '$MULTI'")"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "DELETION RACES: PASS" || { echo "DELETION RACES: FAIL"; exit 1; }
