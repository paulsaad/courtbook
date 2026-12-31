#!/usr/bin/env bash
# Paul's priority 4 (12 Dec): reconcile the LIVE migration sequence. Live's last recorded stage is 0093
# (deployed-stages.txt); nothing shows it received any staging migration after that. LOCAL ONLY: this builds a scratch
# database at exactly 0093, then applies every later step one file per transaction in the order of
# docs/club/090/LIVE-MIGRATION-SEQUENCE-090.md (decision L1 (a): the payment schema 0105-0110 and 0114 included, inert),
# then the fourteen 0.9.0 drafts in the reviewed order (0144 last). At 0093, at 0135 and at the end it prints the
# read-only schema fingerprint and compares the last two with a straight build of the same files (club090's way):
# equal means the live path converges on the schema staging will have.
#   PSQL="sudo -u postgres psql" bash supabase/tests/live/live_sequence_090.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_live090; REF=courtbook_live090_ref
FP=supabase/tools/attest/schema_fingerprint.sql
fp() { $PSQL -X -At -d "$1" -f $FP 2>/dev/null | grep -m1 '^schema '; }
for d in $DB $REF; do $PSQL -q -X -d postgres -c "drop database if exists $d" -c "create database $d" >/dev/null 2>&1 || exit 2; done
trap 'for d in $DB $REF; do $PSQL -q -X -d postgres -c "drop database if exists $d" >/dev/null 2>&1; done' EXIT
for d in $DB $REF; do $PSQL -q -X -d $d -v ON_ERROR_STOP=1 -c 'set client_min_messages to warning' -f supabase/tests/supabase_shim.sql >/dev/null || exit 2; done
DRAFTS=$(grep -v '^#' supabase/tests/club090/stage_plan.txt | tail -1 | cut -d' ' -f2- | tr ' ' '\n' | grep -v 0144_ | tr '\n' ' ')
DRAFTS="$DRAFTS supabase/drafts/0144_internal_helper_grants.sql"
apply() { $PSQL -q -X -d "$1" -v ON_ERROR_STOP=1 -1 -c 'set client_min_messages to warning' -f "$2" >/dev/null 2>/tmp/live090.err; }
# 1. live as recorded: every numbered file up to 0093
for f in $(ls supabase/migrations/*.sql | sort); do n=$(basename "$f"); [[ "${n:0:4}" > "0093" ]] && continue
  apply $DB "$f" || { echo "cannot build live at 0093: $n"; cat /tmp/live090.err; exit 2; }; done
echo "live at 0093 built: $(ls supabase/migrations/*.sql | awk -F/ '{print $NF}' | awk '$0 <= "0093~"' | wc -l) files; $(fp $DB)"
# 2. the live steps after 0093, one per transaction, in order
steps=0
for f in $(ls supabase/migrations/*.sql | sort); do n=$(basename "$f"); [[ "${n:0:4}" > "0093" ]] || continue
  if apply $DB "$f"; then steps=$((steps + 1)); echo "ok   $n"; else echo "FAIL $n: $(grep -m1 ERROR /tmp/live090.err)"; exit 1; fi; done
A135=$(fp $DB)
# 3. the 0.9.0 drafts, reviewed order, 0144 last
for f in $DRAFTS; do n=$(basename "$f")
  if apply $DB "$f"; then steps=$((steps + 1)); echo "ok   $n (draft)"; else echo "FAIL $n: $(grep -m1 ERROR /tmp/live090.err)"; exit 1; fi; done
AEND=$(fp $DB)
# 4. the straight build: all numbered files, then the drafts (as staging gets them)
for f in $(ls supabase/migrations/*.sql | sort); do apply $REF "$f" || { echo "ref build failed: $f"; exit 2; }; done
R135=$(fp $REF)
for f in $DRAFTS; do apply $REF "$f" || { echo "ref build failed: $f"; exit 2; }; done
REND=$(fp $REF)
echo "steps applied after 0093: $steps"
echo "at 0135: live path $A135 | straight $R135"
echo "at the end: live path $AEND | straight $REND"
[ "$A135" = "$R135" ] && [ "$AEND" = "$REND" ] && echo "LIVE SEQUENCE 090: PASS (the live path converges on the staging schema)" && exit 0
echo "LIVE SEQUENCE 090: FAIL (fingerprints differ)"; exit 1
