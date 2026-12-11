#!/usr/bin/env bash
# WS1 (review of #435, round 2): setup_stress.mjs on a scratch copy of club090 (build.sh). LOCAL ONLY. Needs
# track_commit_timestamp = on in the LOCAL cluster (I3/I4 read the commit order); the script says so and stops otherwise.
#   PSQL="sudo -u postgres psql" ROUNDS=40 bash supabase/tests/club090/setup_stress.sh
#   CONTROL=nolock   the set-up check without FOR SHARE on the club row → I3 must FAIL (set-up writes after approval)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_stress_setup
[ "$($PSQL -X -At -d postgres -c 'show track_commit_timestamp')" = on ] || { echo "needs track_commit_timestamp = on (local cluster)"; exit 2; }
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
W=$(mktemp -d); chmod 755 "$W"; cp supabase/tests/club090/setup_stress.mjs "$W/"
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -rf "$W"' EXIT
q() { $PSQL -X -q -At -d $T -c "$1"; }
q "insert into auth.users (id, email) values ('c9000000-0000-4000-8000-00000000a0f2', 'admin2@club090.test'), ('c9000000-0000-4000-8000-00000000a0f3', 'newowner@club090.test')" >/dev/null
q "update profiles set roles = '{player,admin}' where id = 'c9000000-0000-4000-8000-00000000a0f2'" >/dev/null
q "update app_settings set value = 'refused' where key = 'club090.admin_club_changes'" >/dev/null
if [ "${CONTROL:-}" = nolock ]; then
  q "do \$\$ declare d text := pg_get_functiondef('club_setup_admin_as'::regproc); begin if position('and approved_at is null for share;' in d) = 0 then raise exception 'control text not found'; end if; execute replace(d, 'and approved_at is null for share;', 'and approved_at is null; perform pg_sleep(0.01);'); end \$\$" || exit 2
  echo "CONTROL nolock: the set-up check reads the club without FOR SHARE"
fi
sudo -u postgres env STRESS_DB=$T PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} ROUNDS=${ROUNDS:-40} node "$W/setup_stress.mjs"
