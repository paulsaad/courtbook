#!/usr/bin/env bash
# Puts a scratch copy of courtbook_test back in the photo state BEFORE 0117 (pre-approval, as on staging today) by
# re-applying every migration from 0101 to the last one before 0117, in order (each is re-runnable, as run.sh's 106a
# checks). Used by the suites that keep the 0101/0111 evidence for the version still deployed until 0117 lands.
#   bash supabase/tests/photo/pre0117.sh <scratch database>
set -u
db=$1; PSQL=${PSQL:-psql}
case "$db" in courtbook_test|postgres|template*) echo "refusing to rewrite $db"; exit 2;; esac
for f in $(ls supabase/migrations/*.sql | sort | awk -F/ '$NF >= "0101" && $NF < "0117"'); do
  $PSQL -q -d "$db" -X -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "pre0117: re-applying $f failed"; exit 2; }
done
# the grants as they stood before 0117 (0117 revoked them; re-running the CREATE OR REPLACE keeps the revoked ACL)
$PSQL -q -d "$db" -X -v ON_ERROR_STOP=1 -c "grant execute on function set_player_photo(uuid, bytea, int, int) to service_role;
  grant execute on function approve_player_photo(uuid, int) to authenticated, service_role;
  grant execute on function decline_player_photo(uuid, int, text) to authenticated, service_role" >/dev/null || exit 2
$PSQL -q -d "$db" -X -At -c "select has_function_privilege('service_role', 'public.set_player_photo(uuid,bytea,integer,integer)', 'execute')" | grep -q t \
  || { echo "pre0117: set_player_photo is not back"; exit 2; }
