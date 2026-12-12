#!/usr/bin/env bash
# Aux, 13 Dec (Paul's WS3): cancellation and permission adversarial journeys on a scratch copy of club090 (build.sh).
# LOCAL ONLY. Races: two real sessions, the second PROVEN waiting on a lock (lib/lockstep.mjs). No clock dependence:
# bookings are 9 days ahead; "checked in" is set on the row as a fixture (not the path under test).
#   X1 identical exceptional cancellations at once (same request id)   X2 conflicting request ids
#   X3 a lost response retried                                         X4 two ordinary desk cancellations at once
#   X5 the player's and the desk's cancellation at once                X6 a receptionist; a manager revoked mid-request
#   X7 the money after an exceptional cancellation, to the owner's refund, checked independently
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/aux_cancel_adversarial.sh
#   CONTROL=noreplaylock   the replay check disabled → X1, X2a, X2b, X3 must FAIL (verified 13 Dec)
#   CONTROL=norolecheck    club_cancel_after_arrival without its role check under the lock → X6a, X6b must FAIL
#   CONTROL=nostatuscheck  club_cancel_after_arrival without its "still confirmed" check → X2c must FAIL
#   CONTROL=nodesklock     club_cancel_booking without its court, booking and payment locks → X4 must FAIL (no wait).
#                          Removing the booking lock alone changes nothing: the court lock taken first serialises it
#   CONTROL=norefundsum    booking_money ignores refunds → X7a, X7c must FAIL (desk cash owed back comes from the
#                          booking's status and the ledger; settle_payment_on_cancel is for in-app payments only)
#   CONTROL=norefundreplay owner_money_entry skips its replay lookup → X7b must FAIL (not answered as the first; the
#                          ledger's unique request id still refuses a second entry)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_auxcancel
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1 | sed 's/^.*ERROR:  /ERR /' | cut -c1-70; }
LS() { sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$@"; }
J() { python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); f=lambda r: "ok" if r["ok"] else "ERR " + r["error"].split(":")[0].split(" ")[0]; print(d["waited"], f(d["a"]), f(d["b"]))'; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
redef() { local out r; if [ -z "$3" ]; then r="''"; else r="\$x\$$3\$x\$"; fi   # \$x\$\$x\$ would contain \$\$ and end the DO block
  out=$(q "do \$\$ declare d text := pg_get_functiondef('$1'::regproc); begin if position(\$x\$$2\$x\$ in d) = 0 then raise exception 'control text not found'; end if; execute replace(d, \$x\$$2\$x\$, $r); end \$\$")
  # q() pipes psql through sed/grep/tail, so its exit status says nothing: a control that did not apply must stop the run
  [ -z "$out" ] || { echo "CONTROL NOT APPLIED ($1): $out"; exit 2; }
  [ "$(q "select position(\$x\$$2\$x\$ in pg_get_functiondef('$1'::regproc)) = 0")" = t ] || { echo "CONTROL NOT APPLIED ($1): text still present"; exit 2; }; }
case "${CONTROL:-}" in
  noreplaylock|norolecheck|nostatuscheck|nodesklock|norefundreplay|norefundsum) ;;   # applied after the setup below
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
CED=c9000000-0000-4000-8000-0000000c0001; OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002
REC=c9000000-0000-4000-8000-00000000a003; SQ=c9000000-0000-4000-8000-00000000d107; T2=c9000000-0000-4000-8000-00000000d106
REC2=c9000000-0000-4000-8000-00000000a0d1; REC3=c9000000-0000-4000-8000-00000000a0d2
read -r P1 P2 <<< "$(q "select string_agg(id::text, ' ') from (select id from profiles where id::text like 'c9000000-%' and id not in (select profile_id from club_staff) and not ('admin' = any(roles)) order by id limit 2) x")"
q "insert into auth.users (id, email) values ('$REC2', 'rec2.dec@club090.test'), ('$REC3', 'rec3.dec@club090.test');
   insert into club_staff (club_id, profile_id, role) values ('$CED', '$REC2', 'receptionist'), ('$CED', '$REC3', 'receptionist')" >/dev/null
