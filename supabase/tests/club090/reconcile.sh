#!/usr/bin/env bash
# Campaign IV, WS13: an INDEPENDENT reconciliation of the club's money. Every figure is recomputed here from the raw
# rows (club_ledger, bookings, cash_sessions, payments) with formulas written from the decisions (DECISIONS.md, D-M1,
# RM6–RM7, S2), never by calling booking_money, the report, the totals, the day's money or the CSV. Then those
# readers are compared with it, as the owner sees them. Scratch copy of club090 (optionally after a mixed load:
# LOAD=<seconds>, default 90, runs the sustained simulation's mixed profile on the same copy first, so voids, refunds,
# waivers and adjustments exist; LOAD=0 reconciles the fixture as built). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/reconcile.sh
#   CONTROL=swap  the report's cash and card columns swapped in the copy → R1 must FAIL
#   CONTROL=waive booking_money ignores waivers in the copy             → R3 and R5 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_reconcile
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
case "${CONTROL:-}" in
  swap) q "do \$\$ declare d text := pg_get_functiondef('club_period_report'::regproc); begin
           if position('l.method = ''cash''' in d) = 0 then raise exception 'control text not found'; end if;
           execute replace(d, 'l.method = ''cash''', 'l.method = ''card'''); end \$\$" >/dev/null ;;
  waive) q "do \$\$ declare d text := pg_get_functiondef('booking_money'::regproc); begin execute replace(d, '''waiver''', '''zz_waiver'''); end \$\$" >/dev/null ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
LOAD=${LOAD:-90}
if [ "$LOAD" != 0 ]; then
  W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/sustained.mjs "$W/"
  sudo -u postgres env SUS_DB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} DURATION=$LOAD CHECK=$LOAD PROFILE=mixed SEED=${SEED:-9} node "$W/sustained.mjs" | tail -2; rm -rf "$W"
fi
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; OWN=c9000000-0000-4000-8000-00000000a001
FROM=$(q "select ((now() at time zone 'Asia/Beirut')::date - 92)::text"); TO=$(q "select ((now() at time zone 'Asia/Beirut')::date + 30)::text")
OWNER="set role authenticated; set request.jwt.claim.sub = '$OWN';"
# the independent figures, in a table of the copy (superuser work; nothing the readers use)
q "create table zz_rec as
   with l as (select l.*, (l.recorded_at at time zone 'Asia/Beirut')::date d from club_ledger l where l.club_id = '$CED'),
   per_day as (select d,
       sum(amount_cents) filter (where kind in ('payment', 'void') and method = 'cash') cash,
       sum(amount_cents) filter (where kind in ('payment', 'void') and method = 'card') card,
       sum(amount_cents) filter (where kind = 'refund') refunds,
       sum(amount_cents) filter (where kind = 'waiver') waived,
       sum(amount_cents) filter (where kind = 'adjustment') adjusted
     from l group by d)
   select * from per_day" >/dev/null
