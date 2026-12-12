#!/usr/bin/env bash
# Paul's decisions of 12 Dec, proved on a scratch copy of club090 (build.sh). LOCAL ONLY. Races: two real sessions,
# the second PROVEN waiting on a lock before the first commits (lib/lockstep.mjs), both orders.
#   D1 an open drawer never blocks revoking a cashier; the OWNER closes it (audited emergency closure: the cashier stays
#      the cashier, who closed it, when, the count and a reason are kept); concurrent collection and revocation
#   D2 a drawer may stay open across midnight; the reminder reads when it was opened
#   D3 a difference is closed only with an explanation; the drawer takes only payments, voids and cash refunds
#   E1 no backdating: no money write takes a date; the ledger's time is the database's
#   E2 refunds are the owner's only
#   E3 a checked-in booking: no ordinary cancellation (player or desk); the exceptional one needs a manager or the
#      owner and a reason code, and gives the club-cancellation money consequences; an account closure still applies
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/decisions.sh
#   CONTROL=noguard   the checked-in cancellation trigger removed → E3a, E3b must FAIL
#   CONTROL=nodrawerlock owner_close_cash_session without FOR UPDATE on the drawer → D1r1 must FAIL (a payment lost from the count)
#   CONTROL=replayfirst  club_cancel_after_arrival answers a replay before its locks and role check (the defect found in
#                        the review of #441) → E3i and E3j must FAIL (a receptionist or a demoted manager gets the replay)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_decisions
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1 | sed 's/^.*ERROR:  /ERR /' | cut -c1-70; }
LS() { sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$@"; }
J() { python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); f=lambda r: "ok" if r["ok"] else "ERR " + r["error"].split(":")[0].split(" ")[0]; print(d["waited"], f(d["a"]), f(d["b"]))'; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
. supabase/tests/lib/mutate.sh
redef() { mutate_fn $T "$1" "$2" "$3"; }   # review of #441 at 84c9c0d6: a stale pattern stops the suite (lib/mutate.sh)
case "${CONTROL:-}" in
  noguard) mutate_sql $T noguard "drop trigger bookings_arrived_cancel_guard on bookings" "select not exists (select 1 from pg_trigger where tgname = 'bookings_arrived_cancel_guard')" ;;
  replayfirst) redef club_cancel_after_arrival "if v_court is not null then perform 1 from courts where id = v_court for update; end if;" "if exists (select 1 from booking_desk_events where request_id = p_request) then return jsonb_build_object('booking', p_booking, 'replayed', true); end if; if v_court is not null then perform 1 from courts where id = v_court for update; end if;" ;;
  nodrawerlock) redef owner_close_cash_session "select * into s from cash_sessions where id = p_session for update;" "select * into s from cash_sessions where id = p_session;" ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
mutation_required
CED=c9000000-0000-4000-8000-0000000c0001; OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002
REC=c9000000-0000-4000-8000-00000000a003; SQ=c9000000-0000-4000-8000-00000000d107; T2=c9000000-0000-4000-8000-00000000d106
REC2=c9000000-0000-4000-8000-00000000a0d1; REC3=c9000000-0000-4000-8000-00000000a0d2
read -r P1 P2 <<< "$(q "select string_agg(id::text, ' ') from (select id from profiles where id::text like 'c9000000-%' and id not in (select profile_id from club_staff) and not ('admin' = any(roles)) order by id limit 2) x")"
q "insert into auth.users (id, email) values ('$REC2', 'rec2.dec@club090.test'), ('$REC3', 'rec3.dec@club090.test');
   insert into club_staff (club_id, profile_id, role) values ('$CED', '$REC2', 'receptionist'), ('$CED', '$REC3', 'receptionist')" >/dev/null
TZC=Asia/Beirut   # the club's zone for at() and day(); see noon_zone
at() { q "select (date '$1' + time '$2') at time zone '$TZC'"; }
day() { q "select ((now() at time zone '$TZC')::date + $1)::text"; }
# review of #441 at 84c9c0d6: a block that needs "a booking of today, still ahead" is never NOT RUN because of the hour.
# Late in Beirut, Cedars is moved, in this scratch copy only and for that block only, to the whole-hour zone where it is
# now about noon; every time in the block (at, day) and the club's own "today" then follow that zone.
noon_zone() { q "select case when o = 0 then 'Etc/GMT' when o > 0 then 'Etc/GMT-' || o else 'Etc/GMT+' || (-o) end from (select round(12 - (extract(hour from now() at time zone 'UTC') + extract(minute from now() at time zone 'UTC') / 60.0))::int o) x"; }
noon_move() { MOVED=""; [ "$LATE" = t ] && return 0
  MOVED=$(q "select timezone from clubs where id = '$CED'"); TZC=$(noon_zone)
  q "update clubs set timezone = '$TZC' where id = '$CED'" >/dev/null
  if [ "$(q "select timezone from clubs where id = '$CED'")" = "$TZC" ]; then LATE=t; echo "     (late in Beirut: Cedars runs this block in $TZC, about noon there; scratch copy only)"; else TZC=Asia/Beirut; MOVED=""; fi; }
