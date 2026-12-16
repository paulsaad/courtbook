#!/usr/bin/env bash
# Campaign IV, WS2: the guest removal (club_remove_guest_details) against everything that can happen to the same
# member, booking or request at the same moment, in BOTH orders. Each pair runs in two real sessions; where the second
# must wait, it is PROVEN waiting on a lock before the first commits (supabase/tests/lib/lockstep.mjs). Scratch copy of
# club090. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/privacy_races.sh
#   W1 demotion · W2 membership removal · W3 ownership transfer · W4 a new walk-in under the same name · W5 a note
#   W6 a payment · W7 a correction with free text · W8 a cancellation · W9 a move · W10 the same request twice
#   W11 two different requests for the same booking.   Account closure: a closed account's booking is never a guest
#   booking (use_account_deletion, privacy.sh I8); there is no shared row to race on.
#   CONTROL=nolock  the removal's authorization without FOR SHARE on the membership → W1b must FAIL (a demoted member removes)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_prv_races
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -f "$CNT"' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1 | sed 's/^.*ERROR:  /ERR /' | cut -c1-60; }
LS() { sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$@"; }
# waited, A's answer, B's answer (an error as ERR <code>)
J() { python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); f=lambda r: (("replayed" if "\"replayed\": true" in str(r.get("value")) else "removed") if "reference" in str(r.get("value")) else str(r.get("value"))) if r["ok"] else "ERR " + r["error"].split(":")[0].split(" ")[0]; print(d["waited"], f(d["a"]), f(d["b"]))'; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
if [ "${CONTROL:-}" = nolock ]; then
  mutate_fn $T club_remove_guest_details 'if club_member_can(p_club, 2) then' 'if club_member_rank_at_least(p_club, 2) then'
fi
mutation_required
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
ADM2=c9000000-0000-4000-8000-00000000a0f2; MAN2=c9000000-0000-4000-8000-00000000a0e7
CED=c9000000-0000-4000-8000-0000000c0001
q "insert into auth.users (id, email) values ('$ADM2', 'admin2@club090.test'), ('$MAN2', 'manager2@club090.test')" >/dev/null
q "update profiles set roles = '{player,admin}' where id = '$ADM2'; insert into club_staff (club_id, profile_id, role) values ('$CED', '$MAN2', 'manager')" >/dev/null
COLS=$(q "select string_agg(quote_ident(column_name), ', ' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and is_generated = 'NEVER'")
SRCB=$(q "select id from bookings where club_id = '$CED' and status = 'confirmed' and price_usd is not null and source = 'staff' limit 1")
SQ=$(q "select id from courts where club_id = '$CED' and name ilike 'squash%' limit 1")
CNT=$(mktemp); echo 0 > $CNT
mk() {  # <name> [days ahead, default: a past day] [price]: a walk-in on Squash at 06:00 (past) or 10:00 (ahead), its id
  local D; D=$(( $(cat $CNT) + 1 )); echo $D > $CNT   # (a file: mk runs in a subshell)
  local day=${2:--$((60 + D))} h=06:00; [ "${2:-}" ] && h=10:00
  q "set session_replication_role = replica; insert into bookings ($COLS) select $COLS from (select (jsonb_populate_record(null::bookings, to_jsonb(b) - 'period' || jsonb_build_object(
      'id', gen_random_uuid(), 'court_id', '$SQ', 'player_id', null, 'guest_name', '$1', 'guest_phone', '03 777 0$((10 + D))', 'source', 'staff', 'status', 'confirmed',
      'cancelled_at', null, 'price_usd', ${3:-0}, 'start_at', ((current_date + $day) + time '$h') at time zone 'Asia/Beirut',
      'end_at', ((current_date + $day) + time '$h' + interval '1 hour') at time zone 'Asia/Beirut'))).* from bookings b where b.id = '$SRCB') x returning id"; }
RMSQL() { echo "select club_remove_guest_details('$CED', array['$1']::uuid[], 'asked_at_desk', 'seen_in_person', '${2:-$(q "select gen_random_uuid()")}')::text"; }
NAME() { q "select guest_name from bookings where id = '$1'"; }
reset_man() { q "update club_staff set role = 'manager' where club_id = '$CED' and profile_id = '$MAN2'; insert into club_staff (club_id, profile_id, role) values ('$CED', '$MAN2', 'manager') on conflict do nothing" >/dev/null; }

echo "== W1 demotion"
B=$(mk "W1 a")
chk "W1a the removal first; the owner's demotion of that manager waits, then applies; the removal stands" \
  "$(LS $MAN2 "$(RMSQL $B)" $OWN "select club_set_role('$CED', '$MAN2', 'receptionist')::text" | J) $(NAME $B)" "True removed changed Removed customer"
