#!/usr/bin/env bash
# 0.9.0 club portal (Track B): builds the local database club090 = every migration (0001–0135) + the demo seed + the
# drafts 0140–0142 (supabase/drafts, never in supabase/migrations) + the synthetic clubs (fixture.sql). LOCAL ONLY:
# refuses any database name but club090*. The website runs against it through the local API (supabase/tests/api).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/build.sh [dbname]
set -euo pipefail
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=${1:-club090}
case "$DB" in club090*) ;; *) echo "refusing: $DB"; exit 2;; esac
q() { $PSQL -X -q -v ON_ERROR_STOP=1 "$@"; }
q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1
q -d $DB -f supabase/tests/supabase_shim.sql >/dev/null 2>&1
q -d $DB -c "alter table auth.users add column if not exists email text" >/dev/null 2>&1
# WS12 (16 Dec night): 0001-0135 here; the 0.9.0 stage files below, through their numbered files (draft_map.sh). Before,
# this loop applied every migration (0136-0153 included) and then looked for the removed drafts, so the build failed.
# Every file in the folder except the reviewed stage files (backend-manifest-090.json: 0136-0149; backend-manifest-0150:
# 0150-0153), which come below in their stage's order: an unexpected extra file is still applied (and changes the schema).
STAGE_FILES=$(python3 -c 'import json; print(" ".join(f["migration"] for m in ("docs/club/090/backend-manifest-090.json", "docs/club/090/backend-manifest-0150.json", "docs/club/090/backend-manifest-0154.json", "docs/club/090/backend-manifest-0156.json", "docs/club/090/backend-manifest-0159.json", "docs/club/090/backend-manifest-0162.json", "docs/club/090/backend-manifest-0163.json", "docs/club/090/backend-manifest-0166.json", "docs/club/090/backend-manifest-0172.json", "docs/club/090/backend-manifest-0170.json", "docs/club/090/backend-manifest-0175.json", "docs/club/090/backend-manifest-0177.json") for f in json.load(open(m))["files"]))')
for f in supabase/migrations/*.sql; do case " $STAGE_FILES " in *" $f "*) continue;; esac
  q -d $DB -1 -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; exit 1; }; done
. supabase/tests/club090/draft_map.sh
q -d $DB -f supabase/seed.sql >/dev/null 2>&1
q -d $DB -c "update clubs set payment_mode = 'at_desk' where slug = 'batroun'" >/dev/null   # as staging
# DRAFTS=0140 stops after the roles draft (cancel_cause.sh puts 0.8.0-era rows in, then applies 0141 itself)
# WS5 (review of #435, round 2): the drafts in the REVIEWED order, the final stage of stage_plan.txt without 0144 (0150
# before 0145; 0144 only with DRAFT_0144=1, last) — the order the promotion proposal applies them in
DRAFT_LIST=$(grep -v '^#' supabase/tests/club090/stage_plan.txt | tail -1 | cut -d' ' -f2- | tr ' ' '\n' | grep -v 0144_ | tr '\n' ' ')
[ "${DRAFTS:-all}" = 0140 ] && DRAFT_LIST="supabase/drafts/0140_club_roles.sql"
# DRAFT_0144=1 adds the internal-helper grants draft (sec/090-helper-grants; prove the suites with it applied)
# (11 Dec) only on the complete stage: 0144 revokes helpers that later drafts define (a partial build stops before them)
# 14 Dec (WS16; Aux's finding in #478): 0144 is now applied BY DEFAULT on the complete stage, so a plain build is the
# final release stage (draft 0144 = numbered 0149, last). Before, it needed DRAFT_0144=1 and a plain build stopped one
# step short. DRAFT_0144=0 keeps the old, pre-0144 stage for the few suites that test that stage on purpose.
[ "${DRAFT_0144:-1}" = 1 ] && [ "${DRAFTS:-all}" = all ] && [ -z "${DRAFT_UNTIL:-}" ] && DRAFT_LIST="$DRAFT_LIST supabase/drafts/0144_internal_helper_grants.sql"
# DRAFT_UNTIL=NNNN applies only the drafts numbered up to NNNN (onboarding.sh: the fixture clubs exist before 0153 runs)
[ -n "${DRAFT_UNTIL:-}" ] && DRAFT_LIST=$(for f in $DRAFT_LIST; do n=$(basename "$f" | cut -c1-4); if [[ ! "$n" > "$DRAFT_UNTIL" ]]; then echo "$f"; fi; done)
# the drafts' reviewed order and selection, applied as their numbered files (the bytes staging applies)
NUMBERED=""; for f in $DRAFT_LIST; do NUMBERED="$NUMBERED $(draft_file "$f")" || exit 3; done
# S9=1 (16 Dec): after the complete s8 stage, stage s9 (0150-0153), the 0.9.0 release stage
[ "${S13:-0}" = 1 ] && S12=1   # S13=1 (19 Dec): stage s13 (0162 coach-independence guard) after s12
[ "${S12:-0}" = 1 ] && S11=1   # S12=1 (18 Dec): stage s12 (0159-0161 coaching) after s11
[ "${S11:-0}" = 1 ] && S10=1   # S11=1 (18 Dec): stage s11 (0156-0158, push release) after s10
[ "${S10:-0}" = 1 ] && S9=1   # S10=1 (17 Dec): stage s10 (0154-0155, Paul's acceptance corrections) after s9
[ "${S9:-0}" = 1 ] && [ "${DRAFTS:-all}" = all ] && [ -z "${DRAFT_UNTIL:-}" ] && NUMBERED="$NUMBERED $(ls supabase/migrations/015[0-3]_*.sql | tr '\n' ' ')"
[ "${S10:-0}" = 1 ] && [ "${DRAFTS:-all}" = all ] && [ -z "${DRAFT_UNTIL:-}" ] && NUMBERED="$NUMBERED $(ls supabase/migrations/015[4-5]_*.sql | tr '\n' ' ')"
[ "${S11:-0}" = 1 ] && [ "${DRAFTS:-all}" = all ] && [ -z "${DRAFT_UNTIL:-}" ] && NUMBERED="$NUMBERED $(ls supabase/migrations/015[6-8]_*.sql | tr '\n' ' ')"
[ "${S12:-0}" = 1 ] && [ "${DRAFTS:-all}" = all ] && [ -z "${DRAFT_UNTIL:-}" ] && NUMBERED="$NUMBERED $(ls supabase/migrations/0159_*.sql supabase/migrations/0160_*.sql supabase/migrations/0161_*.sql | tr '\n' ' ')"
[ "${S13:-0}" = 1 ] && [ "${DRAFTS:-all}" = all ] && [ -z "${DRAFT_UNTIL:-}" ] && NUMBERED="$NUMBERED $(ls supabase/migrations/0162_*.sql | tr '\n' ' ')"
for f in $NUMBERED; do
  q -d $DB -1 -f "$f" >/dev/null 2>&1 || { echo "stage file failed: $f"; q -d $DB -1 -f "$f" 2>&1 | grep -m3 ERROR; exit 1; }
done
DRAFT_LIST=$NUMBERED
if [ "${FIXTURE:-1}" = 1 ]; then q -d $DB -f supabase/tests/club090/fixture.sql > /tmp/club090-fixture.log 2>&1 || { grep -m3 ERROR /tmp/club090-fixture.log; exit 1; }; fi
echo "built $DB: 0001–0135, seed, drafts $(for f in $DRAFT_LIST; do basename "$f" | cut -c1-4; done | paste -sd " "), fixture: $($PSQL -X -At -d $DB -c "select count(*) from bookings where club_id::text like 'c9000000-%'") bookings"
# 14 Dec: say what was built, and keep it on the database (comment) so suites and logs can show the stage they ran on
STAGE=$(case "$DRAFT_LIST" in *0162_s13_internal_helper_grants*) echo "s13 (0162 last)";; *0161_s12_internal_helper_grants*) echo "s12 (0161 last)";; *0158_s11_internal_helper_grants*) echo "s11 (0158 last)";; *0155_s10_internal_helper_grants*) echo "s10 (0155 last)";; *0153_s9_internal_helper_grants*) echo "s9 (0153 last)";; *0149_internal_helper_grants*) echo "final (0149 last)";; *) echo "partial (no 0149)";; esac)
q -d $DB -c "comment on database $DB is 'club090 stage: $STAGE'" >/dev/null 2>&1
echo "built $DB: stage $STAGE, $($PSQL -X -At -d $DB -f supabase/tools/attest/schema_fingerprint.sql 2>/dev/null | grep '^schema ') (s8 = ae0d9b0491245be5e59a8613edd449c6; s9 = backend-manifest-0150.json after_local_build)"
