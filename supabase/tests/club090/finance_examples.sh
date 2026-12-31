#!/usr/bin/env bash
# WS6 (10 Dec night): an example daily close for the synthetic club Cedars, and the money identities that must hold
# between the club's reports and its ledger, recomputed here from the ledger rows themselves (not from the report).
# Days are the CLUB's days (Asia/Beirut): midnight there is 22:00 UTC in winter. Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/finance_examples.sh            (prints the example and checks)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_finex
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; OWN=c9000000-0000-4000-8000-00000000a001
D=$(q "select ((now() at time zone 'Asia/Beirut')::date - 1)::text")       # yesterday, a complete club day

echo "== Example: Cedars, daily close for $D (club day, Asia/Beirut), as the owner sees it"
as $OWN "select 'bookings made ' || bookings_made || ', played ' || bookings_played || ', no-shows ' || no_shows || ', cancelled ' || cancelled
                || ' (late ' || late_cancellations || ')' || chr(10) || 'received: cash \$' || to_char(cash_received_cents / 100.0, 'FM99990.00') || ', card \$' || to_char(card_received_cents / 100.0, 'FM99990.00')
                || ', online \$' || to_char(online_received_cents / 100.0, 'FM99990.00') || chr(10) || 'refunds at the club \$' || to_char(refunds_at_club_cents / 100.0, 'FM99990.00')
                || ', waived \$' || to_char(waived_cents / 100.0, 'FM99990.00') || ', adjustments \$' || to_char(adjustments_cents / 100.0, 'FM99990.00') || chr(10) || 'earned \$' || to_char(earned_cents / 100.0, 'FM99990.00')
                || ', still outstanding \$' || to_char(outstanding_cents / 100.0, 'FM99990.00')
           from club_period_report('$CED', '$D', '$D')" | tail -4 | sed 's/^/   /'
echo "   by court (from the ledger, receipts of the day):"
q "select '     ' || rpad(k.name, 22) || ' \$' || to_char(sum(l.amount_cents) / 100.0, 'FM99990.00') || '  (' || count(*) || ' entries)'
     from club_ledger l join bookings b on b.id = l.booking_id join courts k on k.id = b.court_id
    where l.club_id = '$CED' and l.kind in ('payment', 'void') and (l.recorded_at at time zone 'Asia/Beirut')::date = '$D' group by k.name, k.sort order by k.sort"
echo "   by member of staff (who recorded it):"
q "select '     ' || rpad(coalesce(p.name, '(unknown)') || ' (' || coalesce(s.role, 'not staff now') || ')', 30) || ' cash \$' || to_char(coalesce(sum(l.amount_cents) filter (where l.method = 'cash'), 0) / 100.0, 'FM99990.00')
           || '  card \$' || to_char(coalesce(sum(l.amount_cents) filter (where l.method = 'card'), 0) / 100.0, 'FM99990.00')
     from club_ledger l left join profiles p on p.id = l.recorded_by left join club_staff s on s.club_id = l.club_id and s.profile_id = l.recorded_by
    where l.club_id = '$CED' and l.kind in ('payment', 'void') and (l.recorded_at at time zone 'Asia/Beirut')::date = '$D' group by p.name, s.role order by 1"
echo

echo "== Identities (the report against the ledger, recomputed here)"
rep() { as $OWN "select $1 from club_period_report('$CED', '$2', '$2')" | tail -1; }
led() { q "select coalesce(sum(amount_cents), 0) from club_ledger where club_id = '$CED' and kind in ('payment', 'void') and method = '$1' and (recorded_at at time zone 'Asia/Beirut')::date = '$2'"; }
chk "F1 cash received on $D = the day's cash payments minus cash voids in the ledger" "$(rep cash_received_cents $D)" "$(led cash $D)"
chk "F2 card received on $D = the day's card payments minus card voids in the ledger" "$(rep card_received_cents $D)" "$(led card $D)"
chk "F3 the by-court lines add up to cash + card" \
  "$(q "select coalesce(sum(l.amount_cents), 0) from club_ledger l join bookings b on b.id = l.booking_id where l.club_id = '$CED' and l.kind in ('payment', 'void') and (l.recorded_at at time zone 'Asia/Beirut')::date = '$D'")" \
  "$(( $(led cash $D) + $(led card $D) ))"
chk "F4 the by-staff lines add up to cash + card" \
  "$(q "select coalesce(sum(amount_cents), 0) from club_ledger where club_id = '$CED' and kind in ('payment', 'void') and recorded_by is not null and (recorded_at at time zone 'Asia/Beirut')::date = '$D'")" \
  "$(( $(led cash $D) + $(led card $D) ))"
# seven days: the sum of the daily reports equals the seven-day report (no day counted twice, none lost at midnight)
W0=$(q "select ('$D'::date - 6)::text")
chk "F5 seven daily reports add up to the seven-day report (cash, card, refunds, outstanding)" \
  "$(as $OWN "select sum(cash_received_cents) || '/' || sum(card_received_cents) || '/' || sum(refunds_at_club_cents) || '/' || sum(outstanding_cents) from club_period_report('$CED', '$W0', '$D')" | tail -1)" \
  "$(as $OWN "select cash_received_cents || '/' || card_received_cents || '/' || refunds_at_club_cents || '/' || outstanding_cents from club_period_totals('$CED', '$W0', '$D')" | tail -1)"

echo "== Club midnight (Asia/Beirut, UTC+2): two payments one second apart either side of it"
B=$(q "select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and m.outstanding_cents >= 2000 and b.status = 'confirmed' order by b.start_at limit 1")
E=$(q "select ('$D'::date + 1)::text")
q "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, currency, recorded_by, recorded_at, request_id)
   values ('$CED', '$B', 'payment', 'card', 700, 'USD', '$OWN', ('$D'::date + time '23:59:59') at time zone 'Asia/Beirut', gen_random_uuid()),
          ('$CED', '$B', 'payment', 'card', 1100, 'USD', '$OWN', ('$E'::date + time '00:00:00') at time zone 'Asia/Beirut', gen_random_uuid())" >/dev/null
chk "F6 a card payment at 23:59:59 Beirut ($D 21:59:59 UTC) counts on $D; one at 00:00:00 counts on $E (not by the UTC date)" \
  "$(rep card_received_cents $D) $(rep card_received_cents $E)" "$(led card $D) $(led card $E)"
chk "F6b ...and the two were really one second apart in UTC" \
  "$(q "select extract(epoch from max(recorded_at) - min(recorded_at))::int from club_ledger where booking_id = '$B' and amount_cents in (700, 1100) and recorded_by = '$OWN'")" "1"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "FINANCE EXAMPLES: PASS" || echo "FINANCE EXAMPLES: FAIL"
[ $fails = 0 ]
