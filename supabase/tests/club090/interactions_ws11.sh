#!/usr/bin/env bash
# WS11/WS12 (14 Dec): interactions BETWEEN the 0.9.0 features that no single-feature suite covers (booking_safety_ws5's
# 41 checks, shorten.sh, reschedule.sh, money_races.sh each test one feature). Every race is deterministic: the second
# call is proven waiting on a lock before the first commits (lib/lockstep.mjs); an interleaving is never assumed.
# Squash, 55 to 60 days ahead. Scratch copy of club090 (final stage). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/interactions_ws11.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_ix_t
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^DETAIL' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement|^DETAIL' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
ls2() { sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$1" "$2" "$3" "$4"; }
jq_() { echo "$1" | python3 -c "import sys,json; d=json.loads(sys.stdin.read()); $2"; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; REC=c9000000-0000-4000-8000-00000000a003; MAN=c9000000-0000-4000-8000-00000000a002
SQ=c9000000-0000-4000-8000-00000000d107; T2=c9000000-0000-4000-8000-00000000d106
read -r P1 P2 <<< "$(q "select string_agg(id::text, ' ') from (select id from profiles where id::text like 'c9000000-%' and id not in (select profile_id from club_staff) order by id limit 2) x")"
day() { q "select ((now() at time zone 'Asia/Beirut')::date + $1)::text"; }
at() { echo "$1 $2:00+02"; }
q "update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club' where court_id in ('$SQ', '$T2') and status in ('confirmed', 'pending')
     and start_at >= (now() at time zone 'Asia/Beirut')::date + 55 and start_at < (now() at time zone 'Asia/Beirut')::date + 62" >/dev/null
walkin() { as $REC "select staff_book('$CED', '$SQ', '$(at $1 $2)', '$(at $1 $3)', 'IX test', null)"; }
appb() { q "insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, price_usd, fee_usd, created_by)
     values ('$CED', '$SQ', '$1', '$(at $2 $3)', '$(at $2 $4)', 'confirmed', 'app', quote_price('$SQ', '$(at $2 $3)', '$(at $2 $4)'), 0, '$1') returning id" | head -1; }
price() { as $REC "select (quote_move('$1', '$2', '$(at $3 $4)', '$(at $3 $5)')->>'new')"; }
seen2() { q "select quote_literal(start_at) || ', ' || quote_literal(end_at) from bookings where id = '$1'"; }
seen3() { q "select quote_literal(court_id) || ', ' || quote_literal(start_at) || ', ' || quote_literal(end_at) from bookings where id = '$1'"; }
shorten_sql() { echo "select shorten_booking('$1', '$(at $2 $3)', '$(at $2 $4)', $5, $(seen2 $1), gen_random_uuid())::text"; }
propose() { as $REC "select propose_reschedule('$1', '$2', '$(at $3 $4)', '$(at $3 $5)', $(price $1 $2 $3 $4 $5), $(seen3 $1), null, gen_random_uuid())"; }
where() { q "select k.name || ' ' || to_char(b.start_at at time zone 'Asia/Beirut', 'HH24:MI') || '-' || to_char(b.end_at at time zone 'Asia/Beirut', 'HH24:MI') || ' ' || b.status
              from bookings b join courts k on k.id = b.court_id where b.id = '$1'"; }
overlaps() { q "select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id and a.period && b.period
                 where a.court_id in ('$SQ', '$T2') and a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending')"; }
owed() { q "select outstanding_cents from booking_money('$1')"; }
ver() { q "select count(*) from club_ledger where booking_id = '$1'"; }
pay_sql() { echo "select entry_id from record_reception_payment('$1', $2, 'cash', gen_random_uuid(), $3, $4)"; }
as $REC "select open_cash_session('$CED', 0)" >/dev/null 2>&1

echo "== a payment and a shortening at the same moment (money first, or shortening first)"
D=$(day 55); B=$(walkin $D 18:00 20:00); P1h=$(price $B $SQ $D 18:00 19:00); O=$(owed $B); V=$(ver $B)
J=$(ls2 $REC "$(pay_sql $B $O $O $V)" $MAN "$(shorten_sql $B $D 18:00 19:00 $P1h)")
chk "I1 full payment for 2 h first, a shortening to 1 h meanwhile: it waits, then is refused collected_exceeds_new_price; times unchanged" \
  "$(jq_ "$J" 'print(d["waited"], d["a"]["ok"], "collected_exceeds_new_price" in d["b"].get("error",""))') $(where $B)" "True True True Squash 18:00-20:00 confirmed"
D=$(day 56); B=$(walkin $D 18:00 20:00); P1h=$(price $B $SQ $D 18:00 19:00); O=$(owed $B); V=$(ver $B)
J=$(ls2 $MAN "$(shorten_sql $B $D 18:00 19:00 $P1h)" $REC "$(pay_sql $B $O $O $V)")
chk "I2 the shortening first, the 2-hour payment meanwhile (the screen's amount is now stale): the payment waits, then is refused; nothing over-collected" \
  "$(jq_ "$J" 'print(d["waited"], d["a"]["ok"], d["b"]["ok"])') $(where $B) $(q "select coalesce(sum(amount_cents),0) from club_ledger where booking_id = '$B' and kind = 'payment'")" "True True False Squash 18:00-19:00 confirmed 0"
echo "     (I2 payment refusal: $(jq_ "$J" 'print(d["b"].get("error","")[:90])'))"
chk "I2b what the payment said (a stale amount is refused by name, never taken)" "$(jq_ "$J" 'e=d["b"].get("error",""); print(any(k in e for k in ("stale","changed","outstanding","amount","version")))')" "True"

echo "== a proposed new time and a desk change at the same moment"
D=$(day 57); B=$(appb $P1 $D 18:00 19:00); X=$(propose $B $T2 $D 20:00 21:00)
J=$(ls2 $P1 "select accept_reschedule('$X')::text" $REC "select club_cancel_booking('$B', true)")
chk "I3 the player accepts, the desk cancels meanwhile: the cancel waits, then applies to the moved booking (one booking, cancelled once, no overlap)" \
  "$(jq_ "$J" 'import json as j; print(d["waited"], j.loads(d["a"]["value"])["status"], d["b"]["ok"])') $(where $B) $(overlaps)" "True accepted True Tennis 2 20:00-21:00 cancelled 0"
D=$(day 58); B=$(appb $P1 $D 18:00 19:00); W0=$(where $B); X=$(propose $B $T2 $D 20:00 21:00)
J=$(ls2 $REC "select club_cancel_booking('$B', true)" $P1 "select accept_reschedule('$X')::text")
chk "I4 the desk cancels first, the player accepts meanwhile: the acceptance waits, then fails (not_confirmed); the booking is not moved" \
  "$(jq_ "$J" 'import json as j; v=j.loads(d["b"]["value"]); print(d["waited"], v["status"], v.get("reason"))') $(where $B)" "True failed not_confirmed Squash 18:00-19:00 cancelled"
D=$(day 59); B=$(appb $P1 $D 18:00 20:00); X=$(propose $B $T2 $D 20:00 22:00); P1h=$(price $B $SQ $D 18:00 19:00)
J=$(ls2 $MAN "$(shorten_sql $B $D 18:00 19:00 $P1h)" $P1 "select accept_reschedule('$X')::text")
chk "I5 the desk shortens, the player accepts a proposal made for the old booking meanwhile: the acceptance waits, then fails booking_changed; the shortened booking stands" \
  "$(jq_ "$J" 'import json as j; v=j.loads(d["b"]["value"]); print(d["waited"], v["status"], v.get("reason"))') $(where $B) $(overlaps)" "True failed booking_changed Squash 18:00-19:00 confirmed 0"

echo "== a shortening and a cancellation at the same moment (14 Dec, WS3)"
D=$(day 60); B=$(walkin $D 18:00 20:00); P1h=$(price $B $SQ $D 18:00 19:00)
J=$(ls2 $MAN "$(shorten_sql $B $D 18:00 19:00 $P1h)" $REC "select club_cancel_booking('$B', false)")
chk "I8 shortening first, the desk cancels meanwhile: the cancel waits, then cancels the shortened booking (one change each, in order)" \
  "$(jq_ "$J" 'print(d["waited"], d["a"]["ok"], d["b"]["ok"])') $(where $B) $(q "select count(*) from booking_changes where booking_id = '$B' and kind = 'shorten'")" "True True True Squash 18:00-19:00 cancelled 1"
D=$(day 60); B=$(walkin $D 20:00 22:00); P1h=$(price $B $SQ $D 20:00 21:00)
J=$(ls2 $REC "select club_cancel_booking('$B', false)" $MAN "$(shorten_sql $B $D 20:00 21:00 $P1h)")
chk "I9 the cancel first, a shortening meanwhile: it waits, then is refused (booking_changed_elsewhere or not_confirmed); the cancelled booking keeps its times; no shorten record" \
  "$(jq_ "$J" 'e=d["b"].get("error",""); print(d["waited"], d["b"]["ok"], ("booking_changed_elsewhere" in e) or ("not_confirmed" in e))') $(where $B) $(q "select count(*) from booking_changes where booking_id = '$B'")" "True False True Squash 20:00-22:00 cancelled 0"

echo "== the end-of-day staff close after all of it (Beirut club day)"
TD=$(q "select (now() at time zone 'Asia/Beirut')::date::text")
chk "I6 today's staff rows still add up to the club's report (club_staff_close_check reconciled)" "$(as $MAN "select (club_staff_close_check('$CED', '$TD')->>'reconciled')")" "true"
chk "I7 no overlapping confirmed bookings anywhere on the two courts" "$(overlaps)" "0"

echo
echo "INTERACTIONS (WS11/WS12): $((n - fails)) of $n checks passed"
[ $fails -eq 0 ] && echo "INTERACTIONS: PASS" || { echo "INTERACTIONS: FAIL"; exit 1; }
