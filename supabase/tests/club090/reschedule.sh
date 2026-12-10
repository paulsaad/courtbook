#!/usr/bin/env bash
# Draft 0149: staff-proposed rescheduling, accepted by the player. Deterministic: its own app bookings on Squash and
# Tennis 2, 40 to 50 days ahead; races with the second call proven waiting on a lock. Scratch copy. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/reschedule.sh        (SRC=<built db>)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_res_t
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^DETAIL' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; REC=c9000000-0000-4000-8000-00000000a003; OWN=c9000000-0000-4000-8000-00000000a001
OTH=c9000000-0000-4000-8000-00000000a004; SQ=c9000000-0000-4000-8000-00000000d107; T2=c9000000-0000-4000-8000-00000000d106
read -r P1 P2 <<< "$(q "select string_agg(id::text, ' ') from (select id from profiles where id::text like 'c9000000-%' and id not in (select profile_id from club_staff) order by id limit 2) x")"
day() { q "select ((now() at time zone 'Asia/Beirut')::date + $1)::text"; }
at() { echo "$1 $2:00+02"; }
q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id in ('$SQ', '$T2') and status in ('confirmed', 'pending')
     and start_at >= (now() at time zone 'Asia/Beirut')::date + 40 and start_at < (now() at time zone 'Asia/Beirut')::date + 51" >/dev/null