at() { q "select (date '$1' + time '$2') at time zone 'Asia/Beirut'"; }
day() { q "select ((now() at time zone 'Asia/Beirut')::date + $1)::text"; }
clear() { q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id = '$1' and status in ('confirmed', 'pending') and period && tstzrange('$(at $2 $3)', '$(at $2 $4)')" >/dev/null; }
walkin() { clear $1 $2 $3 $4; as ${5:-$REC} "select staff_book('$CED', '$1', '$(at $2 $3)', '$(at $2 $4)', 'Decisions walk-in', null)"; }
appb() { clear $2 $3 $4 $5; q "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd, created_by)
     values ('$CED', '$2', '$1', '$(at $3 $4)', '$(at $3 $5)', 'confirmed', 'app', quote_price('$2', '$(at $3 $4)', '$(at $3 $5)'), 0, '$1') returning id" | head -1; }
owed() { q "select outstanding_cents from booking_money('$1')"; }
rev() { q "select count(*) from club_ledger where booking_id = '$1'"; }
CASH() { echo "select (record_reception_payment('$1', $2, 'cash', gen_random_uuid(), $(owed $1), $(rev $1))).outstanding_cents::text"; }
drawer() { q "select id from cash_sessions where opened_by = '$1' and club_id = '$CED' and closed_at is null"; }
exp_() { q "select float_cents + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')), 0) from cash_sessions s where id = '$1'"; }
EMERG() { echo "select owner_close_cash_session('$1', $2, '${3:-access_revoked}', ${4:-null}, gen_random_uuid())::text"; }
rejoin() { q "insert into club_staff (club_id, profile_id, role) values ('$CED', '$1', 'receptionist') on conflict do nothing" >/dev/null; }


# Fixture setup only (not a path under test): a booking marked arrived without the clock (triggers off for this row)
arrived() { q "set session_replication_role = replica; update bookings set arrived_at = start_at + interval '5 minutes' where id = '$1'; set session_replication_role = origin" >/dev/null; }
paidn() { q "select paid_cents || '/' || outstanding_cents || '/' || refund_due_cents from booking_money('$1')"; }
evs() { q "select count(*) from booking_desk_events where booking_id = '$1' and kind = 'cancelled_after_arrival'"; }
ledg() { q "select count(*) || ':' || coalesce(sum(amount_cents), 0) from club_ledger where booking_id = '$1'"; }
as $REC "select open_cash_session('$CED', 0)" >/dev/null 2>&1
D=$(day 9)
if [ "${CONTROL:-}" = noreplaylock ]; then
  # control: the replay check is skipped entirely → a repeated request is no longer answered as the first (X3 must FAIL)
  redef club_cancel_after_arrival "if found then" "if false then"
fi
case "${CONTROL:-}" in
  norolecheck) redef club_cancel_after_arrival "if not club_member_can(b.club_id, 2) then raise exception 'forbidden'; end if;" "" ;;
  nostatuscheck) redef club_cancel_after_arrival "if b.status <> 'confirmed' then raise exception 'not_confirmed'; end if;" "" ;;
  nodesklock) redef club_cancel_booking "if v_court is not null then perform 1 from courts where id = v_court for update; end if;" ""
              redef club_cancel_booking "select * into b from bookings where id = p_booking for update;" "select * into b from bookings where id = p_booking;"
              redef club_cancel_booking "perform 1 from payments where booking_id = p_booking for update;" "" ;;
  norefundsum) redef booking_money "coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) refunded" "0::bigint refunded" ;;
  norefundreplay) redef owner_money_entry "select * into x from club_ledger where club_id = b.club_id and request_id = p_request;" "select * into x from club_ledger where false;" ;;
esac

echo "== X1 two identical exceptional cancellations at once (same request id, a lost response retried while the first is still running)"
B=$(appb $P1 $T2 $D 10:00 11:00); arrived $B; OW=$(owed $B); as $REC "$(CASH $B $OW)" >/dev/null; RQ=$(q "select gen_random_uuid()")
L0=$(ledg $B)
R=$(LS $MAN "select (club_cancel_after_arrival('$B', 'weather', '$RQ'))::text" $MAN "select (club_cancel_after_arrival('$B', 'weather', '$RQ'))::text" | J)
chk "X1 the second waits, then is answered as the first (replayed, not refused); exactly one cancellation recorded; the money is settled once (paid $OW, owed back $OW, nothing owed); no ledger entry added by the cancellation" \
  "$R $(q "select status from bookings where id = '$B'") $(evs $B) $(paidn $B) $(ledg $B)" "True ok ok cancelled 1 $OW/0/$OW $L0"

echo "== X2 conflicting request ids"
B2=$(appb $P1 $SQ $D 12:00 13:00); arrived $B2
chk "X2a the same request id for ANOTHER booking: request_conflict; that booking untouched" \
  "$(as $MAN "select club_cancel_after_arrival('$B2', 'weather', '$RQ')") $(q "select status from bookings where id = '$B2'")" "ERR request_conflict confirmed"
chk "X2b the same request id, same booking, ANOTHER reason: request_conflict; the record keeps the first reason" \
  "$(as $MAN "select club_cancel_after_arrival('$B', 'injury_or_emergency', '$RQ')") $(q "select reason from booking_desk_events where request_id = '$RQ'")" "ERR request_conflict weather"
chk "X2c a NEW request id for the already-cancelled booking: not_confirmed (never a second cancellation)" \
  "$(as $MAN "select club_cancel_after_arrival('$B', 'weather', gen_random_uuid())") $(evs $B)" "ERR not_confirmed 1"

