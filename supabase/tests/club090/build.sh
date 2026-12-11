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
DRAFT_LIST="supabase/drafts/0140_club_roles.sql supabase/drafts/0141_club_money.sql supabase/drafts/0142_club_portal_reads.sql supabase/drafts/0143_club_desk.sql supabase/drafts/0145_booking_notes.sql supabase/drafts/0146_late_arrival.sql supabase/drafts/0147_staff_close.sql supabase/drafts/0148_shorten_booking.sql supabase/drafts/0149_reschedule_proposals.sql supabase/drafts/0150_first_owner.sql supabase/drafts/0151_club_customers.sql supabase/drafts/0152_desk_history.sql supabase/drafts/0153_club_onboarding.sql"
[ "${DRAFTS:-all}" = 0140 ] && DRAFT_LIST="supabase/drafts/0140_club_roles.sql"
# DRAFT_0144=1 adds the internal-helper grants draft (sec/090-helper-grants; prove the suites with it applied)
# (11 Dec) only on the complete stage: 0144 revokes helpers that later drafts define (a partial build stops before them)
[ "${DRAFT_0144:-}" = 1 ] && [ "${DRAFTS:-all}" = all ] && [ -z "${DRAFT_UNTIL:-}" ] && DRAFT_LIST="$DRAFT_LIST supabase/drafts/0144_internal_helper_grants.sql"
# DRAFT_UNTIL=NNNN applies only the drafts numbered up to NNNN (onboarding.sh: the fixture clubs exist before 0153 runs)
[ -n "${DRAFT_UNTIL:-}" ] && DRAFT_LIST=$(for f in $DRAFT_LIST; do n=$(basename "$f" | cut -c1-4); if [[ ! "$n" > "$DRAFT_UNTIL" ]]; then echo "$f"; fi; done)
for f in $DRAFT_LIST; do
  q -d $DB -1 -f "$f" >/dev/null 2>&1 || { echo "draft failed: $f"; q -d $DB -1 -f "$f" 2>&1 | grep -m3 ERROR; exit 1; }
done
if [ "${FIXTURE:-1}" = 1 ]; then q -d $DB -f supabase/tests/club090/fixture.sql > /tmp/club090-fixture.log 2>&1 || { grep -m3 ERROR /tmp/club090-fixture.log; exit 1; }; fi
echo "built $DB: 0001–0135, seed, drafts $(for f in $DRAFT_LIST; do basename "$f" | cut -c1-4; done | paste -sd " "), fixture: $($PSQL -X -At -d $DB -c "select count(*) from bookings where club_id::text like 'c9000000-%'") bookings"