appb() {  # player court day from to → an app booking (no online payment: the club is at the desk)
  q "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd, created_by)
     values ('$CED', '$2', '$1', '$(at $3 $4)', '$(at $3 $5)', 'confirmed', 'app', quote_price('$2', '$(at $3 $4)', '$(at $3 $5)'), 0, '$1') returning id" | head -1; }
where() { q "select k.name || ' ' || to_char(b.start_at at time zone 'Asia/Beirut', 'HH24:MI') || '-' || to_char(b.end_at at time zone 'Asia/Beirut', 'HH24:MI') || ' ' || b.price_usd || ' ' || b.status
              from bookings b join courts k on k.id = b.court_id where b.id = '$1'"; }
propose() {  # who booking court day from to [minutes] [request]
  local price seen; price=$(as $1 "select (quote_move('$2', '$3', '$(at $4 $5)', '$(at $4 $6)')->>'new')")
  case "$price" in ERR*) echo "$price"; return;; esac
  seen=$(q "select quote_literal(court_id) || ', ' || quote_literal(start_at) || ', ' || quote_literal(end_at) from bookings where id = '$2'")
  as $1 "select propose_reschedule('$2', '$3', '$(at $4 $5)', '$(at $4 $6)', $price, $seen, ${7:-null}, '${8:-$(q "select gen_random_uuid()")}')"; }
accept() { as $1 "select accept_reschedule('$2')::text"; }
st() { echo "$1" | python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); print(d["status"] + ("/" + d["reason"] if d.get("reason") else ""))' 2>/dev/null || echo "$1"; }
overlaps() { q "select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period
                 where a.court_id in ('$SQ', '$T2') and a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending')"; }

echo "== propose, see, accept, decline, withdraw"
D=$(day 40); B=$(appb $P1 $SQ $D 18:00 19:00); W0=$(where $B)
X=$(propose $REC $B $T2 $D 20:00 21:00)
chk "R1 the desk proposes Tennis 2 at 20:00: the proposal is open; the booking is unchanged (still valid)" "$(as $P1 "select status from my_reschedule_proposals() where proposal_id = '$X'") $(where $B)" "open $W0"
chk "R2 only the booking's player sees it; another player sees nothing and cannot accept it" \
  "$(as $P2 "select count(*) from my_reschedule_proposals() where proposal_id = '$X'") $(as $P2 "select accept_reschedule('$X')")" "0 ERR not_found"
chk "R2b staff of another club cannot propose; a second open proposal for the same booking: proposal_open" \
  "$(propose $OTH $B $T2 $D 21:00 22:00) / $(propose $REC $B $T2 $D 21:00 22:00)" "ERR forbidden / ERR proposal_open"
chk "R3 the player accepts: the booking moves (same booking, new court, time and price), the proposal is accepted" \
  "$(st "$(accept $P1 $X)") $(where $B | cut -d' ' -f1-3) $(as $REC "select status from desk_reschedule_proposals('$CED') where proposal_id = '$X'")" "accepted Tennis 2 20:00-21:00 accepted"
chk "R3b accepting again: the first answer (replayed), no second move" "$(accept $P1 $X | python3 -c 'import sys,json;print(json.loads(sys.stdin.read())["replayed"])')" "True"
B=$(appb $P1 $SQ $D 10:00 11:00); W0=$(where $B); X=$(propose $REC $B $SQ $D 12:00 13:00)
chk "R4 the player declines: declined, the booking unchanged" "$(as $P1 "select decline_reschedule('$X')") $(where $B)" "declined $W0"
X=$(propose $REC $B $SQ $D 12:00 13:00)
chk "R4b the desk withdraws an open proposal: withdrawn; the player can then not accept it" "$(as $REC "select withdraw_reschedule('$X')") $(st "$(accept $P1 $X)") $(where $B)" "withdrawn withdrawn $W0"

echo "== expiry, stale state, competing reservations"
D=$(day 41); B=$(appb $P1 $SQ $D 18:00 19:00); W0=$(where $B); X=$(propose $REC $B $T2 $D 18:00 19:00 30)
chk "R5 a proposal valid 30 minutes expires at the earliest of that, the booking's start and the proposed start" \
  "$(q "select (abs(extract(epoch from (expires_at - (proposed_at + interval '30 minutes')))) < 2)::text from booking_proposals where id = '$X'")" "true"
q "update booking_proposals set expires_at = now() - interval '1 second' where id = '$X'" >/dev/null
chk "R5b past its time: the player sees it expired; accepting: expired; the booking unchanged" \
  "$(as $P1 "select status from my_reschedule_proposals() where proposal_id = '$X'") $(st "$(accept $P1 $X)") $(where $B)" "expired expired/expired $W0"
X=$(propose $REC $B $T2 $D 19:00 21:00)                                # a longer slot: priced at the club's price
q "update price_rules set price_usd = price_usd + 5 where club_id = '$CED'" >/dev/null 2>&1 || as $OWN "select set_club_base_prices('$CED', 99, '[]'::jsonb, false)" >/dev/null
chk "R6 the club's prices changed after the proposal: price_changed (failed); the booking unchanged" "$(st "$(accept $P1 $X)") $(where $B)" "failed/price_changed $W0"
q "update price_rules set price_usd = price_usd - 5 where club_id = '$CED'" >/dev/null 2>&1
X=$(propose $REC $B $T2 $D 21:00 22:00)
as $REC "select staff_book('$CED', '$T2', '$(at $D 21:00)', '$(at $D 22:00)', 'Walk-in took it', null)" >/dev/null
chk "R7 someone booked the proposed time meanwhile: slot_taken (failed); the original booking stays valid" "$(st "$(accept $P1 $X)") $(where $B)" "failed/slot_taken $W0"
X=$(propose $REC $B $T2 $D 22:00 23:00)
as $REC "select move_booking_priced('$B', '$SQ', '$(at $D 17:00)', '$(at $D 18:00)', quote_price('$SQ', '$(at $D 17:00)', '$(at $D 18:00)'), '$SQ', '$(at $D 18:00)', '$(at $D 19:00)')" >/dev/null
chk "R8 the desk moved the booking after proposing: booking_changed (failed); the booking stays where the desk put it" \
  "$(st "$(accept $P1 $X)") $(where $B | cut -d' ' -f1-2)" "failed/booking_changed Squash 17:00-18:00"
X=$(propose $REC $B $T2 $D 22:00 23:00); as $REC "select club_cancel_booking('$B')" >/dev/null
chk "R9 the booking was cancelled meanwhile: not_confirmed (failed); still cancelled" "$(st "$(accept $P1 $X)") $(where $B | awk '{print $NF}')" "failed/not_confirmed cancelled"

echo "== races (the second call proven waiting on a lock)"
race() {  # sql-A (held 1.5 s inside its transaction) then sql-B as $3; prints B's answer
  ( $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "begin" -c "$2" -c "select pg_sleep(1.5)" -c "commit" > /tmp/res_a.out 2>&1 ) &
  for i in $(seq 1 60); do [ "$(q "select count(*) from pg_stat_activity where query like '%pg_sleep(1.5)%' and state = 'active'")" -ge 1 ] && break; sleep 0.05; done
  local w=0; ( sleep 0.4; q "select count(*) from pg_stat_activity where wait_event_type = 'Lock' and query not like '%pg_stat_activity%'" > /tmp/res_wait.out ) &
  as $3 "$4"; wait; }
D=$(day 42); B=$(appb $P1 $SQ $D 18:00 19:00); X=$(propose $REC $B $T2 $D 18:00 19:00)
b_ans=$(race $P1 "select accept_reschedule('$X')" $REC "select staff_book('$CED', '$T2', '$(at $D 18:00)', '$(at $D 19:00)', 'Racer', null)")
chk "R10 acceptance first, a walk-in for the same time sent meanwhile: it waits, then is refused (slot_taken); the move stands; no overlap" \
  "$b_ans $(cat /tmp/res_wait.out) $(where $B | cut -d' ' -f1-3) $(overlaps)" "ERR slot_taken 1 Tennis 2 18:00-19:00 0"
D=$(day 43); B=$(appb $P1 $SQ $D 18:00 19:00); W0=$(where $B); X=$(propose $REC $B $T2 $D 18:00 19:00)
b_ans=$(race $REC "select staff_book('$CED', '$T2', '$(at $D 18:00)', '$(at $D 19:00)', 'Racer', null)" $P1 "select accept_reschedule('$X')::text")
chk "R10b the walk-in first, the acceptance meanwhile: it waits, then fails slot_taken; the original booking stays; no overlap" \
  "$(st "$b_ans") $(cat /tmp/res_wait.out) $(where $B) $(overlaps)" "failed/slot_taken 1 $W0 0"
D=$(day 44); B1=$(appb $P1 $SQ $D 18:00 19:00); B2=$(appb $P2 $SQ $D 20:00 21:00)
X1=$(propose $REC $B1 $T2 $D 19:00 20:00); X2=$(propose $REC $B2 $T2 $D 19:00 20:00)
b_ans=$(race $P1 "select accept_reschedule('$X1')" $P2 "select accept_reschedule('$X2')::text")
chk "R11 two proposals for one time, both accepted at once: the first wins, the second waits, then fails slot_taken; no overlap" \
  "$(where $B1 | cut -d' ' -f1-3) $(st "$b_ans") $(where $B2 | cut -d' ' -f1-2) $(overlaps)" "Tennis 2 19:00-20:00 failed/slot_taken Squash 20:00-21:00 0"

echo "== the rest"
D=$(day 45); B=$(appb $P1 $SQ $D 18:00 19:00); R=$(q "select gen_random_uuid()")
X=$(propose $REC $B $T2 $D 18:00 19:00 null $R)
chk "R12 the same proposal request again: the same proposal (idempotent)" "$(propose $REC $B $T2 $D 18:00 19:00 null $R)" "$X"
W=$(as $REC "select staff_book('$CED', '$SQ', '$(at $D 20:00)', '$(at $D 21:00)', 'Walk-in', null)")
chk "R13 a walk-in has no player to ask: not_player_booking (the desk moves it directly)" "$(propose $REC $W $T2 $D 20:00 21:00)" "ERR not_player_booking"
chk "R14 the table itself is closed to players and staff (functions only); anon has no function" \
  "$(as $P1 "select count(*) from booking_proposals") $(as $REC "select count(*) from booking_proposals") $($PSQL -X -q -At -d $T -c "set role anon" -c "select accept_reschedule('$X')" 2>&1 | sed 's/^.*ERROR:  /ERR /' | head -1)" \
  "ERR permission denied for table booking_proposals ERR permission denied for table booking_proposals ERR permission denied for function accept_reschedule"
chk "R15 the ledger was never written by a proposal or an acceptance" "$(q "select count(*) from club_ledger where booking_id in (select booking_id from booking_proposals)")" "0"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "RESCHEDULE: PASS" || echo "RESCHEDULE: FAIL"
[ $fails = 0 ]