echo "== X3 a lost response retried after the first committed"
chk "X3 the retry with the same request id: replayed true; state, events and money unchanged" \
  "$(as $MAN "select (club_cancel_after_arrival('$B', 'weather', '$RQ')->>'replayed')") $(evs $B) $(paidn $B) $(ledg $B)" "true 1 $OW/0/$OW $L0"

echo "== X4 two ordinary desk cancellations at once (not checked in)"
B4=$(walkin $SQ $D 14:00 15:00); OW4=$(owed $B4); as $REC "$(CASH $B4 $OW4)" >/dev/null
R=$(LS $REC "select club_cancel_booking('$B4', true)::text" $MAN "select club_cancel_booking('$B4', true)::text" | J)
chk "X4 the second waits and is refused (the booking changed); one cancellation; the payment owed back once" \
  "$(echo "$R" | awk '{print $1, $2}') $(echo "$R" | awk '{print $3}' | cut -c1-3) $(q "select status || ' ' || cancelled_cause from bookings where id = '$B4'") $(paidn $B4)" "True ok ERR cancelled club $OW4/0/$OW4"

echo "== X5 a player's own cancellation and the desk's at once"
B5=$(appb $P2 $SQ $D 16:00 17:00)
R=$(LS $P2 "select cancel_booking('$B5', false)::text" $REC "select club_cancel_booking('$B5', false)::text" | J)
chk "X5 one wins, the other waits and is refused; cancelled once" \
  "$(echo "$R" | awk '{print $1, $2}') $(echo "$R" | awk '{print $3}' | cut -c1-3) $(q "select status from bookings where id = '$B5'") $(q "select count(*) from bookings where id = '$B5' and cancelled_at is not null")" "True ok ERR cancelled 1"

echo "== X6 a receptionist and a revoked manager"
B6=$(appb $P1 $T2 $D 18:00 19:00); arrived $B6
chk "X6a a receptionist: forbidden (exceptional cancellation is manager or owner); the ordinary one: arrived_cancel_needs_reason" \
  "$(as $REC "select club_cancel_after_arrival('$B6', 'weather', gen_random_uuid())") $(as $REC "select club_cancel_booking('$B6', true)")" "ERR forbidden ERR arrived_cancel_needs_reason"
MAN2=c9000000-0000-4000-8000-00000000a0d3
q "insert into auth.users (id, email) values ('$MAN2', 'man2.aux@club090.test'); insert into club_staff (club_id, profile_id, role) values ('$CED', '$MAN2', 'manager')" >/dev/null
R=$(LS $OWN "select club_remove_member('$CED', '$MAN2')" $MAN2 "select club_cancel_after_arrival('$B6', 'weather', gen_random_uuid())::text" | J)
chk "X6b the owner revokes the manager while he cancels: the revocation commits first; his cancellation then refused; the booking untouched" \
  "$R $(q "select status from bookings where id = '$B6'") $(evs $B6)" "True ok ERR forbidden confirmed 0"
chk "X6c after the revocation: the cancellation is refused as for a stranger (not_found) and the drawers are not readable; nothing changes" \
  "$(as $MAN2 "select club_cancel_after_arrival('$B6', 'weather', gen_random_uuid())") $(as $MAN2 "select count(*) from club_open_drawers('$CED')" | cut -d' ' -f1) $(q "select status from bookings where id = '$B6'")" "ERR not_found ERR confirmed"

echo "== X7 money after an exceptional cancellation stays consistent to the end"
REFQ=$(q "select gen_random_uuid()"); SES=$(q "select id from cash_sessions where opened_by = '$REC' and club_id = '$CED' and closed_at is null")
chk "X7a the owner refunds what is owed back (E2, by card, outside the drawers): nothing owed either way" \
  "$(as $OWN "select owner_money_entry('$B', 'refund', $OW, 'card', 'cancelled after check-in', '$REFQ', null) is not null") $(paidn $B)" "t $OW/0/0"
chk "X7b a manager cannot refund (E2): forbidden; a second refund with the same request: answered as the first, nothing more" \
  "$(as $MAN "select owner_money_entry('$B4', 'refund', $OW4, 'cash', 'x', gen_random_uuid())") $(as $OWN "select owner_money_entry('$B', 'refund', $OW, 'card', 'cancelled after check-in', '$REFQ', null) is not null") $(paidn $B)" "ERR forbidden t $OW/0/0"
chk "X7c recomputed from the ledger rows themselves: paid = payments + voids, refunded = refunds; equals booking_money (paid $OW, refunded $OW, nothing due)" \
  "$(q "select coalesce(sum(amount_cents) filter (where kind in ('payment','void')),0) || '/' || coalesce(sum(amount_cents) filter (where kind = 'refund'),0) from club_ledger where booking_id = '$B'") $(q "select paid_cents || '/' || (paid_cents - refund_due_cents - outstanding_cents) from booking_money('$B')")" "$OW/$OW $OW/$OW"

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "AUX CANCELLATION ADVERSARIAL: PASS" || echo "AUX CANCELLATION ADVERSARIAL: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
