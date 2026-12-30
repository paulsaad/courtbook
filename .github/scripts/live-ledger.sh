#!/usr/bin/env bash
# Starts production's own list of applied files, release_meta.applied, ONCE: only on a database without the staging
# marker, without such a list, and whose structure is exactly 0077 or 0093 (live-identify.sh). Changes nothing else.
#   live-ledger.sh <db>
set -uo pipefail
db=${1:?db}; here=$(cd "$(dirname "$0")" && pwd); stop() { echo "::error::$1"; exit 1; }
q() { psql "$db" -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }
[ "$(q "select to_regclass('staging_meta.applied') is null" 2>/dev/null)" = t ] || stop "the staging marker is present, or no answer: not production. Nothing done."
[ "$(q "select to_regnamespace('release_meta') is null")" = t ] || stop "release_meta already exists. Nothing done."
out=$(bash "$here/live-identify.sh" "$db"); echo "$out"
s=$(sed -n 's/^STRUCTURE exact: \([0-9]\{4\}\).*/\1/p' <<<"$out")
case "$s" in 0077|0093) ;; *) stop "production is not exactly at 0077 or 0093. Nothing done. Report the differences above." ;; esac
rows=$(for f in "$here"/../../supabase/migrations/*.sql; do n=$(basename "$f"); [ "${n:0:4}" \> "$s" ] || printf "('%s', '', '%s')," "$n" "${GITHUB_RUN_ID:-local}"; done)
psql "$db" -X -q -1 -v ON_ERROR_STOP=1 <<SQL || stop "the list could not be created; nothing was changed (one transaction)."
create schema release_meta;
create table release_meta.applied (name text primary key check (name ~ '^[0-9]{4}_[a-z0-9_]+\.sql\$'), applied_at timestamptz not null default now(), sha text not null, run_id text not null);
alter table release_meta.applied enable row level security;
revoke all on schema release_meta from public, anon, authenticated, service_role;
revoke all on release_meta.applied from public, anon, authenticated, service_role;
comment on table release_meta.applied is 'Production: every migration file applied, by whom (run) and from which commit. Written only by live-ledger.sh and live-apply.sh.';
insert into release_meta.applied (name, sha, run_id) values ${rows%,};
SQL
echo "LEDGER started at $s with $(q "select count(*) from release_meta.applied") files"
