#!/usr/bin/env bash
# The synthetic data generator (WS5): deterministic, complete, rule-abiding, and refusing anything but a local scratch
# database. LOCAL / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/synth/synth.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; status=0; G=supabase/tools/synth/generate.sh; BASE=$(date -u -d '+2 days' +%F)
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
trap '$PSQL -q -X -d postgres -c "drop database if exists courtbook_synth_a" -c "drop database if exists courtbook_synth_b" -c "drop database if exists courtbook_synth_c" >/dev/null 2>&1' EXIT
sum() { PSQL="$PSQL" bash $G "$@" 2>&1 | awk '$1 == "checksum" { print $NF }'; }
a=$(sum small courtbook_synth_a 42 $BASE); b=$(sum small courtbook_synth_b 42 $BASE); c=$(sum small courtbook_synth_c 7 $BASE)
[ -n "$a" ] && [ "$a" = "$b" ] && [ "$a" != "$c" ] && ok "S1 small: the same seed and base date give the same data twice; another seed gives other data" || bad "S1 determinism" "$a / $b / $c"
a=$(sum busy courtbook_synth_a 42 $BASE); b=$(sum busy courtbook_synth_b 42 $BASE)
[ -n "$a" ] && [ "$a" = "$b" ] && ok "S2 busy: deterministic too" || bad "S2 determinism" "$a / $b"
empty=$($PSQL -X -q -At -F' ' -d courtbook_synth_a -f supabase/tools/synth/checksum.sql | awk '$1 != "checksum" && $2 == 0 { print $1 }' | tr '\n' ' ')
[ -z "$empty" ] && ok "S3 busy fills every kind: clubs, courts, prices, players, staff, coaches, bookings, blocks, payments, charges, games, players in games, messages, notifications" || bad "S3 empty kinds" "$empty"
f=$(PSQL="$PSQL" DB=courtbook_synth_a bash supabase/tools/finance_check.sh 2>&1 | tail -1)
[ "$f" = "finance check: 0 errors, 0 warnings" ] && ok "S4 the money it creates passes the read-only finance check" || bad "S4 finance" "$f"
o=$($PSQL -X -At -d courtbook_synth_a -c "select count(*) from (select court_id from bookings where status in ('confirmed', 'pending') group by court_id, period having count(*) > 1) x")
[ "$o" = 0 ] && ok "S5 no court is booked twice at once (the exclusion constraint and triggers stayed on)" || bad "S5" "$o"
n=$($PSQL -X -At -d courtbook_synth_a -c "select count(*) from profiles where name like 'Synth %' and (phone is not null and phone not like '+961799%')")
[ "$n" = 0 ] && ok "S6 every generated person is named 'Synth …' with a number from the generator's own range" || bad "S6" "$n"
for db in prod_copy courtbook_staging courtbook_live_copy; do
  out=$(PSQL="$PSQL" bash $G small "$db" 2>&1); rc=$?
  [ $rc = 2 ] && echo "$out" | grep -q refusing && ok "S7 refused: a database named $db" || bad "S7 $db" "rc=$rc $out"
done
$PSQL -q -X -d courtbook_synth_c -c "insert into auth.users (id, phone) select gen_random_uuid(), '+9613' || lpad(n::text, 6, '0') from generate_series(1, 51) n" >/dev/null
out=$(KEEP=1 PSQL="$PSQL" bash $G small courtbook_synth_c 2>&1); rc=$?
[ $rc = 2 ] && echo "$out" | grep -q "accounts that are not test accounts" && ok "S8 refused: a database holding real-looking accounts (51 outside the test ranges)" || bad "S8" "rc=$rc $out"
out=$(PSQL="$PSQL" bash $G small courtbook_synth_a 1 not-a-date 2>&1); rc=$?
[ $rc = 2 ] && ok "S9 bad arguments are refused before anything runs" || bad "S9" "$out"
echo; [ $status = 0 ] && echo "SYNTH: PASS" || echo "SYNTH: FAIL"
exit $status
