#!/usr/bin/env bash
# The backup's data dump and the source's verification read ONE consistent PostgreSQL snapshot (28 Dec, after staging
# backups 52274494287 and 52288324609 refused faithful copies: workers wrote between the dump and the fingerprints).
#
#   backup-snapshot-dump.sh <db url> <backup dir> <work dir> <repo root> <source: staging|live>
#
# 1. One read-only session opens a REPEATABLE READ transaction and exports its snapshot (pg_export_snapshot).
# 2. In that same transaction it writes the source's fingerprints (db-snapshot.sql), its security detail
#    (db-security-detail.sql), the permissions script kept in the backup (db-security-restore.sql) and, for staging,
#    the migration stage line.
# 3. While the transaction is still open, the data is dumped with the Supabase CLI 3.2.0 data script, verbatim
#    (.github/scripts/supabase-cli-3.2.0-dump-data.sh = supabase/tests/ops/fixtures/supabase-cli-3.2.0/dump_data.sh, the env `supabase db dump --data-only --use-copy
#    -x storage.buckets_vectors -x storage.vector_indexes` builds), plus --snapshot=<that snapshot>: every row it
#    writes is the database exactly as the fingerprints saw it. A booking and its payment written in one transaction
#    are both in it or both not, and both sides of the comparison agree.
# 4. The transaction ends (commit of a read-only transaction: nothing is written).
# Every connection is read only (PGOPTIONS) and uses the caller's TLS settings (PGSSLMODE / PGSSLROOTCERT).
# Fails, writing nothing usable, if any step fails, if pg_dump's major version is older than the server's, or if the
# snapshot can't be shared.
set -euo pipefail
url=$1; out=$2; work=$3; root=$4; source=$5
cd "$root"
export PGOPTIONS="-c default_transaction_read_only=on"
mkdir -p "$out" "$work"

# the connection for pg_dump comes from the URL as libpq's own variables (the CLI script reads PGHOST etc.)
eval "$(python3 -I - "$url" <<'PY'
import shlex, sys, urllib.parse as u
p = u.urlsplit(sys.argv[1])
q = dict(u.parse_qsl(p.query))
v = {"PGHOST": p.hostname or "", "PGPORT": str(p.port or 5432), "PGUSER": u.unquote(p.username or ""),
     "PGPASSWORD": u.unquote(p.password or ""), "PGDATABASE": (p.path or "/postgres").lstrip("/") or "postgres"}
if "host" in q: v["PGHOST"] = q["host"]          # a socket directory given as ?host= (local rehearsal)
for k, val in v.items():
    print(f"export {k}={shlex.quote(val)}")
PY
)"

# TLS as psql reports it (the workflow sets REQUIRE_TLS=1 with PGSSLMODE=verify-full and the reviewed CA; a local
# rehearsal leaves it unset): stop before reading anything unless the connection is encrypted and verified
if [ "${REQUIRE_TLS:-}" = 1 ]; then
  tls=$(psql "$url" -X -c '\conninfo' 2>&1 | grep -ioE 'SSL connection \(protocol: [^,)]*|SSL Connection *\| *true' | head -1 || true)
  [ -n "$tls" ] || { echo "::error::The source connection is not encrypted and verified. Nothing kept."; exit 1; }
  echo "source TLS (verify-full): $tls"
fi
server=$(psql "$url" -X -At -v ON_ERROR_STOP=1 -c "show server_version_num")
client=$(pg_dump --version | grep -oE '[0-9]+' | head -1)
[ "$client" -ge "$((server / 10000))" ] || { echo "::error::pg_dump $client is older than the source's Postgres $((server / 10000)); nothing kept."; exit 1; }

# the session that holds the snapshot; its output goes to a log we read for the markers
fifo=$work/snapshot.in; log=$work/snapshot.log; rm -f "$fifo" "$log"; mkfifo "$fifo"
psql "$url" -X -q -At -v ON_ERROR_STOP=1 < "$fifo" > "$log" 2>&1 &
holder=$!
exec 7> "$fifo"
say() { printf '%s\n' "$1" >&7 2>/dev/null || true; }   # await reports a session that no longer reads
await() {  # await <marker>: the session printed it, or it ended (failure)
  for _ in $(seq 1 3600); do
    grep -qxF "$1" "$log" 2>/dev/null && return 0
    kill -0 "$holder" 2>/dev/null || { echo "::error::the snapshot session ended early:"; sed -E "s/'[^']*'/'…'/g" "$log" | grep -m5 -E 'ERROR|FATAL' || true; return 1; }
    sleep 0.2
  done
  echo "::error::the snapshot session did not answer"; return 1
}
cleanup() { exec 7>&- 2>/dev/null || true; kill "$holder" 2>/dev/null || true; rm -f "$fifo"; }
trap cleanup EXIT

say "begin isolation level repeatable read read only;"
say "\\echo SNAPSHOT"
say "select pg_export_snapshot();"
say "\\echo EXPORTED"
await EXPORTED
snap=$(sed -n '/^SNAPSHOT$/{n;p;q}' "$log")
echo "$snap" | grep -qE '^[0-9A-F]+-[0-9A-F]+-[0-9]+$' || { echo "::error::no snapshot id (got: $snap)"; exit 1; }
echo "snapshot $snap"

# the source's checks, in the snapshot's own transaction (the files are read as psql scripts, \pset included)
say "\\o $work/source.txt"
say "\\i $root/.github/scripts/db-snapshot.sql"
say "\\o $work/source-security.txt"
say "\\i $root/.github/scripts/db-security-detail.sql"
say "\\o $out/security.sql"
say "\\i $root/.github/scripts/db-security-restore.sql"
say "\\o"
if [ "$source" = staging ]; then
  say "\\pset tuples_only on"
  say "\\pset format unaligned"
  say "\\echo STAGE"
  say "select count(*) || ' applied, last ' || coalesce(max(name), 'none') from staging_meta.applied where name ~ '^[0-9]{4}_[a-z0-9_]+[.]sql\$';"
fi
say "\\echo CHECKED"
await CHECKED

# the data, from that snapshot (the transaction above is still open)
EXCL='information_schema|pg_*|graphql|graphql_public|pgsodium|pgsodium_masks|pgtle|repack|tiger|tiger_data|timescaledb_*|_timescaledb_*|topology|vault|etl|extensions|pgbouncer|realtime|supabase_migrations|_analytics|_realtime|_supavisor'
INCLUDED_SCHEMAS='*' EXCLUDED_SCHEMAS="$EXCL" \
  EXTRA_FLAGS="--exclude-table \"storage\".\"buckets_vectors\" --exclude-table \"storage\".\"vector_indexes\" --snapshot=$snap" \
  bash "$root/.github/scripts/supabase-cli-3.2.0-dump-data.sh" > "$out/data.sql"

# still the same snapshot? (the session is alive and its transaction open)
trap '' PIPE   # a session that has gone is reported by await below, not by a silent broken pipe
say "\\echo STILL"
say "select pg_current_snapshot() is not null;"
say "commit;"
say "\\echo DONE"
await DONE
exec 7>&-; wait "$holder" || { echo "::error::the snapshot session failed at its end"; exit 1; }

[ "$source" = staging ] && echo "source stage: $(sed -n '/^STAGE$/{n;p;q}' "$log")"
echo "data dumped from snapshot $snap: $(wc -c < "$out/data.sql") bytes; the source's checks read the same snapshot"