reset_man; B=$(mk "W1 b")
chk "W1b the demotion first; the removal waits for the membership, then is refused (forbidden); nothing removed" \
  "$(LS $OWN "select club_set_role('$CED', '$MAN2', 'receptionist')::text" $MAN2 "$(RMSQL $B)" | J) $(NAME $B)" "True changed ERR forbidden W1 b"
echo "== W2 membership removal"
reset_man; B=$(mk "W2 a")
chk "W2a the removal first; the member's removal waits, then applies; the removal stands" \
  "$(LS $MAN2 "$(RMSQL $B)" $OWN "select club_remove_member('$CED', '$MAN2')::text" | J | cut -d' ' -f1,2) $(NAME $B) $(q "select count(*) from club_staff where profile_id = '$MAN2'")" "True removed Removed customer 0"
reset_man; B=$(mk "W2 b")
chk "W2b the membership removal first; the removal waits, then is refused; nothing removed" \
  "$(LS $OWN "select club_remove_member('$CED', '$MAN2')::text" $MAN2 "$(RMSQL $B)" | J | cut -d' ' -f1,3,4) $(NAME $B)" "True ERR forbidden W2 b"
echo "== W3 ownership transfer (the owner becomes a manager while removing)"
# 0151 (review 16 Dec night, N-4): the new owner must be eligible (e-mail confirmed, as real accounts are at sign-in, and
# 18+ answered; the local fixture leaves both empty for some members)
q "update auth.users set email_confirmed_at = now() where id in ('$OWN', '$MAN2')" >/dev/null
q "update profiles set age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'web') where id in ('$OWN', '$MAN2')" >/dev/null
reset_man
TRANSFER() { q "insert into club_ownership_transfers (club_id, from_owner, to_profile, keep_previous_as, status, accepted_at) values ('$CED', '$1', '$2', 'manager', 'accepted', now()) returning id"; }
B=$(mk "W3 a"); TR=$(TRANSFER $OWN $MAN2)
chk "W3a the owner's removal first; the transfer's approval waits, then applies; recorded as the owner's" \
  "$(LS $OWN "$(RMSQL $B)" $ADM2 "select approve_ownership_transfer('$TR', true, 'race')" | J | cut -d' ' -f1,2) $(q "select processed_by_rank from customer_removal_requests where '$B' = any(booking_ids)")" "True removed owner"
chk "W3a2 ... and the approval did apply after waiting (the new owner owns the club)" "$(q "select role from club_staff where club_id = '$CED' and profile_id = '$MAN2'")" "owner"
B=$(mk "W3 b"); TR=$(TRANSFER $MAN2 $OWN)
chk "W3b the transfer back first; the removal waits, then succeeds with the role the person has at that moment" \
  "$(LS $ADM2 "select approve_ownership_transfer('$TR', true, 'race')" $OWN "$(RMSQL $B)" | J | cut -d' ' -f1,3) $(q "select processed_by_rank from customer_removal_requests where '$B' = any(booking_ids)")" "True removed owner"
echo "== W4 a new walk-in under the same name"
B=$(mk "Same Name"); WD=$(q "select ((now() at time zone 'Asia/Beirut')::date + 40)::text")
NEW="select booking_id::text from staff_book_req('$CED', '$SQ', (date '$WD' + time '12:00') at time zone 'Asia/Beirut', (date '$WD' + time '13:00') at time zone 'Asia/Beirut', 'Same Name', '03 777 099', gen_random_uuid())"
R=$(LS $MAN "$(RMSQL $B)" $REC "$NEW" | J)
chk "W4 a removal and a new walk-in with the same name at once: the new booking is never touched (its name kept)" \
  "$(echo "$R" | cut -d' ' -f2) $(q "select count(*) from bookings where guest_name = 'Same Name' and customer_removed_at is null")" "removed 1"
echo "== W5 a note"
B=$(mk "W5 a")
chk "W5a the note first; the removal waits, then erases it" \
  "$(LS $REC "select add_booking_note('$B', 'W5 note naming the guest', gen_random_uuid())::text" $MAN "$(RMSQL $B)" | J | cut -d' ' -f1,3) $(q "select count(*) from booking_notes where booking_id = '$B' and body is not null")" "True removed 0"
B=$(mk "W5 b")
chk "W5b the removal first; the note waits, then is refused (customer_removed)" \
  "$(LS $MAN "$(RMSQL $B)" $REC "select add_booking_note('$B', 'W5 note naming the guest', gen_random_uuid())::text" | J) $(q "select count(*) from booking_notes where booking_id = '$B' and body is not null")" "True removed ERR customer_removed 0"
