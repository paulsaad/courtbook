#!/usr/bin/env bash
# The planted-defect helper (supabase/tests/lib/mutate.sh) on a scratch copy of club090: a mutation that does not
# apply STOPS the suite (exit 3, "CONTROL NOT APPLIED") instead of letting it run unmutated and pass; a mutation that
# applies says so with its proof. M0 shows the defect the helper replaces (the old q()-wrapped mutation).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/mutate_selftest.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_mutself
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | tail -1; }
md() { q "select md5(pg_get_functiondef('$1'::regproc))"; }
# each case runs in its own shell (the helper exits the suite it is in)
run() { PSQL="$PSQL" CONTROL=selftest bash -c ". supabase/tests/lib/mutate.sh; $1" 2>&1; echo "rc=$?"; }

# M0 the old pattern: q() piped through tail, so "|| exit" never fires and the suite would run unmutated
before=$(md club_overview)
out=$(bash -c "q() { $PSQL -X -q -At -d $T -c \"\$1\" 2>&1 | tail -1; }; q \"do \\\$\\\$ begin raise exception 'control text not found'; end \\\$\\\$\" >/dev/null || exit 2; echo went-on")
chk "M0 the old wrapper: a failed mutation did NOT stop the suite (the defect this helper removes)" "$out" "went-on"

out=$(run "mutate_fn $T club_overview 'this text is not in the function' 'x'")
chk "M1 a stale pattern: the suite stops (exit 3) and says the control was not applied" "$(echo "$out" | grep -c 'CONTROL NOT APPLIED') $(echo "$out" | tail -1)" "1 rc=3"
chk "M1b and the function is unchanged" "$(md club_overview)" "$before"
out=$(run "mutate_fn $T no_such_function_zz 'a' 'b'")
chk "M2 an unknown function: exit 3" "$(echo "$out" | tail -1)" "rc=3"
out=$(run "mutate_fn $T club_overview 'if v_rank >= 2 and not club_money_day_visible(p_club, v_day) then' 'if false then'")
chk "M3 a pattern that is there: applied, with the number replaced and both fingerprints" "$(echo "$out" | grep -cE '^MUTATION APPLIED: CONTROL=selftest club_overview: 1 occurrence\(s\) replaced \(definition md5 [0-9a-f]{8} → [0-9a-f]{8}\)') $(echo "$out" | tail -1)" "1 rc=0"
chk "M3b the function really changed" "$([ "$(md club_overview)" != "$before" ] && echo changed)" "changed"
out=$(run "mutate_fn $T club_overview 'if false then' 'if false then'")
chk "M4 a replacement that changes nothing: exit 3" "$(echo "$out" | tail -1)" "rc=3"
out=$(run "mutate_text $T same 'create function zz() returns int language sql as \$\$ select 1 \$\$' 'create function zz() returns int language sql as \$\$ select 1 \$\$'")
chk "M5 a changed definition equal to the original (sed matched nothing): exit 3" "$(echo "$out" | tail -1)" "rc=3"
out=$(run "mutate_text $T broken 'x' 'create function zz( this is not sql'")
chk "M6 a changed definition that does not compile: exit 3" "$(echo "$out" | tail -1)" "rc=3"
out=$(run "mutate_sql $T trig 'select 1' \"select false\"")
chk "M7 applied but its check does not hold: exit 3" "$(echo "$out" | tail -1)" "rc=3"
out=$(run "mutate_sql $T trig 'drop trigger if exists club_ledger_immutable on club_ledger' \"select not exists (select 1 from pg_trigger where tgname = 'club_ledger_immutable')\"")
chk "M8 a checked SQL defect: applied" "$(echo "$out" | grep -c '^MUTATION APPLIED') $(echo "$out" | tail -1)" "1 rc=0"
out=$(run "mutation_required")
chk "M9 CONTROL set and nothing applied: exit 3" "$(echo "$out" | tail -1)" "rc=3"
out=$(PSQL="$PSQL" bash -c ". supabase/tests/lib/mutate.sh; mutation_required; echo fine" 2>&1)
chk "M10 no CONTROL: nothing required" "$out" "fine"
out=$(run "mutate_note flag false")
chk "M11 an outside defect whose check fails: exit 3" "$(echo "$out" | tail -1)" "rc=3"
# every suite with a CONTROL uses the helper (no hand-rolled mutation left), and calls mutation_required
bad=$(for f in supabase/tests/club090/*.sh; do
  case $(basename $f) in mutate_selftest.sh|setup_boundaries_controls.sh|build.sh) continue;; esac
  grep -q 'CONTROL' "$f" || continue
  grep -q 'mutation_required' "$f" || echo "$(basename $f)"
done | tr '\n' ' ')
chk "M12 every club090 suite with a CONTROL sources the helper and calls mutation_required" "$bad" ""

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "MUTATION HELPER: PASS" || { echo "MUTATION HELPER: FAIL"; exit 1; }
