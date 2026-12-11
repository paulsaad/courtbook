#!/usr/bin/env bash
# Synchronized clock qualification (F-TW1): runs every ci-suites.txt entry with the database server AND every
# client (psql, node, date) moved to the same instant, so server now() and client clocks agree throughout.
#
#   sudo bash supabase/tests/clock/synced_sweep.sh "2026-12-09 21:58:00" ["2026-12-09 05:30:00" ...]
#
# How: one throwaway PostgreSQL cluster (port 54396, socket /tmp/csn/sock) and all clients share ONE libfaketime
# offset from real time (relative mode), so time runs normally from the chosen instant. The suites run on a
# copy of HEAD (git archive) in which the hardcoded socket /var/run/postgresql and the `sudo -u postgres env`
# hops (which drop LD_PRELOAD) are rewritten to reach the throwaway cluster with the same offset. The working
# tree, the real local cluster and every remote stay untouched. Needs: libfaketime, PostgreSQL 16, sudo.
#
# Only instants in the PAST are accepted: with a forward offset, this libfaketime build stops PostgreSQL's
# timers firing on time (lock_timeout 500 ms took 5047 ms; with a backward offset 532 ms, without faketime 533 ms;
# 10 Dec), which made lock-timeout suites fail and the payment simulator hang. Pick the same time of day on an
# earlier date instead.
set -u
FT=/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1; BIN=/usr/lib/postgresql/16/bin
[ -f "$FT" ] || { echo "libfaketime missing (apt-get install faketime)"; exit 2; }
[ $# -ge 1 ] || { echo "usage: $0 'YYYY-MM-DD HH:MM:SS' (UTC) ..."; exit 2; }
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); R=/tmp/csn; PORT=54396; COPY=$(mktemp -d /tmp/synced-sweep.XXXXXX)
trap 'sudo -u postgres $BIN/pg_ctl -D $R/data -m immediate stop >/dev/null 2>&1; rm -rf "$R" "$COPY"' EXIT
chmod 755 "$COPY"   # the node halves run as postgres
git -C "$ROOT" archive HEAD supabase scripts tools .github | tar -x -C "$COPY" || exit 2
cd "$COPY"
grep -rlZ 'host=/var/run/postgresql' supabase/tests | xargs -0 -r sed -i "s#host=/var/run/postgresql#host=$R/sock\&port=$PORT#g"
grep -rlZ 'host=\\/var\\/run\\/postgresql\$' supabase/tests | xargs -0 -r sed -i "s#host=\\\\/var\\\\/run\\\\/postgresql\\\$#host=\\\\/tmp\\\\/csn\\\\/sock\&port=$PORT\$#"
grep -rlZ 'host: "/var/run/postgresql"' supabase/tests | xargs -0 -r sed -i "s#host: \"/var/run/postgresql\"#host: \"$R/sock\", port: $PORT#g"
grep -rlZ 'sudo -u postgres env ' supabase/tests | xargs -0 -r sed -i 's#sudo -u postgres env #sudo -u postgres env LD_PRELOAD="${LD_PRELOAD:-}" FAKETIME="${FAKETIME:-}" FAKETIME_DONT_FAKE_MONOTONIC=1 #g'
sed -i "s#^PGU=\${PGUSER_CMD:-sudo -u postgres}#PGU=\${PGUSER_CMD:-sudo -u postgres env PGHOST=$R/sock PGPORT=$PORT LD_PRELOAD=\${LD_PRELOAD:-} FAKETIME=\${FAKETIME:-} FAKETIME_DONT_FAKE_MONOTONIC=1}#" supabase/tests/ops/backup_restore.sh
if left=$(grep -rln '/var/run/postgresql' supabase/tests | grep -v run_all_local.sh); then echo "unrewritten socket in: $left"; exit 2; fi
total_fail=0
for INST in "$@"; do
  OFF=$(( $(date -ud "$INST" +%s) - $(date -u +%s) ))
  [ "$OFF" -lt 0 ] || { echo "refusing $INST: only past instants (see the header)"; total_fail=1; continue; }
  OUT=/tmp/synced-sweep-out/$(echo "$INST" | tr ' :' '__'); rm -rf "$OUT"; mkdir -p "$OUT"
  sudo -u postgres $BIN/pg_ctl -D $R/data -m immediate stop >/dev/null 2>&1; rm -rf $R; mkdir -p $R/sock; chown -R postgres $R
  sudo -u postgres $BIN/initdb -D $R/data -A trust -U postgres >/dev/null || exit 2
  sudo -u postgres env LD_PRELOAD=$FT FAKETIME="$OFF" FAKETIME_DONT_FAKE_MONOTONIC=1 $BIN/pg_ctl -D $R/data \
    -o "-p $PORT -k $R/sock -c listen_addresses='' -c fsync=off -c max_connections=200" -l $R/log -w start >/dev/null || exit 2
  (
    export PGHOST=$R/sock PGPORT=$PORT PGUSER=postgres PSQL="psql -h $R/sock -p $PORT -U postgres" PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules}
    export LD_PRELOAD=$FT FAKETIME="$OFF" FAKETIME_DONT_FAKE_MONOTONIC=1
    utc="select to_char(now() at time zone 'UTC','YYYY-MM-DD HH24:MI:SS')"
    echo "== $INST UTC: server $(psql -At -c "$utc"), client $(date -u '+%F %T')"
    pass=0; fail=0
    while read -r s; do
      case "$s" in ''|'#'*) continue;; esac
      if timeout 900 bash "supabase/tests/$s" > "$OUT/$(echo "$s" | tr / _).log" 2>&1; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL $s"; fi
    done < supabase/tests/ci-suites.txt
    echo "   ended: server $(psql -At -c "$utc"), client $(date -u '+%F %T'); $pass pass, $fail fail (logs $OUT)"
    [ $fail = 0 ]
  ) || total_fail=1
done
[ $total_fail = 0 ] && echo "SYNCED CLOCK SWEEP: PASS" || { echo "SYNCED CLOCK SWEEP: FAIL"; exit 1; }