echo "== W6 a payment"
as $REC "select open_cash_session('$CED', 0)" >/dev/null
PAY() { echo "select outstanding_cents::text from record_reception_payment('$1', 3000, 'cash', gen_random_uuid(), 3000, 0)"; }
B=$(mk "W6 a" "" 30)
chk "W6a the payment of what is owed first; the removal waits, then succeeds (nothing owed any more)" \
  "$(LS $REC "$(PAY $B)" $MAN "$(RMSQL $B)" | J)" "True 0 removed"
B=$(mk "W6 b" "" 30)
chk "W6b the removal first: refused at once (money_open); the payment is then recorded" "$(LS $MAN "$(RMSQL $B)" $REC "$(PAY $B)" | J | cut -d' ' -f2,3)" "ERR money_open"
chk "W6b' ...and the payment went through afterwards" "$(q "select outstanding_cents from booking_money('$B')")" "0"
echo "== W7 a correction carrying free text"
COR() { echo "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, request_id, reason) values ('$CED', '$1', 'adjustment', null, 0, '$OWN', gen_random_uuid(), 'W7 guest $1 named here') returning id::text"; }
B=$(mk "W7 a")
chk "W7a the correction first (it holds the booking); the removal waits, then erases its text" \
  "$(LS - "$(COR $B)" $MAN "$(RMSQL $B)" | J | cut -d' ' -f1,3) $(q "select count(*) from club_ledger where booking_id = '$B' and reason ~ 'named'")" "True removed 0"
B=$(mk "W7 b")
chk "W7b the removal first; the correction waits, then is refused (reason_not_allowed_after_removal)" \
  "$(LS $MAN "$(RMSQL $B)" - "$(COR $B)" | J | cut -d' ' -f1,2,4) $(q "select count(*) from club_ledger where booking_id = '$B' and reason ~ 'named'")" "True removed reason_not_allowed_after_removal 0"
echo "== W8 a cancellation (the booking is still ahead)"
B=$(mk "W8 a" 20)
chk "W8a the club's cancellation first; the removal waits, then succeeds (no longer ahead)" \
  "$(LS $MAN "select club_cancel_booking('$B', true)::text" $MAN2 "$(RMSQL $B)" | J | cut -d' ' -f1,3) $(q "select status from bookings where id = '$B'")" "True removed cancelled"
B=$(mk "W8 b" 21)
chk "W8b the removal first: refused (has_upcoming_bookings); the cancellation then applies; the name stays until a new request" \
  "$(LS $MAN2 "$(RMSQL $B)" $MAN "select club_cancel_booking('$B', true)::text" | J | cut -d' ' -f2,3) $(NAME $B)" "ERR has_upcoming_bookings W8 b"
echo "== W9 a move"
B=$(mk "W9 a" 22)
MP=$(q "select (move_price_plan(b, '$SQ', (date '$WD' + time '15:00') at time zone 'Asia/Beirut', (date '$WD' + time '16:00') at time zone 'Asia/Beirut')).new_price from bookings b where b.id = '$B'")
SE=$(q "select start_at || '|' || end_at from bookings where id = '$B'")
MV="select (move_booking_priced('$B', '$SQ', (date '$WD' + time '15:00') at time zone 'Asia/Beirut', (date '$WD' + time '16:00') at time zone 'Asia/Beirut', $MP, '$SQ', '${SE%|*}', '${SE#*|}') is not null)::text"
chk "W9a a move first; the removal waits, then is refused (still ahead); details kept" \
  "$(LS $REC "$MV" $MAN "$(RMSQL $B)" | J | cut -d' ' -f1,3,4) $(NAME $B)" "True ERR has_upcoming_bookings W9 a"
echo "== W10 the same request twice at once (a retry racing its original)"
B=$(mk "W10"); RQ=$(q "select gen_random_uuid()")
chk "W10 the second waits, then answers the first's result (replayed); one request recorded" \
  "$(LS $MAN "$(RMSQL $B $RQ)" $MAN "$(RMSQL $B $RQ)" | J) $(q "select count(*) from customer_removal_requests where request_id = '$RQ'")" "True removed replayed 1"
echo "== W11 two different requests for the same booking"
B=$(mk "W11")
chk "W11 the second waits, then is refused (already_removed); one request recorded" \
  "$(LS $MAN "$(RMSQL $B)" $OWN "$(RMSQL $B)" | J) $(q "select count(*) from customer_removal_requests where '$B' = any(booking_ids)")" "True removed ERR already_removed 1"

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "PRIVACY RACES: PASS" || echo "PRIVACY RACES: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