noon_back() { [ -n "${MOVED:-}" ] && { q "update clubs set timezone = '$MOVED' where id = '$CED'" >/dev/null; TZC=Asia/Beirut; MOVED=""; }; return 0; }
clear() { q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id = '$1' and status in ('confirmed', 'pending') and period && tstzrange('$(at $2 $3)', '$(at $2 $4)');
     delete from blocks where court_id = '$1' and period && tstzrange('$(at $2 $3)', '$(at $2 $4)')" >/dev/null; }   # as matrix_races: a fixture closure on that slot too (the noon zone can land on one)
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

echo "== D1 a cashier revoked with an open drawer; the owner's emergency closure"
as $REC2 "select open_cash_session('$CED', 5000)" >/dev/null; S=$(drawer $REC2)
B=$(walkin $SQ $(day 61) 10:00 11:00 $REC2); as $REC2 "$(CASH $B 1500)" >/dev/null
chk "D1a revoking the cashier is not blocked by her open drawer" "$(as $OWN "select club_remove_member('$CED', '$REC2') is not null") $(q "select count(*) from cash_sessions where id = '$S' and closed_at is null")" "t 1"
chk "D1b the owner sees it: opened by a former member, what it should hold (float 5000 + cash 1500)" \
  "$(as $OWN "select current_member::text || ' ' || expected_cents from club_open_drawers('$CED') where session_id = '$S'")" "false 6500"
chk "D1c a manager and a receptionist cannot see the list or close another's drawer (forbidden); the owner on her own drawer: use_own_close" \
  "$(as $MAN "select count(*) from club_open_drawers('$CED')") $(as $MAN "$(EMERG $S 6500)") $(as $REC "$(EMERG $S 6500)") $(as $OWN "select owner_close_cash_session((select open_cash_session('$CED', 0)), 0, 'other', 'x', gen_random_uuid())")" \
  "ERR forbidden ERR forbidden ERR forbidden ERR use_own_close"
chk "D1d a reason outside the list: bad_close_reason; counted ≠ expected without an explanation: note_required (D3); 'other' without one: note_required" \
  "$(as $OWN "$(EMERG $S 6500 lost_keys)") $(as $OWN "$(EMERG $S 6000)") $(as $OWN "$(EMERG $S 6500 other)")" "ERR bad_close_reason ERR note_required ERR note_required"
RQ=$(q "select gen_random_uuid()")
R=$(as $OWN "select x->>'expected_cents' || ' ' || (x->>'counted_cents') || ' ' || (x->>'difference_cents') from owner_close_cash_session('$S', 6000, 'access_revoked', '5 USD short; counted with the manager present', '$RQ') x")
chk "D1e the owner closes it 5 USD short with an explanation: difference -500 recorded; the cashier stays the cashier" \
  "$R $(q "select (opened_by = '$REC2')::text || ' ' || (closed_by = '$OWN')::text || ' ' || close_kind || ' ' || close_reason from cash_sessions where id = '$S'") $(q "select count(*) from club_ledger where session_id = '$S' and recorded_by = '$REC2'")" \
  "6500 6000 -500 true true owner access_revoked 1"
chk "D1f audited: the access log names the owner, the cashier, the drawer and the reason" \
  "$(q "select count(*) from club_access_log where action = 'drawer_closed_by_owner' and actor = '$OWN' and subject = '$REC2' and ref = '$S' and reason = 'access_revoked'")" "1"
chk "D1g the same request again: the same answer (replayed); a new request: session_closed" \
  "$(as $OWN "select (owner_close_cash_session('$S', 6000, 'access_revoked', '5 USD short; counted with the manager present', '$RQ')->>'replayed')") $(as $OWN "$(EMERG $S 6000 access_revoked "'again'")")" "true ERR session_closed"
chk "D1h a closed drawer is a record: no change, no deletion, not even by the database owner (drawer_closed_immutable)" \
  "$(q "update cash_sessions set counted_cents = 6500 where id = '$S'") $(q "delete from cash_sessions where id = '$S'")" "ERR drawer_closed_immutable ERR drawer_closed_immutable"

echo "== D1 races: collection, revocation and the emergency closure"
rejoin $REC3; as $REC3 "select open_cash_session('$CED', 0)" >/dev/null; S3=$(drawer $REC3)
B=$(walkin $SQ $(day 62) 10:00 11:00 $REC3); OW=$(owed $B)
R=$(LS $REC3 "$(CASH $B $OW)" $OWN "$(EMERG $S3 $OW)" | J)
chk "D1r1 a cash payment first; the owner's closure waits for it, then counts it (expected = the payment)" "$R $(q "select expected_cents from cash_sessions where id = '$S3'")" "True ok ok $OW"
as $REC3 "select open_cash_session('$CED', 0)" >/dev/null; S3=$(drawer $REC3)
B=$(walkin $SQ $(day 63) 10:00 11:00 $REC3); OW=$(owed $B); P=$(CASH $B $OW)
chk "D1r2 the owner's closure first; the payment waits, then is refused (no_open_session); nothing entered the closed drawer" \
  "$(LS $OWN "$(EMERG $S3 0)" $REC3 "$P" | J) $(q "select count(*) from club_ledger where session_id = '$S3'") $(owed $B)" "True ok ERR no_open_session 0 $OW"
as $REC3 "select open_cash_session('$CED', 0)" >/dev/null; S3=$(drawer $REC3)
B=$(walkin $SQ $(day 64) 10:00 11:00 $REC3); OW=$(owed $B)
chk "D1r3 a payment first; the revocation waits for it (her membership is held), then applies; the payment is kept, in her drawer" \
  "$(LS $REC3 "$(CASH $B $OW)" $OWN "select club_remove_member('$CED', '$REC3')::text" | J) $(q "select count(*) from club_ledger where booking_id = '$B' and session_id = '$S3' and recorded_by = '$REC3'") $(q "select count(*) from club_staff where profile_id = '$REC3'")" "True ok ok 1 0"
rejoin $REC3; B=$(walkin $SQ $(day 65) 10:00 11:00 $REC3); OW=$(owed $B); P=$(CASH $B $OW)
chk "D1r4 the revocation first; her payment waits, then is refused (forbidden); nothing recorded; her drawer still open for the owner" \
  "$(LS $OWN "select club_remove_member('$CED', '$REC3')::text" $REC3 "$P" | J) $(rev $B) $(as $OWN "select count(*) from club_open_drawers('$CED') where session_id = '$S3'")" "True ok ERR forbidden 0 1"
rejoin $REC3
X=$(exp_ $S3)
chk "D1r5 her own close and the owner's closure at once: the second waits, then session_closed; closed once" \
  "$(LS $REC3 "select close_cash_session('$S3', $X, null)::text" $OWN "$(EMERG $S3 $X)" | J) $(q "select close_kind from cash_sessions where id = '$S3'")" "True ok ERR session_closed cashier"

echo "== D2 across midnight"
as $REC "select open_cash_session('$CED', 1000)" >/dev/null 2>&1; S=$(drawer $REC)
q "update cash_sessions set opened_at = now() - interval '30 hours' where id = '$S'" >/dev/null   # opened yesterday (server work)
B=$(walkin $SQ $(day 66) 10:00 11:00); OW=$(owed $B)
chk "D2a a drawer opened yesterday still takes today's cash and closes today; its opening time tells the reminder" \
  "$(as $REC "$(CASH $B $OW)") $(as $REC "select (opened_at < ((now() at time zone 'Asia/Beirut')::date::timestamp at time zone 'Asia/Beirut'))::text from my_cash_session('$CED')") $(as $REC "select close_cash_session('$S', 1000 + $OW, null)")" "0 true 0"

echo "== E1 no backdating"
chk "E1a no client-executable money write takes a date or a time (open, record, void, owner entry, close, emergency close, exceptional cancellation)" \
  "$(q "select count(*) from pg_proc p where p.proname in ('open_cash_session', 'record_reception_payment', 'void_reception_payment', 'owner_money_entry', 'close_cash_session', 'owner_close_cash_session', 'club_cancel_after_arrival')
          and exists (select 1 from unnest(p.proargtypes) t where t in ('date'::regtype, 'timestamptz'::regtype, 'timestamp'::regtype, 'interval'::regtype))")" "0"
B=$(walkin $SQ $(day 67) 10:00 11:00); as $REC "select open_cash_session('$CED', 0)" >/dev/null 2>&1
chk "E1b a payment's time is the database's own (within 5 s of now); clients cannot write the ledger directly; the time can never change" \
  "$(as $REC "$(CASH $B $(owed $B))" >/dev/null; q "select (abs(extract(epoch from now() - recorded_at)) < 5)::text from club_ledger where booking_id = '$B'") $(as $OWN "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, recorded_at, request_id) values ('$CED', '$B', 'payment', 'cash', 1, '$OWN', now() - interval '3 days', gen_random_uuid())" | cut -c1-31) $(q "update club_ledger set recorded_at = recorded_at - interval '1 day' where booking_id = '$B'")" \
  "true ERR permission denied for table ERR ledger_append_only"

