#!/usr/bin/env bash
# Synthetic contract samples for the app (Aux): the REAL answers of the 0.9.0 club reads (drafts 0140–0142) on the
# club090 fixture, as each role, written to supabase/tests/club090/contracts/. Re-run after a draft changes; the files
# are samples (values move with the clock), the KEYS and refusals are the contract. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/contracts.sh
set -u
cd "$(dirname "$0")"
PSQL=${PSQL:-psql}; DB=${DB:-club090}; OUT=contracts
C=c9000000-0000-4000-8000-0000000c0001
OWNER=c9000000-0000-4000-8000-00000000a001 MANAGER=c9000000-0000-4000-8000-00000000a002 RECEPTION=c9000000-0000-4000-8000-00000000a003 PLAYER=c9000000-0000-4000-8000-00000000a006
q() { # who, file, sql returning ONE json value
  local v; v=$($PSQL -X -q -At -d "$DB" -c "begin; set local role authenticated; set local request.jwt.claim.sub = '$1';" -c "$3" -c "rollback;" 2>&1 | grep -vE '^(BEGIN|ROLLBACK|SET)$|^$|^CONTEXT|^PL/pgSQL|^SQL statement')
  case "$v" in *ERROR:*) v=$(printf '{"error":%s}' "$(echo "$v" | sed -n 's/.*ERROR:  //p' | head -1 | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().strip()))')");; esac
  echo "$v" | python3 -c 'import json,sys; print(json.dumps(json.load(sys.stdin), indent=2, sort_keys=True))' > "$OUT/$2.json" || { echo "bad json for $2: $v"; exit 1; }
  echo "$2"
}
rows() { echo "select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from ($1) t"; }
D="(now() at time zone 'Asia/Beirut')::date"
q $MANAGER   my_clubs.manager                    "$(rows "select * from my_clubs()")"
q $PLAYER    my_clubs.player                     "$(rows "select * from my_clubs()")"
q $MANAGER   club_overview.manager               "select club_overview('$C', $D)"
q $RECEPTION club_overview.reception             "select club_overview('$C', $D)"
q $PLAYER    club_overview.player                "select club_overview('$C', $D)"
q $MANAGER   club_usage_report.manager.7d        "select club_usage_report('$C', $D - 6, $D, null, null)"
q $RECEPTION club_usage_report.reception         "select club_usage_report('$C', $D - 6, $D, null, null)"
q $MANAGER   club_usage_report.manager.94d       "select club_usage_report('$C', $D - 93, $D, null, null)"
q $RECEPTION club_customers.reception.search     "$(rows "select * from club_customers('$C', 'fares', 5)")"
q $RECEPTION club_customers.reception.phone_page2 "$(rows "select * from club_customers('$C', '+961 71 3', 3, 3)")"
q $RECEPTION club_customer_bookings.reception     "$(rows "select * from club_customer_bookings('$C', (select customer_key from club_customers('$C', 'fares', 1)), 5)")"
q $PLAYER    club_customer_bookings.player        "$(rows "select * from club_customer_bookings('$C', 'player:$PLAYER', 5)")"
q $RECEPTION club_money_day.reception            "$(rows "select * from club_money_day('$C', $D - 1) limit 4")"
q $PLAYER    club_money_day.player               "$(rows "select * from club_money_day('$C', $D - 1)")"
q $RECEPTION my_cash_session.reception           "$(rows "select * from my_cash_session('$C')")"
q $OWNER     club_period_report.owner.7d         "select to_jsonb(r) from club_period_report('$C', $D - 6, $D) r limit 1"
q $RECEPTION club_period_report.reception        "select to_jsonb(r) from club_period_report('$C', $D - 6, $D) r limit 1"
q $RECEPTION record_reception_payment.no_drawer  "with t as (select booking_id, outstanding_cents, ledger_rev from club_money_day('$C', $D - 1) where outstanding_cents > 0 limit 1) select coalesce(jsonb_agg(to_jsonb(r)), '[]') from t, record_reception_payment(t.booking_id, 100, 'cash', 'c9000000-0000-4000-8000-0000000ffff1', t.outstanding_cents, t.ledger_rev) r"
q $RECEPTION record_reception_payment.card       "with t as (select booking_id, outstanding_cents, ledger_rev from club_money_day('$C', $D - 1) where outstanding_cents > 0 limit 1) select coalesce(jsonb_agg(to_jsonb(r)), '[]') from t, record_reception_payment(t.booking_id, 100, 'card', 'c9000000-0000-4000-8000-0000000ffff2', t.outstanding_cents, t.ledger_rev) r"
ls "$OUT" | wc -l
