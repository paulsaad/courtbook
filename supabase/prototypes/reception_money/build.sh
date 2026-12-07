#!/usr/bin/env bash
# Builds proto_club_roles (../club_roles/build.sh: roles on a copy of courtbook_test) and adds the reception-money
# prototype. courtbook_test must be candidate 2 (it uses 0127's recorded cutoff). Disposable; never a remote database.
set -euo pipefail
cd "$(dirname "$0")"
../club_roles/build.sh >/dev/null
S=$(mktemp); chmod 644 "$S"; cp "${SCHEMA:-schema.sql}" "$S"   # SCHEMA: another version, for conservation.sh CONTROL=before
# CONTROL=nolock: two desks are not serialized on the booking (M1 in conc.sh must FAIL)
[ "${CONTROL:-}" = nolock ] && sed -i 's/^  perform 1 from bookings where id = p_booking for update;                     -- two desks, one booking: one at a time/  null;/' "$S"
sudo -u postgres psql -X -q -v ON_ERROR_STOP=1 -d proto_club_roles -c "set client_min_messages to warning" -f "$S"; rm -f "$S"
echo "built proto_club_roles + reception money"
