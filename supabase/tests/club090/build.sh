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
for f in supabase/migrations/*.sql; do q -d $DB -1 -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; exit 1; }; done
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
# 16 Dec (overnight WS1): on the NUMBERED release (int/pilot-26nov-staging from 233947bb on) the drafts were renamed into
# supabase/migrations (0136–0149) and supabase/drafts no longer exists, so every club090 suite stopped here with "draft
# failed". The numbered migrations above already ARE the final stage (same schema fingerprint): apply no draft.
if [ ! -d supabase/drafts ] && [ -f supabase/migrations/0149_internal_helper_grants.sql ]; then
  [ "${DRAFTS:-all}" = all ] && [ -z "${DRAFT_UNTIL:-}" ] && [ "${DRAFT_0144:-1}" = 1 ] || { echo "numbered release: partial stages (DRAFTS, DRAFT_UNTIL, DRAFT_0144=0) need the drafts commit"; exit 2; }
  DRAFT_LIST="supabase/migrations/0149_internal_helper_grants.sql(numbered)"; NUMBERED=1
fi
for f in $DRAFT_LIST; do
  [ "${NUMBERED:-0}" = 1 ] && break
  q -d $DB -1 -f "$f" >/dev/null 2>&1 || { echo "draft failed: $f"; q -d $DB -1 -f "$f" 2>&1 | grep -m3 ERROR; exit 1; }
done
if [ "${FIXTURE:-1}" = 1 ]; then q -d $DB -f supabase/tests/club090/fixture.sql > /tmp/club090-fixture.log 2>&1 || { grep -m3 ERROR /tmp/club090-fixture.log; exit 1; }; fi
echo "built $DB: 0001–0135, seed, drafts $(for f in $DRAFT_LIST; do basename "$f" | cut -c1-4; done | paste -sd " "), fixture: $($PSQL -X -At -d $DB -c "select count(*) from bookings where club_id::text like 'c9000000-%'") bookings"
# 14 Dec: say what was built, and keep it on the database (comment) so suites and logs can show the stage they ran on
STAGE=$(case "$DRAFT_LIST" in *0144_internal_helper_grants*) echo "final (0144 last)";; *0149_internal_helper_grants*) echo "final (numbered release, 0149 last)";; *) echo "partial (no 0144)";; esac)
q -d $DB -c "comment on database $DB is 'club090 stage: $STAGE'" >/dev/null 2>&1
echo "built $DB: stage $STAGE, $($PSQL -X -At -d $DB -f supabase/tools/attest/schema_fingerprint.sql 2>/dev/null | grep '^schema ') (final release stage = ae0d9b0491245be5e59a8613edd449c6)"
