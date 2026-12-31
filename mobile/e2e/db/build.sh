#!/usr/bin/env bash
# Builds the DISPOSABLE local database courtbook_test at one migration stage and starts the local Supabase API on it
# (supabase/tests/api/start.sh: PostgREST + proxy on 127.0.0.1). LOCAL ONLY: the database is reached through the local
# socket as the postgres OS user; start.sh refuses any other target; nothing here knows a staging or live address.
#   bash mobile/e2e/db/build.sh <0122|0123|0125|0126>      (from the repository root)
set -eu
cd "$(dirname "$0")/../../.."
stage=${1:?stage}
PSQL=${PSQL:-"sudo -u postgres psql"}
DB=courtbook_test
case "${PGHOST:-}" in ""|/var/run/postgresql|/tmp) ;; *) echo "refusing: PGHOST=$PGHOST is not a local socket"; exit 2;; esac
for v in SUPABASE_URL EXPO_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_URL DATABASE_URL; do
  val=${!v:-}; case "$val" in ""|http://127.0.0.1*|http://localhost*|postgresql:///*) ;; *) echo "refusing: $v points to a non-local target"; exit 2;; esac
done
extra=$(python3 - "$stage" <<'PY'
import json, sys
p = json.load(open("mobile/e2e/db/pins.json"))["stages"].get(sys.argv[1])
if not isinstance(p, list): print("ERR " + (p or "unknown stage")); sys.exit(0)
# 13 Dec: a "manifest" stage (090m) builds THIS tree's drafts and only if every byte is the reviewed manifest's (Aux found
# that 090s8 pins the drafts of 27f50c49, older than the reviewed backend): same files, same order, same sha256.
if any(x.get("manifest") for x in p):
    import hashlib
    m = json.load(open("docs/club/090/backend-manifest-090.json"))["files"]
    if [x["file"] for x in p] != [f["draft"] for f in m]: print("ERR the manifest stage's files differ from docs/club/090/backend-manifest-090.json"); sys.exit(0)
    for f in m:
        if hashlib.sha256(open(f["draft"], "rb").read()).hexdigest() != f["sha256"]: print("ERR " + f["draft"] + " is not the reviewed byte content (manifest sha256)"); sys.exit(0)
print(" ".join(("LOCAL:" if x.get("local") else x["sha"] + ":") + x["file"] for x in p))
PY
)
case "$extra" in ERR*) echo "stage $stage unavailable: ${extra#ERR }"; exit 3;; esac
tmp=$(mktemp -d); chmod 755 "$tmp"; trap 'rm -rf "$tmp"' EXIT
files=()
for e in $extra; do
  sha=${e%%:*}; f=${e#*:}
  if [ "$sha" = LOCAL ]; then out="$tmp/$(basename "$f")"; cp "$f" "$out"; chmod 644 "$out"; files+=("$out"); continue; fi
  git cat-file -e "$sha" 2>/dev/null || git fetch -q origin "$sha" 2>/dev/null || { echo "pinned commit $sha not available"; exit 3; }
  out="$tmp/$(basename "$f")"; git show "$sha:$f" > "$out"; chmod 644 "$out"; files+=("$out")
done
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null
for f in $(ls supabase/migrations/*.sql | sort) "${files[@]}"; do
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$tmp/err" || { echo "MIGRATION FAILED: $f"; tail -3 "$tmp/err"; exit 1; }
done
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null
echo "stage $stage: migrations + seed OK (${#files[@]} pinned draft file(s))"
PSQL="$PSQL" bash supabase/tests/api/start.sh >/tmp/courtbook-api-start.log 2>&1 || { cat /tmp/courtbook-api-start.log; exit 2; }
chmod 644 /tmp/courtbook-api/env
echo "local API up"
