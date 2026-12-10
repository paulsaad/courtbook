#!/usr/bin/env bash
# F-BK1: one database snapshot for the backup's data dump AND its source fingerprint, so a write during the backup
# (the deletion worker's heartbeat, run 23) can never make them differ, and no mixture of states is ever accepted.
#   backup-snapshot.sh open  <dir>   a read-only repeatable-read session exports a snapshot and is kept open
#                                    (prints the id; files in <dir>, mode 700); needs DB_URL
#   backup-snapshot.sh close <dir>   ends that session (nothing was written; the transaction is rolled back)
#   backup-snapshot.sh dump  <dir> <out.sql>   the Supabase CLI's own data-dump script (its --dry-run, so the same
#                                    exclusions as `supabase db dump --data-only`), with --snapshot added, run once
# The fingerprint reads at the snapshot with RO_SNAPSHOT=<id> .github/scripts/ro-psql. An exported snapshot can be
# imported only while its session is open, on the same server: open → fingerprint and dump → close.
set -uo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
cmd=${1:-}; dir=${2:-}
[ -n "$dir" ] || { echo "usage: backup-snapshot.sh open|close|dump <dir> [out]" >&2; exit 2; }
case "$cmd" in
open)
  : "${DB_URL:?DB_URL}"
  mkdir -p "$dir" && chmod 700 "$dir"
  rm -f "$dir/in"; mkfifo -m 600 "$dir/in"
  # a writer that never writes keeps the pipe open between commands, so the session waits instead of ending
  sleep 21600 > "$dir/in" & echo $! > "$dir/keep.pid"
  "$here/ro-psql" "$DB_URL" -q -At -v ON_ERROR_STOP=1 < "$dir/in" > "$dir/out" 2> "$dir/err" & echo $! > "$dir/psql.pid"
  printf 'select pg_export_snapshot();\n' > "$dir/in"
  for _ in $(seq 1 300); do
    id=$(grep -m1 -E '^[0-9A-F]{8}-[0-9A-F]{8}-[0-9]+$' "$dir/out" 2>/dev/null) && [ -n "$id" ] && break
    kill -0 "$(cat "$dir/psql.pid")" 2>/dev/null || break
    sleep 0.1
  done
  if [ -z "${id:-}" ]; then echo "::error::The backup snapshot could not be exported ($(head -c 300 "$dir/err" | tr '\n' ' ')). Nothing kept." >&2; "$0" close "$dir" >/dev/null 2>&1; exit 1; fi
  echo "$id" > "$dir/id"; echo "$id" ;;
close)
  [ -p "$dir/in" ] && printf 'rollback;\n\\q\n' > "$dir/in" 2>/dev/null
  [ -f "$dir/keep.pid" ] && kill "$(cat "$dir/keep.pid")" 2>/dev/null
  [ -f "$dir/psql.pid" ] && { for _ in $(seq 1 50); do kill -0 "$(cat "$dir/psql.pid")" 2>/dev/null || break; sleep 0.1; done; kill "$(cat "$dir/psql.pid")" 2>/dev/null; }
  rm -f "$dir/in" "$dir/keep.pid" "$dir/psql.pid" "$dir/out" "$dir/err"
  echo "backup snapshot session closed" ;;
dump)
  out=${3:?out}; id=$(cat "$dir/id" 2>/dev/null)
  [[ "${id:-}" =~ ^[0-9A-F]{8}-[0-9A-F]{8}-[0-9]+$ ]] || { echo "::error::No open backup snapshot. Nothing kept." >&2; exit 1; }
  kill -0 "$(cat "$dir/psql.pid" 2>/dev/null)" 2>/dev/null || { echo "::error::The snapshot's session has ended. Nothing kept." >&2; exit 1; }
  umask 077
  raw="$dir/dryrun.txt"; script="$dir/dump-data.sh"
  # the CLI prints the script it would run (it holds the connection's password: private files, never printed)
  if [ -n "${DRYRUN_FILE:-}" ]; then cp "$DRYRUN_FILE" "$raw"     # tests: a recorded dry run
  else supabase db dump --db-url "$DB_URL" -f "$dir/unused.sql" --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes" --dry-run > "$raw" 2>/dev/null \
         || { echo "::error::supabase db dump --dry-run failed. Nothing kept." >&2; rm -f "$raw"; exit 1; }; fi
  sed -n '/^#!\/usr\/bin\/env bash$/,/^echo "RESET ALL;"$/p' "$raw" > "$script"; rm -f "$raw"
  n=$(grep -c '^pg_dump \\$' "$script")
  [ "$n" = 1 ] && grep -q '^echo "RESET ALL;"$' "$script" && grep -q -- '--data-only' "$script" \
    || { echo "::error::The CLI's dump script is not the expected shape ($n pg_dump lines): refusing to change it. Nothing kept." >&2; rm -f "$script"; exit 1; }
  sed -i "s/^pg_dump \\\\\$/pg_dump --snapshot '$id' \\\\/" "$script"
  grep -q "^pg_dump --snapshot '$id' \\\\\$" "$script" || { echo "::error::Could not add the snapshot to the dump. Nothing kept." >&2; rm -f "$script"; exit 1; }
  # where pg_dump runs: PG_DUMP_IMAGE (the CLI's own Postgres image, so pg_dump matches the server, with the reviewed
  # CA mounted) or, for local tests, this machine
  if [ -n "${PG_DUMP_IMAGE:-}" ]; then
    docker run --rm --network host -e PGSSLMODE -e PGSSLROOTCERT=/ca/root.crt -v "$PGSSLROOTCERT:/ca/root.crt:ro" \
      -v "$script:/dump-data.sh:ro" "$PG_DUMP_IMAGE" bash /dump-data.sh > "$out" 2> "$dir/dump.err"
  else bash "$script" > "$out" 2> "$dir/dump.err"; fi
  rc=$?; rm -f "$script"
  [ $rc = 0 ] || { echo "::error::The data dump at the snapshot failed ($(grep -m1 -i error "$dir/dump.err" | head -c 200)). Nothing kept." >&2; exit 1; }
  grep -q '^RESET ALL;$' "$out" || { echo "::error::The data dump is incomplete. Nothing kept." >&2; exit 1; }
  echo "data dumped at snapshot $id: $(grep -c '' "$out") lines" ;;
*) echo "usage: backup-snapshot.sh open|close|dump <dir> [out]" >&2; exit 2 ;;
esac