# R1 the report's money columns, day by day, against the ledger itself
R1=$(q "select count(*) from (select x.d, coalesce(x.cash, 0) c, coalesce(x.card, 0) k, coalesce(x.refunds, 0) r, coalesce(x.waived, 0) w, coalesce(x.adjusted, 0) a from zz_rec x where x.d between '$FROM' and '$TO') i
   full join (select day d, cash_received_cents c, card_received_cents k, refunds_at_club_cents r, waived_cents w, adjustments_cents a from club_period_report_as_owner) p using (d)
   where (i.c, i.k, i.r, i.w, i.a) is distinct from (coalesce(p.c, 0), coalesce(p.k, 0), coalesce(p.r, 0), coalesce(p.w, 0), coalesce(p.a, 0))
     and (coalesce(i.c, 0) + coalesce(i.k, 0) + coalesce(i.r, 0) + coalesce(i.w, 0) + coalesce(i.a, 0) <> 0 or coalesce(p.c, 0) + coalesce(p.k, 0) + coalesce(p.r, 0) + coalesce(p.w, 0) + coalesce(p.a, 0) <> 0)" 2>/dev/null)
# (club_period_report_as_owner: the owner's own answer, copied into the scratch copy below, so the comparison is one query)
$PSQL -X -q -d $T -c "create table club_period_report_as_owner (like zz_rec including all)" >/dev/null 2>&1
$PSQL -X -q -d $T -c "drop table club_period_report_as_owner" >/dev/null 2>&1
$PSQL -X -q -At -d $T -c "create table club_period_report_as_owner as select * from club_period_report('$CED', '$FROM', '$TO') limit 0; grant insert on club_period_report_as_owner to authenticated" >/dev/null
# the owner's report over the last 93 club days (each read bounds its own period to 93 days)
$PSQL -X -q -At -d $T -c "$OWNER insert into club_period_report_as_owner select * from club_period_report('$CED', ((now() at time zone 'Asia/Beirut')::date - 92), ((now() at time zone 'Asia/Beirut')::date))" >/dev/null 2>&1
DIFF=$(q "select count(*) from (select x.d, coalesce(x.cash, 0) c, coalesce(x.card, 0) k, coalesce(x.refunds, 0) r, coalesce(x.waived, 0) w, coalesce(x.adjusted, 0) a from zz_rec x
                where x.d between (select min(day) from club_period_report_as_owner) and (select max(day) from club_period_report_as_owner)) i
   full join (select day d, cash_received_cents c, card_received_cents k, refunds_at_club_cents r, waived_cents w, adjustments_cents a from club_period_report_as_owner) p using (d)
   where (coalesce(i.c, 0), coalesce(i.k, 0), coalesce(i.r, 0), coalesce(i.w, 0), coalesce(i.a, 0)) is distinct from (coalesce(p.c, 0), coalesce(p.k, 0), coalesce(p.r, 0), coalesce(p.w, 0), coalesce(p.a, 0))")
DAYS=$(q "select count(*) from zz_rec x where x.d between (select min(day) from club_period_report_as_owner) and (select max(day) from club_period_report_as_owner)")
chk "R1a the owner's report could be read (93 days)" "$(q "select count(*) > 0 from club_period_report_as_owner")" "t"
chk "R1 the owner's money report equals the ledger, day by day (cash, card, refunds at the club, waivers, adjustments; $DAYS days with money)" "$DIFF" "0"
# R2 the totals equal the sum of the ledger over the same period
TOT=$($PSQL -X -q -At -d $T -c "$OWNER select (cash_received_cents, card_received_cents, refunds_at_club_cents, waived_cents, adjustments_cents)::text from club_period_totals('$CED', (select min(day) from club_period_report_as_owner), (select max(day) from club_period_report_as_owner))" 2>&1 | tail -1)
IND=$(q "select (coalesce(sum(cash), 0), coalesce(sum(card), 0), coalesce(sum(refunds), 0), coalesce(sum(waived), 0), coalesce(sum(adjusted), 0))::text from zz_rec where d between (select min(day) from club_period_report_as_owner) and (select max(day) from club_period_report_as_owner)")
chk "R2 the period totals equal the ledger's sums ($IND)" "$TOT" "$IND"
# R3 every booking's money, recomputed: kept, refunded, waived, adjusted, repriced; due by the decisions; outstanding
# and owed back. RM6/RM7/S2: owes = confirmed or no-show; a cancellation owes only when recorded so (cancel_owes) and
# its cause is the player's; nothing for pending or expired; a booking paid online has no desk price.
q "create table zz_book as
   with l as (select booking_id,
       coalesce(sum(amount_cents) filter (where kind in ('payment', 'void')), 0) kept_in, coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) refunded,
       coalesce(sum(amount_cents) filter (where kind = 'waiver'), 0) waived, coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0) adjusted,
       coalesce(sum(amount_cents) filter (where kind = 'price_change'), 0) repriced
     from club_ledger where club_id = '$CED' group by booking_id),
   b as (select b.id, b.status::text st, b.cancelled_cause, b.cancel_owes, round(coalesce(b.price_usd, 0) * 100)::bigint price,
       exists (select 1 from payments p where p.booking_id = b.id and coalesce(p.kind, 'court_and_fee') = 'court_and_fee' and p.status in ('paid', 'refund_due', 'refunded')) online
     from bookings b where b.club_id = '$CED'),
   x as (select b.*, coalesce(l.kept_in, 0) kept_in, coalesce(l.refunded, 0) refunded, coalesce(l.waived, 0) waived, coalesce(l.adjusted, 0) adjusted, coalesce(l.repriced, 0) repriced,
       case when st in ('confirmed', 'no_show') then true when st = 'cancelled' and coalesce(cancelled_cause, 'club') in ('player') then coalesce(cancel_owes, false) else false end owes
     from b left join l on l.booking_id = b.id)
   select id, kept_in, refunded, waived, adjusted,
          case when owes then (case when online then 0 else price end) + repriced else 0 end due,
          greatest((case when owes then (case when online then 0 else price end) + repriced else 0 end) - (kept_in - refunded) - waived - adjusted, 0) outstanding,
          greatest(least(-((case when owes then (case when online then 0 else price end) + repriced else 0 end) - (kept_in - refunded) - waived - adjusted), kept_in - refunded), 0) owed_back
     from x" >/dev/null
