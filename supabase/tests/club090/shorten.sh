#!/usr/bin/env bash
# Draft 0148: shortening a booking (no overlap, no money inconsistency, D-SH1: no automatic refund). Scratch copy of
# club090 (build.sh). Deterministic: its own bookings on Squash, 30 to 40 days ahead. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/club090/shorten.sh   (SRC=<built db>)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_short_t
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^DETAIL' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; REC=c9000000-0000-4000-8000-00000000a003; OWN=c9000000-0000-4000-8000-00000000a001
OTH=c9000000-0000-4000-8000-00000000a004; SQ=c9000000-0000-4000-8000-00000000d107
day() { q "select ((now() at time zone 'Asia/Beirut')::date + $1)::text"; }
at() { echo "$1 $2:00+02"; }
q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id = '$SQ' and status in ('confirmed', 'pending')
     and start_at >= (now() at time zone 'Asia/Beirut')::date + 30 and start_at < (now() at time zone 'Asia/Beirut')::date + 41" >/dev/null
walkin() { as $REC "select staff_book('$CED', '$SQ', '$(at $1 $2)', '$(at $1 $3)', 'Short test', null)"; }
price() { as $REC "select (quote_move('$1', '$SQ', '$(at $2 $3)', '$(at $2 $4)')->>'new')"; }
shorten() {  # who booking day new_start new_end [expected] [request]
  local exp=${6:-$(price $2 $3 $4 $5)} rq=${7:-$(q "select gen_random_uuid()")}
  local seen; seen=$(q "select quote_literal(start_at) || ', ' || quote_literal(end_at) from bookings where id = '$2'")
  as $1 "select shorten_booking('$2', '$(at $3 $4)', '$(at $3 $5)', $exp, $seen, '$rq')::text"; }
fig() { q "select booking_money_figures('$1')::text"; }
L0=$(q "select count(*) from club_ledger where club_id = '$CED'")

D=$(day 30); B=$(walkin $D 18:00 20:00); P2=$(q "select price_usd from bookings where id = '$B'")
P1=$(price $B $D 18:00 19:00)
chk "S1 setup: a 2-hour walk-in, and the price the desk is shown for 1 hour (lower)" "$(python3 -c "print($P1 < $P2)")" "True"
out=$(shorten $REC $B $D 18:00 19:00)
chk "S1b shortened to 18:00–19:00 (earlier end): times and price follow; amount owed = the new price; no ledger entry" \
  "$(q "select to_char(start_at at time zone 'Asia/Beirut', 'HH24:MI') || '-' || to_char(end_at at time zone 'Asia/Beirut', 'HH24:MI') || '|' || price_usd from bookings where id = '$B'")|$(q "select outstanding_cents from booking_money('$B')")|$(q "select count(*) from club_ledger where club_id = '$CED'")" \
  "18:00-19:00|$P1|$(python3 -c "print(round($P1*100))")|$L0"
chk "S1c the freed hour is bookable at once (19:00–20:00)" "$(walkin $D 19:00 20:00 | grep -c '^[0-9a-f-]\{36\}$')" "1"
chk "S1d the audit row: old and new times and prices, who, money before and after" \
  "$(q "select (old_price = $P2)::text || '|' || (new_price = $P1)::text || '|' || (by_profile = '$REC')::text || '|' || (money_before <> money_after)::text from booking_changes where booking_id = '$B'")" "true|true|true|true"

D=$(day 31); B=$(walkin $D 18:00 20:00)
chk "S2 a later start (19:00–20:00) works the same way" "$(shorten $REC $B $D 19:00 20:00 | python3 -c 'import sys,json;print(json.loads(sys.stdin.read())["replayed"])')" "False"
chk "S3 not shorter, outside the booking, or moved: not_shorter / outside_booking / outside_booking" \
  "$(shorten $REC $B $D 19:00 20:00 0) / $(shorten $REC $B $D 18:30 20:00 0) / $(shorten $REC $B $D 19:30 20:30 0)" "ERR not_shorter / ERR outside_booking / ERR outside_booking"