echo "== E2 refunds are the owner's"
B=$(walkin $SQ $(day 68) 10:00 11:00); OW=$(owed $B); as $REC "$(CASH $B $OW)" >/dev/null; as $MAN "select club_cancel_booking('$B', true)" >/dev/null
REF="select owner_money_entry('$B', 'refund', $OW, 'card', 'refund at the club', gen_random_uuid(), null)"
chk "E2 a refund owed back: the receptionist and the manager are refused (forbidden); the owner records it" \
  "$(as $REC "$REF") $(as $MAN "$REF") $(as $OWN "$REF is not null")" "ERR forbidden ERR forbidden t"

echo "== E3 a checked-in booking"
LATE=$(q "select (now() at time zone 'Asia/Beirut')::time < time '21:00'")
noon_move
if [ "$LATE" = t ]; then
  D=$(day 0); B=$(appb $P1 $T2 $D 22:00 23:00); as $REC "select mark_arrived('$B')" >/dev/null
  chk "E3a the player cannot cancel it (arrived_cancel_needs_reason), though it has not started; still confirmed" \
    "$(as $P1 "select cancel_booking('$B', false)") $(q "select status from bookings where id = '$B'")" "ERR arrived_cancel_needs_reason confirmed"
  chk "E3b nor the desk's ordinary cancellation (club or player cause)" \
    "$(as $MAN "select club_cancel_booking('$B', true)") $(as $REC "select club_cancel_booking('$B', false)")" "ERR arrived_cancel_needs_reason ERR arrived_cancel_needs_reason"
  OW=$(owed $B); as $REC "select open_cash_session('$CED', 0)" >/dev/null 2>&1; as $REC "$(CASH $B $OW)" >/dev/null
  RQ=$(q "select gen_random_uuid()")
  chk "E3c the exceptional cancellation: a receptionist is refused (forbidden); a manager without a listed reason: bad_cancel_reason" \
    "$(as $REC "select club_cancel_after_arrival('$B', 'court_unusable', gen_random_uuid())") $(as $MAN "select club_cancel_after_arrival('$B', 'changed my mind', gen_random_uuid())")" "ERR forbidden ERR bad_cancel_reason"
  chk "E3d with a reason: cancelled by the club, nothing owed, the payment owed back (the owner refunds it: E2); recorded (who, reason, money before); the same request again: replayed" \
    "$(as $MAN "select (club_cancel_after_arrival('$B', 'court_unusable', '$RQ')->>'refund_due_cents')") $(q "select status || ' ' || cancelled_cause from bookings where id = '$B'") $(q "select outstanding_cents || '/' || refund_due_cents from booking_money('$B')") $(q "select count(*) from booking_desk_events where booking_id = '$B' and kind = 'cancelled_after_arrival' and by_profile = '$MAN' and reason = 'court_unusable' and (money->>'paid_cents')::bigint = $OW") $(as $MAN "select (club_cancel_after_arrival('$B', 'court_unusable', '$RQ')->>'replayed')")" \
    "$OW cancelled club 0/$OW 1 true"
  B2=$(appb $P1 $SQ $D 22:00 23:00)
  chk "E3e not checked in: not_arrived (the ordinary cancellation applies)" "$(as $MAN "select club_cancel_after_arrival('$B2', 'weather', gen_random_uuid())")" "ERR not_arrived"
  as $REC "select mark_arrived('$B2')" >/dev/null
  q "insert into account_deletions (subject_id, requested_via, status) values ('$P1', 'web', 'closing')" >/dev/null
  chk "E3f an account closure still cancels the player's checked-in booking ahead (its own authority: account_deleted)" \
    "$(q "select (delete_account_data('$P1') is not null)::text") $(q "select status || ' ' || cancelled_cause from bookings where id = '$B2'")" "true cancelled account_deleted"
  B3=$(appb $P2 $SQ $D 21:00 22:00); as $REC "select mark_arrived('$B3')" >/dev/null; OW=$(owed $B3)
  chk "E3r1 a payment first; the exceptional cancellation waits, then owes back what was paid" \
    "$(LS $REC "$(CASH $B3 $OW)" $MAN "select club_cancel_after_arrival('$B3', 'weather', gen_random_uuid())::text" | J) $(q "select refund_due_cents from booking_money('$B3')")" "True ok ok $OW"
  B4=$(appb $P2 $T2 $D 21:00 22:00); as $REC "select mark_arrived('$B4')" >/dev/null; P=$(CASH $B4 $(owed $B4))
  chk "E3r2 the exceptional cancellation first; the payment waits, then is refused; nothing paid, nothing owed" \
    "$(LS $MAN "select club_cancel_after_arrival('$B4', 'weather', gen_random_uuid())::text" $REC "$P" | J | cut -d' ' -f1,2,3) $(q "select paid_cents || '/' || outstanding_cents from booking_money('$B4')")" "True ok ERR 0/0"
  # review of #441 (12 Dec): replay only after the locks and the CURRENT role; the same request id only for the same act
  MAN2=c9000000-0000-4000-8000-00000000a0d3
  q "insert into auth.users (id, email) values ('$MAN2', 'man2.dec@club090.test'); insert into club_staff (club_id, profile_id, role) values ('$CED', '$MAN2', 'manager')" >/dev/null
  P3=$(q "select id from profiles where id::text like 'c9000000-%' and id not in (select profile_id from club_staff) and not ('admin' = any(roles)) and id not in ('$P1', '$P2') order by id limit 1")
  B5=$(appb $P3 c9000000-0000-4000-8000-00000000d103 $D 22:00 23:00); as $REC "select mark_arrived('$B5')" >/dev/null
  B6=$(appb $P3 c9000000-0000-4000-8000-00000000d104 $D 22:00 23:00); as $REC "select mark_arrived('$B6')" >/dev/null
  RQ5=$(q "select gen_random_uuid()"); C5="select club_cancel_after_arrival('$B5', 'weather', '$RQ5')->>'replayed'"
  chk "E3g two identical requests at once (same manager, same request id): the second waits on the booking, then replays; one event, cancelled once" \
    "$(LS $MAN2 "$C5" $MAN2 "$C5" | python3 -c 'import sys,json; d=json.load(sys.stdin); print(d["waited"], d["a"].get("value"), d["b"].get("value"))') $(q "select count(*) from booking_desk_events where request_id = '$RQ5'") $(q "select status from bookings where id = '$B5'")" \
    "True false true 1 cancelled"
  chk "E3h the request id reused for another act: by the owner, with another reason, or on another booking → request_conflict; the other booking untouched" \
    "$(as $OWN "select club_cancel_after_arrival('$B5', 'weather', '$RQ5')") $(as $MAN2 "select club_cancel_after_arrival('$B5', 'court_unusable', '$RQ5')") $(as $MAN2 "select club_cancel_after_arrival('$B6', 'weather', '$RQ5')") $(q "select status from bookings where id = '$B6'")" \
    "ERR request_conflict ERR request_conflict ERR request_conflict confirmed"
  chk "E3i a receptionist replaying the manager's request id gets forbidden, never the replay" "$(as $REC "$C5")" "ERR forbidden"
  q "update club_staff set role = 'receptionist' where club_id = '$CED' and profile_id = '$MAN2'" >/dev/null; DEMOTED=$(as $MAN2 "$C5")
  q "delete from club_staff where club_id = '$CED' and profile_id = '$MAN2'" >/dev/null; REMOVED=$(as $MAN2 "$C5")
  chk "E3j the same manager after losing the role: demoted → forbidden; removed from the club → not_found (no replay either way)" "$DEMOTED $REMOVED" "ERR forbidden ERR not_found"
  RQ6=$(q "select gen_random_uuid()"); C6="select club_cancel_after_arrival('$B6', 'court_unusable', '$RQ6')"
  FIRST=$(as $MAN "$C6->>'refund_due_cents'"); M1=$(q "select to_jsonb(m)::text from booking_money('$B6') m")
  chk "E3k a lost response retried with the same request id: replayed, the same refund due, one event, money unchanged by the retry" \
    "$(as $MAN "$C6->>'replayed'") $(as $MAN "$C6->>'refund_due_cents'") $(q "select count(*) from booking_desk_events where request_id = '$RQ6'") $([ "$(q "select to_jsonb(m)::text from booking_money('$B6') m")" = "$M1" ] && echo same || echo changed)" \
    "true $FIRST 1 same"
else echo "NOT RUN E3 (the Beirut clock is past 21:00: no booking of today left ahead; rerun before 21:00)"; fi
noon_back

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "DECISIONS 12 DEC: PASS" || echo "DECISIONS 12 DEC: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