N=$(q "select count(*) from zz_book")
chk "R3 every booking's kept, refunded, waived and adjusted money equals booking_money ($N bookings)" \
  "$(q "select count(*) from zz_book z, booking_money(z.id) m where (z.kept_in, z.refunded, z.waived, z.adjusted) is distinct from (m.paid_cents, m.refunded_cents, m.waived_cents, m.adjusted_cents)")" "0"
chk "R4 every booking's due amount follows the decisions (RM6, RM7, S2)" "$(q "select count(*) from zz_book z, booking_money(z.id) m where z.due <> m.due_cents")" "0"
chk "R5 every booking's outstanding and owed-back amounts equal the recomputation" "$(q "select count(*) from zz_book z, booking_money(z.id) m where (z.outstanding, z.owed_back) is distinct from (m.outstanding_cents, m.refund_due_cents)")" "0"
chk "R5b nothing is both owed and owed back; nothing negative" "$(q "select count(*) from zz_book where outstanding < 0 or owed_back < 0 or (outstanding > 0 and owed_back > 0)")" "0"
# R6 every closed drawer: expected = float + cash in − cash refunded, from the ledger rows that name it
chk "R6 every closed drawer's expected amount equals its float plus the cash the ledger put through it" \
  "$(q "select count(*) from cash_sessions s where s.club_id = '$CED' and s.closed_at is not null and s.expected_cents <> s.float_cents
          + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')), 0)")" "0"
# R7 the day's money (what the desk sees) for each of the last 7 club days: each line's paid / owed equals the recomputation
R7=0; for i in 0 1 2 3 4 5 6; do
  D=$(q "select ((now() at time zone 'Asia/Beirut')::date - $i)::text")
  R7=$((R7 + $($PSQL -X -q -At -d $T -c "$OWNER select count(*) from club_money_day('$CED', '$D') m join zz_book z on z.id = m.booking_id where (m.paid_cents, m.refunded_cents, m.outstanding_cents, m.refund_due_cents) is distinct from (z.kept_in, z.refunded, z.outstanding, z.owed_back)" 2>&1 | tail -1)))
done
chk "R7 the day's money, last 7 club days: every line equals the recomputation" "$R7" "0"
# R8 the CSV route's figures are the report's (route tested by portal.mjs C2); here: the report's per-day sum of
# money received = the ledger's, over the whole visible period, as one number
chk "R8 money received over the period: ledger = report" \
  "$(q "select coalesce(sum(coalesce(cash, 0) + coalesce(card, 0)), 0) from zz_rec where d between (select min(day) from club_period_report_as_owner) and (select max(day) from club_period_report_as_owner)")" \
  "$(q "select coalesce(sum(cash_received_cents + card_received_cents), 0) from club_period_report_as_owner")"
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "INDEPENDENT RECONCILIATION: PASS" || echo "INDEPENDENT RECONCILIATION: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
