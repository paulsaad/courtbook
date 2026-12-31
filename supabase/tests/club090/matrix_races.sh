#!/usr/bin/env bash
# Campaign IV, WS7: the concurrency pairs not already covered by money_races, hours_races, perm_races, contention,
# setup_races, reschedule and privacy_races (docs/club/090/QUALIFICATION-CAMPAIGN-IV.md maps every pair to its suite).
# Two real sessions per pair; where the second must wait, it is PROVEN waiting on a lock before the first commits
# (lib/lockstep.mjs). Each pair on its own booking and slot (cleared first): 60–68 days ahead for desk-only pairs, 8–13
# days ahead where a player reserves (the club's 14-day window), today for the check-in. Scratch copy of
# club090. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/matrix_races.sh
#   X1 collect vs collect · X2 collect vs void · X3 void vs refund · X4 cancel vs collect · X5 cancel vs check-in
#   X6 cancel vs reschedule acceptance · X7 move vs reservation · X8 reservation vs block · X9 reservation vs walk-in
#   X10 unpublication vs reservation · X11 void vs void · X12 open vs open (two tabs)
# After every pair: no two live bookings overlap on a court, and every booking's money adds up (booking_money: paid −
# refunded − waived ± adjusted against the price; never more refunded than paid, never a negative refund due).
#   CONTROL=nolock  record_reception_payment without its booking lock (FOR UPDATE) → X1 must FAIL (collected twice)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_matrix
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
[ "${CONTROL:-}" = nolock ] && mutate_fn $T 'record_reception_payment(uuid,bigint,text,uuid,bigint,integer)' 'perform 1 from bookings where id = p_booking for update;' 'perform 1;'
mutation_required
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1 | sed 's/^.*ERROR:  /ERR /' | cut -c1-80; }
LS() { sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$@"; }
# waited, A's answer, B's answer (an error as ERR <code>; a value as "ok")
J() { python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); f=lambda r: "ok" if r["ok"] else "ERR " + r["error"].split(":")[0].split(" ")[0]; print(d["waited"], f(d["a"]), f(d["b"]))'; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002
REC=c9000000-0000-4000-8000-00000000a003; ADM=c9000000-0000-4000-8000-00000000a005
SQ=c9000000-0000-4000-8000-00000000d107; T2=c9000000-0000-4000-8000-00000000d106
read -r P1 P2 <<< "$(q "select string_agg(id::text, ' ') from (select id from profiles where id::text like 'c9000000-%' and id not in (select profile_id from club_staff) order by id limit 2) x")"
q "update profiles set rules_accepted_at = coalesce(rules_accepted_at, now()) where id in ('$P1', '$P2')" >/dev/null 2>&1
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
q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id in ('$SQ', '$T2') and status in ('confirmed', 'pending')
     and start_at >= (now() at time zone 'Asia/Beirut')::date + 59 and start_at < (now() at time zone 'Asia/Beirut')::date + 92" >/dev/null
clear() {  # court day from to: nothing live there before a pair (other suites' and the seed's rows on that slot cancelled)
  q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id = '$1' and status in ('confirmed', 'pending') and period && tstzrange('$(at $2 $3)', '$(at $2 $4)');
     delete from blocks where court_id = '$1' and period && tstzrange('$(at $2 $3)', '$(at $2 $4)')" >/dev/null; }
walkin() {  # court day from to → a desk walk-in (the receptionist's own path), its id
  clear $1 $2 $3 $4; as $REC "select staff_book('$CED', '$1', '$(at $2 $3)', '$(at $2 $4)', 'X walk-in', null)"; }
appb() {  # player court day from to → an app booking (pay at the desk)
  q "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd, created_by)
     values ('$CED', '$2', '$1', '$(at $3 $4)', '$(at $3 $5)', 'confirmed', 'app', quote_price('$2', '$(at $3 $4)', '$(at $3 $5)'), 0, '$1') returning id" | head -1; }
owed() { q "select outstanding_cents from booking_money('$1')"; }
rev() { q "select count(*) from club_ledger where booking_id = '$1'"; }
PAY() { echo "select record_reception_payment('$1', $2, 'card', gen_random_uuid(), $(owed $1), $(rev $1))::text"; }   # what the screen showed
RESERVE() { echo "select reserve_quoted('$2', '$(at $3 $4)', '$(at $3 $5)', gen_random_uuid(), booking_quote('$2', '$(at $3 $4)', '$(at $3 $5)'))::text"; }
SANE() {  # the invariants after every pair: no overlap on these courts; every booking's money adds up
  q "select (select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period
             where a.court_id in ('$SQ', '$T2') and a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending'))
         + (select count(*) from bookings b, booking_money(b.id) m where b.club_id = '$CED' and b.start_at >= now() - interval '1 day'
             and (m.refunded_cents > m.paid_cents or m.refund_due_cents < 0 or m.outstanding_cents < 0))"; }

echo "== X1 collect vs collect (two members, the same amount owed, each from what their screen showed)"
D=$(day 60); B=$(walkin $SQ $D 10:00 11:00); OW=$(owed $B)
chk "X1 the second waits, then is refused (payment_changed_elsewhere): paid once, nothing owed, one ledger row" \
  "$(LS $REC "$(PAY $B $OW)" $MAN "$(PAY $B $OW)" | J) $(q "select paid_cents = $OW and outstanding_cents = 0 from booking_money('$B')") $(rev $B) $(SANE)" "True ok ERR payment_changed_elsewhere t 1 0"

echo "== X2 collect vs void"
D=$(day 61); B=$(walkin $SQ $D 10:00 11:00); OW=$(owed $B); as $REC "$(PAY $B 1000)" >/dev/null; E=$(q "select max(id) from club_ledger where booking_id = '$B'")
VOID="select void_reception_payment($E, 'typed the wrong amount', gen_random_uuid())::text"
chk "X2a the second payment first; the void waits, then voids the first; owed = price − the second payment" \
  "$(LS $REC "$(PAY $B $((OW - 1000)))" $REC "$VOID" | J) $(q "select outstanding_cents from booking_money('$B')") $(SANE)" "True ok ok 1000 0"
D=$(day 62); B=$(walkin $SQ $D 10:00 11:00); OW=$(owed $B); as $REC "$(PAY $B 1000)" >/dev/null; E=$(q "select max(id) from club_ledger where booking_id = '$B'")
VOID="select void_reception_payment($E, 'typed the wrong amount', gen_random_uuid())::text"; PAY2=$(PAY $B $((OW - 1000)))
chk "X2b the void first; the payment (built from the screen before the void) waits, then is refused (payment_changed_elsewhere); owed = price" \
  "$(LS $REC "$VOID" $REC "$PAY2" | J) $(q "select outstanding_cents = $OW from booking_money('$B')") $(SANE)" "True ok ERR payment_changed_elsewhere t 0"

echo "== X3 void vs refund (paid, then cancelled by the club: the payment is owed back)"
mk3() { local d; d=$(day $1); B=$(walkin $SQ $d 10:00 11:00); OW=$(owed $B); as $REC "$(PAY $B $OW)" >/dev/null
  E=$(q "select max(id) from club_ledger where booking_id = '$B'"); as $MAN "select club_cancel_booking('$B', true)" >/dev/null; }
mk3 63
REF="select owner_money_entry('$B', 'refund', $OW, 'card', 'refund at the club', gen_random_uuid(), null)::text"
VOID="select void_reception_payment($E, 'typed the wrong amount', gen_random_uuid())::text"
chk "X3a the void first; the refund waits, then is refused (more_than_refund_due): nothing paid, nothing refunded" \
  "$(LS $REC "$VOID" $OWN "$REF" | J) $(q "select paid_cents || '/' || refunded_cents || '/' || refund_due_cents from booking_money('$B')") $(SANE)" "True ok ERR more_than_refund_due 0/0/0 0"
mk3 64
REF="select owner_money_entry('$B', 'refund', $OW, 'card', 'refund at the club', gen_random_uuid(), null)::text"
VOID="select void_reception_payment($E, 'typed the wrong amount', gen_random_uuid())::text"
chk "X3b the refund first; the void waits, then is refused (refunded_ask_owner): paid and refunded once, nothing due" \
  "$(LS $OWN "$REF" $REC "$VOID" | J) $(q "select (paid_cents = $OW and refunded_cents = $OW and refund_due_cents = 0)::text from booking_money('$B')") $(SANE)" "True ok ERR refunded_ask_owner true 0"

echo "== X4 cancel vs collect"
D=$(day 65); B=$(walkin $SQ $D 10:00 11:00); OW=$(owed $B); PB=$(PAY $B $OW)
R=$(LS $MAN "select club_cancel_booking('$B', true)::text" $REC "$PB" | J)
chk "X4a the club's cancellation first; the payment waits, then is refused; nothing owed, nothing paid" \
  "$(echo $R | cut -d' ' -f1,2) $(echo $R | cut -d' ' -f3) $(q "select paid_cents || '/' || outstanding_cents from booking_money('$B')") $(SANE)" "True ok ERR 0/0 0"
echo "     (X4a's refusal: $(echo $R | cut -d' ' -f4-))"
D=$(day 66); B=$(walkin $SQ $D 10:00 11:00); OW=$(owed $B)
chk "X4b the payment first; the cancellation waits, then cancels; the whole payment is owed back" \
  "$(LS $REC "$(PAY $B $OW)" $MAN "select club_cancel_booking('$B', true)::text" | J) $(q "select (status = 'cancelled' and refund_due_cents = $OW)::text from booking_money('$B')") $(SANE)" "True ok ok true 0"

echo "== X5 cancel vs check-in (a booking of today)"
LATE=$(q "select (now() at time zone 'Asia/Beirut')::time < time '20:30'")
noon_move
if [ "$LATE" = t ]; then
  D=$(day 0); B=$(walkin $SQ $D 22:00 23:00)
  chk "X5a the cancellation first; the check-in waits, then is refused (not_confirmed)" \
    "$(LS $MAN "select club_cancel_booking('$B', true)::text" $REC "select mark_arrived('$B')::text" | J) $(SANE)" "True ok ERR not_confirmed 0"
  D=$(day 0); B=$(walkin $SQ $D 21:00 22:00)
  R=$(LS $REC "select mark_arrived('$B')::text" $MAN "select club_cancel_booking('$B', true)::text" | J)
  chk "X5b the check-in first; the cancellation waits, then answers on the arrived booking (recorded below); the state is one of the two, never both" \
    "$(echo $R | cut -d' ' -f1,2) $(q "select case when status = 'cancelled' then 'cancelled' when arrived_at is not null then 'arrived' end from bookings where id = '$B'") $(SANE)" \
    "True ok $( [ "$(echo $R | cut -d' ' -f3)" = ok ] && echo cancelled || echo arrived) 0"
  echo "     (X5b's cancellation answered: $(echo $R | cut -d' ' -f3-))"
else echo "NOT RUN X5 (the Beirut clock is past 20:30: no booking of today left ahead to check in; rerun before 20:30)"; fi
noon_back

echo "== X6 cancel vs reschedule acceptance"
x6() {
  local d; d=$(day $1); clear $SQ $d 10:00 11:00; B=$(appb $P1 $SQ $d 10:00 11:00)
  local price seen; price=$(as $REC "select (quote_move('$B', '$T2', '$(at $d 12:00)', '$(at $d 13:00)')->>'new')")
  seen=$(q "select quote_literal(court_id) || ', ' || quote_literal(start_at) || ', ' || quote_literal(end_at) from bookings where id = '$B'")
  clear $T2 $d 12:00 13:00
  X=$(as $REC "select propose_reschedule('$B', '$T2', '$(at $d 12:00)', '$(at $d 13:00)', $price, $seen, null, gen_random_uuid())"); }
x6 67
chk "X6a the acceptance first; the club's cancellation waits, then cancels the MOVED booking (Tennis 2 12:00); nothing left at either time" \
  "$(LS $P1 "select accept_reschedule('$X')::text" $MAN "select club_cancel_booking('$B', true)::text" | J) $(q "select status || ' ' || to_char(start_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$B'") $(SANE)" "True ok ok cancelled 12:00 0"
x6 68
R=$(LS $MAN "select club_cancel_booking('$B', true)::text" $P1 "select accept_reschedule('$X')::text" | J)
chk "X6b the cancellation first; the acceptance waits, then fails (not_confirmed); the booking stays cancelled where it was" \
  "$(echo $R | cut -d' ' -f1,2) $(as $P1 "select status from my_reschedule_proposals() where proposal_id = '$X'") $(q "select status || ' ' || to_char(start_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$B'") $(SANE)" "True ok failed cancelled 10:00 0"
echo "     (X6b's acceptance answered: $(echo $R | cut -d' ' -f3-))"

echo "== X7 move vs reservation (the same free slot)"
x7() { local d; d=$(day $1); B=$(walkin $T2 $d 10:00 11:00); clear $SQ $d 15:00 16:00
  MP=$(q "select (move_price_plan(b, '$SQ', '$(at $d 15:00)', '$(at $d 16:00)')).new_price from bookings b where b.id = '$B'")
  SE=$(q "select start_at || '|' || end_at from bookings where id = '$B'")
  MV="select (move_booking_priced('$B', '$SQ', '$(at $d 15:00)', '$(at $d 16:00)', $MP, '$T2', '${SE%|*}', '${SE#*|}') is not null)::text"; D7=$d; }
x7 8
chk "X7a the move first; the player's reservation waits, then is refused (slot_taken); one booking in the slot" \
  "$(LS $REC "$MV" $P2 "$(RESERVE $P2 $SQ $D7 15:00 16:00)" | J) $(q "select count(*) from bookings where court_id = '$SQ' and start_at = '$(at $D7 15:00)' and status = 'confirmed'") $(SANE)" "True ok ERR slot_taken 1 0"
x7 9
R=$(LS $P2 "$(RESERVE $P2 $SQ $D7 15:00 16:00)" $REC "$MV" | J)
chk "X7b the reservation first; the move waits, then is refused; the walk-in stays where it was; one booking in the slot" \
  "$(echo $R | cut -d' ' -f1,2,3) $(q "select to_char(start_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$B'") $(q "select count(*) from bookings where court_id = '$SQ' and start_at = '$(at $D7 15:00)' and status = 'confirmed'") $(SANE)" "True ok ERR 10:00 1 0"

echo "== X8 reservation vs block (the same slot)"
D=$(day 10); clear $SQ $D 17:00 18:00; BLK="select staff_block('$CED', '$SQ', '$(at $D 17:00)', '$(at $D 18:00)', 'X block')::text"
chk "X8a the reservation first; the block waits, then is refused (the slot is booked); the booking stands" \
  "$(LS $P1 "$(RESERVE $P1 $SQ $D 17:00 18:00)" $MAN "$BLK" | J | cut -d' ' -f1,2,3) $(q "select count(*) from blocks where court_id = '$SQ' and start_at = '$(at $D 17:00)'")$(q "select count(*) from bookings where court_id = '$SQ' and start_at = '$(at $D 17:00)' and status = 'confirmed'") $(SANE)" "True ok ERR 01 0"
D=$(day 11); clear $SQ $D 17:00 18:00; BLK="select staff_block('$CED', '$SQ', '$(at $D 17:00)', '$(at $D 18:00)', 'X block')::text"
chk "X8b the block first; the reservation waits, then is refused; no booking in the blocked slot" \
  "$(LS $MAN "$BLK" $P1 "$(RESERVE $P1 $SQ $D 17:00 18:00)" | J | cut -d' ' -f1,2,3) $(q "select count(*) from bookings where court_id = '$SQ' and start_at = '$(at $D 17:00)' and status = 'confirmed'") $(SANE)" "True ok ERR 0 0"

echo "== X9 reservation vs walk-in (the same slot)"
D=$(day 12); clear $SQ $D 19:00 20:00; WK="select staff_book('$CED', '$SQ', '$(at $D 19:00)', '$(at $D 20:00)', 'X walk-in', null)::text"
chk "X9a the reservation first; the walk-in waits, then is refused (slot_taken)" "$(LS $P1 "$(RESERVE $P1 $SQ $D 19:00 20:00)" $REC "$WK" | J) $(SANE)" "True ok ERR slot_taken 0"
D=$(day 13); clear $SQ $D 19:00 20:00; WK="select staff_book('$CED', '$SQ', '$(at $D 19:00)', '$(at $D 20:00)', 'X walk-in', null)::text"
chk "X9b the walk-in first; the reservation waits, then is refused (slot_taken)" "$(LS $REC "$WK" $P1 "$(RESERVE $P1 $SQ $D 19:00 20:00)" | J) $(SANE)" "True ok ERR slot_taken 0"

echo "== X10 unpublication vs reservation"
D=$(day 12); clear $SQ $D 09:00 10:00; UNP="select admin_set_club_published('$CED', false, 'X10 hidden for the test')::text"
R=$(LS $ADM "$UNP" $P1 "$(RESERVE $P1 $SQ $D 09:00 10:00)" | J)
chk "X10a the unpublication first: the reservation does not get through once it commits (waited then refused, or refused at once); no booking" \
  "$(echo $R | cut -d' ' -f2,3 | cut -c1-6) $(q "select count(*) from bookings where court_id = '$SQ' and start_at = '$(at $D 09:00)' and status = 'confirmed'") $(SANE)" "ok ERR 0 0"
echo "     (X10a: waited=$(echo $R | cut -d' ' -f1); the reservation answered: $(echo $R | cut -d' ' -f3-))"
q "update clubs set active = true where id = '$CED'" >/dev/null
D=$(day 13); clear $SQ $D 09:00 10:00; R=$(LS $P1 "$(RESERVE $P1 $SQ $D 09:00 10:00)" $ADM "$UNP" | J)
chk "X10b the reservation first: it stands (it committed while the club was published); the club is then hidden" \
  "$(echo $R | cut -d' ' -f2) $(q "select count(*) from bookings where court_id = '$SQ' and start_at = '$(at $D 09:00)' and status = 'confirmed'") $(q "select active from clubs where id = '$CED'") $(SANE)" "ok 1 f 0"
echo "     (X10b: waited=$(echo $R | cut -d' ' -f1); the unpublication answered: $(echo $R | cut -d' ' -f3-))"
q "update clubs set active = true where id = '$CED'" >/dev/null   # published again for the pairs below

echo "== X11 void vs void (the same payment, two members, two requests)"
D=$(day 67); B=$(walkin $SQ $D 14:00 15:00); as $REC "$(PAY $B 1000)" >/dev/null; E=$(q "select max(id) from club_ledger where booking_id = '$B'")
chk "X11 the second void waits, then is refused (already_voided); one void (one_void_per_entry never reached)" \
  "$(LS $REC "select void_reception_payment($E, 'typed the wrong amount', gen_random_uuid())::text" $MAN "select void_reception_payment($E, 'typed the wrong amount', gen_random_uuid())::text" | J | cut -d' ' -f2,3) $(q "select count(*) from club_ledger where voids_id = $E") $(SANE)" "ok ERR 1 0"
echo "== X12 open vs open (one member, two tabs, one drawer)"
q "update cash_sessions set closed_at = now(), counted_cents = expected_cents, expected_cents = coalesce(expected_cents, float_cents) where opened_by = '$REC' and closed_at is null" >/dev/null
R=$(LS $REC "select open_cash_session('$CED', 2000)::text" $REC "select open_cash_session('$CED', 2000)::text" | J)
chk "X12 the second open is refused (session_already_open or the one_open_session index answered as such); one open drawer" \
  "$(echo $R | cut -d' ' -f2) $(q "select count(*) from cash_sessions where opened_by = '$REC' and closed_at is null")" "ok 1"
echo "     (X12: waited=$(echo $R | cut -d' ' -f1); the second open answered: $(echo $R | cut -d' ' -f3-))"

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "MATRIX RACES: PASS" || echo "MATRIX RACES: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
