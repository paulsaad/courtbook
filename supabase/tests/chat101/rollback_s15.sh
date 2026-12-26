#!/usr/bin/env bash
# Stage s15 (0166-0168, deleted-message privacy; 0169 its hardening, which changes no schema): each migration's undo (supabase/rollback/NNNN_down.sql) returns the
# schema exactly to the stage before it, and the migration then re-applies to the same schema. Local / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/chat101/rollback_s15.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=rollback_s15
fp() { $PSQL -X -At -d $DB -f supabase/tools/attest/schema_fingerprint.sql 2>/dev/null | grep '^schema ' | cut -d' ' -f2; }
ap() { $PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$1" >/dev/null 2>/tmp/rb15.err || { echo "FAIL $1 did not apply"; grep -m3 ERROR /tmp/rb15.err; exit 1; }; }
$PSQL -X -q -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB" >/dev/null 2>&1 || exit 2
trap '$PSQL -X -q -d postgres -c "drop database if exists $DB with (force)" >/dev/null 2>&1' EXIT
$PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do case $(basename $f) in 016[6-9]_*|017[0-9]_*) continue;; esac; ap "$f"; done
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
for n in 0166 0167 0168 0169; do
  m=$(ls supabase/migrations/${n}_*.sql); before=$(fp); ap "$m"; after=$(fp)
  ap supabase/rollback/${n}_down.sql; undone=$(fp); ap "$m"; again=$(fp)
  ok "$n: undo returns the schema to before ($before) and re-applying gives the same schema ($after)" \
    "$( { [ "$before" != "$after" ] || [ $n = 0169 ]; } && [ "$undone" = "$before" ] && [ "$again" = "$after" ] && echo yes)" "before $before after $after undone $undone again $again"
done
echo "stage s15 rollback: $pass passed, $fail failed"
[ $fail = 0 ]
