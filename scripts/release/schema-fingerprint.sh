#!/usr/bin/env bash
# Database fingerprint of a candidate (Aux, 15 Dec, WS2 item 9). LOCAL ONLY, read-only towards the repository.
#   PSQL="sudo -u postgres psql" bash scripts/release/schema-fingerprint.sh <candidate-ref> [expected-md5]
# Builds a fresh local database (club090fp) from the candidate's OWN files, exactly as a fresh environment would:
#   supabase/migrations/*.sql in name order, then (drafts stage only) the 14 reviewed drafts in the manifest's order,
#   0144 (helper grants) last. No seed, no fixture.
# The trusted inputs come from P12 (65d06c92), never from the candidate: the Supabase shim, the fingerprint SQL and the
# draft order (P12's mobile/release/requirements.json). A candidate cannot change how it is measured.
# PASS only when the fingerprint equals the expected one (default ae0d9b0491245be5e59a8613edd449c6, #467).
set -u
C=${1:?candidate ref}; WANT=${2:-ae0d9b0491245be5e59a8613edd449c6}
P12=65d06c92d36fa30b0340545972d06af011df694c
PSQL=${PSQL:-sudo -u postgres psql}; DB=club090fp
cd "$(git rev-parse --show-toplevel)"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
git archive "$C" supabase/migrations supabase/drafts 2>/dev/null | tar -x -C "$T" 2>/dev/null \
  || git archive "$C" supabase/migrations | tar -x -C "$T"
git show "$P12:supabase/tests/supabase_shim.sql" > "$T/shim.sql"
git show "$P12:supabase/tools/attest/schema_fingerprint.sql" > "$T/fp.sql"
git show "$P12:mobile/release/requirements.json" | python3 -c "import json,sys;[print(f['draft']) for f in json.load(sys.stdin)['backend']['stage']['reviewed']['files']]" > "$T/order"
chmod -R a+rX "$T"
q() { $PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }
q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1 || { echo "FINGERPRINT: cannot create $DB (is Postgres running?)"; exit 2; }
q -d $DB -f "$T/shim.sql" >/dev/null 2>&1
q -d $DB -c "alter table auth.users add column if not exists email text" >/dev/null 2>&1
n=0; for f in "$T"/supabase/migrations/*.sql; do q -d $DB -1 -f "$f" >/dev/null 2>&1 || { echo "FINGERPRINT: migration failed: ${f#$T/}"; exit 1; }; n=$((n+1)); done
d=0; if [ -d "$T/supabase/drafts" ] && ls "$T"/supabase/drafts/*.sql >/dev/null 2>&1; then
  while read -r f; do [ -f "$T/$f" ] || { echo "FINGERPRINT: reviewed draft missing: $f"; exit 1; }
    q -d $DB -1 -f "$T/$f" >/dev/null 2>&1 || { echo "FINGERPRINT: draft failed: $f"; exit 1; }; d=$((d+1)); done < "$T/order"
fi
got=$(q -At -d $DB -f "$T/fp.sql" | awk '/^schema /{print $2}')
q -d postgres -c "drop database if exists $DB" >/dev/null 2>&1
echo "== fingerprint $(git rev-parse --short "$C"): $n migrations + $d drafts -> schema $got"
[ "$got" = "$WANT" ] && echo "FINGERPRINT: PASS ($WANT)" || { echo "FINGERPRINT: FAIL (wanted $WANT)"; exit 1; }