B3=$(walkin $D 21:00 22:30)
chk "S4 off the grid (15 minutes): refused by the slot rules" "$(shorten $REC $B3 $D 21:00 21:15 0)" "ERR bad_duration"
chk "S4b on the grid but below the club's minimum (30 of 60 minutes): refused bad_duration, nothing changed (11 Dec, Aux's SH4)" \
  "$(shorten $REC $B3 $D 21:00 21:30) $(q "select to_char(end_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$B3'")" "ERR bad_duration $(q "select to_char(end_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$B3'")"

echo "== money already collected (D-SH1: no automatic refund)"
D=$(day 32); B=$(walkin $D 18:00 20:00); P1=$(price $B $D 18:00 19:00)
OWE=$(q "select outstanding_cents from booking_money('$B')"); V=$(q "select count(*) from club_ledger where booking_id = '$B'")
as $REC "select open_cash_session('$CED', 0)" >/dev/null 2>&1
as $REC "select entry_id from record_reception_payment('$B', $OWE, 'card', gen_random_uuid(), $OWE, $V)" >/dev/null
F=$(fig $B)
chk "S5 paid in full for 2 hours, shortened to 1: refused collected_exceeds_new_price; nothing changed (times, price, money)" \
  "$(shorten $REC $B $D 18:00 19:00 $P1) $(q "select to_char(end_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$B'") $([ "$(fig $B)" = "$F" ] && echo same)" "ERR collected_exceeds_new_price 20:00 same"
B6=$(walkin $D 21:00 23:00); P6=$(price $B6 $D 21:00 22:00); V6=$(q "select count(*) from club_ledger where booking_id = '$B6'"); O6=$(q "select outstanding_cents from booking_money('$B6')")
as $REC "select entry_id from record_reception_payment('$B6', 1000, 'card', gen_random_uuid(), $O6, $V6)" >/dev/null
chk "S6 paid 1000, still at most the new price: shortened; still owed = new price − 1000" \
  "$(shorten $REC $B6 $D 21:00 22:00 $P6 | grep -c replayed) $(q "select outstanding_cents from booking_money('$B6')")" "1 $(python3 -c "print(round($P6*100) - 1000)")"

echo "== stale screens, prices, states, repeats, who"
D=$(day 33); B=$(walkin $D 18:00 20:00); P1=$(price $B $D 18:00 19:00)
seen_wrong=$(as $REC "select shorten_booking('$B', '$(at $D 18:00)', '$(at $D 19:00)', $P1, '$(at $D 17:00)', '$(at $D 20:00)', gen_random_uuid())")
chk "S7 the times on the desk's screen are not the booking's: booking_changed_elsewhere; another price: price_changed" \
  "$seen_wrong / $(shorten $REC $B $D 18:00 19:00 999)" "ERR booking_changed_elsewhere / ERR price_changed"
R=$(q "select gen_random_uuid()")
first=$(shorten $REC $B $D 18:00 19:00 $P1 $R)
chk "S8 the same request again: the first answer (replayed), one audit row; another change under it: request_conflict" \
  "$(as $REC "select (shorten_booking('$B', '$(at $D 18:00)', '$(at $D 19:00)', $P1, '$(at $D 18:00)', '$(at $D 19:00)', '$R')->>'replayed')") $(q "select count(*) from booking_changes where request_id = '$R'") $(as $REC "select shorten_booking('$B', '$(at $D 18:30)', '$(at $D 19:00)', 0, '$(at $D 18:00)', '$(at $D 19:00)', '$R')")" \
  "true 1 ERR request_conflict"
B9=$(walkin $D 21:00 23:00); as $REC "select club_cancel_booking('$B9')" >/dev/null
chk "S9 a cancelled booking: not_confirmed; staff of another club: forbidden" "$(shorten $REC $B9 $D 21:00 22:00 0) / $(shorten $OTH $B $D 18:00 18:30 0)" "ERR not_confirmed / ERR forbidden"
D=$(day 36); PL=$(q "select id from profiles where id::text like 'c9000000-%' and id not in (select profile_id from club_staff) limit 1")
APP=$(q "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd, created_by)
         values ('$CED', '$SQ', '$PL', '$(at $D 18:00)', '$(at $D 20:00)', 'confirmed', 'app', 60, 1, '$PL') returning id" | head -1)
# an online court payment exists only at a club that takes them: the club is switched for the insert, then back
q "update clubs set payment_mode = 'simulated' where id = '$CED'" >/dev/null
q "insert into payments (booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, currency, status, paid_at, kind)
   values ('$APP', '$PL', '$CED', 'simulated', 60, 1, 61, 'USD', 'paid', now(), 'court_and_fee')" >/dev/null
q "update clubs set payment_mode = 'at_desk' where id = '$CED'" >/dev/null
[ "$(q "select count(*) from payments where booking_id = '$APP'")" = 1 ] || echo "SETUP: S10 payment not created"
chk "S10 an app booking paid online (court and fee): paid_length_change; nothing changed" \
  "$(shorten $REC $APP $D 18:00 19:00 60) $(q "select to_char(end_at at time zone 'Asia/Beirut', 'HH24:MI') from bookings where id = '$APP'")" "ERR paid_length_change 20:00"

echo "== a shortening racing a new booking of the time it frees (never an overlap)"
D=$(day 34); B=$(walkin $D 18:00 20:00); P1=$(price $B $D 18:00 19:00); R=$(q "select gen_random_uuid()")
J=$(sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T \
     $REC "select shorten_booking('$B', '$(at $D 18:00)', '$(at $D 19:00)', $P1, '$(at $D 18:00)', '$(at $D 20:00)', '$R')::text" \
     $REC "select staff_book('$CED', '$SQ', '$(at $D 19:00)', '$(at $D 20:00)', 'Short test', null)")
chk "S11 a new booking of 19:00–20:00 sent while the shortening is uncommitted: it waits (court lock), then lands; no overlap" \
  "$(echo "$J" | python3 -c 'import sys,json; d=json.loads(sys.stdin.read()); print(d["waited"], d["a"]["ok"], d["b"]["ok"])') $(q "select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period
       where a.court_id = '$SQ' and a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending')")" "True True True 0"
D=$(day 35); B=$(walkin $D 18:00 20:00)
chk "S11b the other order: booking the time before it is freed: slot_taken" "$(walkin $D 19:00 20:00)" "ERR slot_taken"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "SHORTEN: PASS" || echo "SHORTEN: FAIL"
[ $fails = 0 ]
