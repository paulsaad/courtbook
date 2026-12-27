#!/usr/bin/env bash
# App ↔ database stage compatibility (2 Dec). LOCAL ONLY: never touches staging or live.
#
# The website's checker (../website-stage-compat, #160) applied to the app: every Supabase call in mobile/app, lib,
# components and shared (tests excluded) is checked against a scratch database migrated to <stage>, with the same
# extractor (extract.mjs), the same fail-closed accounting of calls it cannot read (resolve.py, with this folder's
# reviewed manual.json) and the same verdicts (check.py). Store builds talk to the LIVE database, so this says which
# migrations live needs before an app build may ship.
#
# One app-specific step: lib/crash.ts holds a list of database function NAMES used only to keep them in scrubbed crash
# report URLs (API_SEGMENTS). They are names, not calls; the copy checked here has that one list emptied, after
# proving it contains no call. Every other function-name string still has to be an accounted call (resolve.py rule 3).
#
#   REPO_ROOT=$PWD bash .github/tests/mobile-stage-compat/run.sh HEAD:<stage>:<reference stage> ...
# Needs: local PostgreSQL (psql as the postgres user through sudo), node, and npm ci at the repository root (typescript).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=${REPO_ROOT:-$(cd "$here/../../.." && pwd)}
web="$root/.github/tests/website-stage-compat"
work=$(mktemp -d); chmod 755 "$work"; export CATALOG_DIR=$work
trap 'rm -rf "$work"' EXIT
PSQL="sudo -u postgres psql -X -q"

stages=$(for a in "$@"; do IFS=: read -r _ s r <<<"$a"; echo "$s"; echo "$r"; done | sort -u)
for S in $stages; do
  db=mcompat_$S
  $PSQL -d postgres -c "drop database if exists $db" -c "create database $db" >/dev/null 2>&1
  $PSQL -d $db -v ON_ERROR_STOP=1 -f /dev/stdin <"$root/supabase/tests/supabase_shim.sql" >/dev/null
  for f in $(ls "$root"/supabase/migrations/*.sql | sort); do
    n=$(basename "$f"); [[ "${n:0:4}" > "$S" ]] && continue
    $PSQL -d $db -v ON_ERROR_STOP=1 -1 -f /dev/stdin <"$f" >/dev/null || { echo "stage $S: $n failed"; exit 2; }
  done
  # WS35 (11 Dec): STAGE_PLAN=<file> of lines "<label> <draft path> ...": a stage named by a label (letters first, so
  # every numbered migration sorts below it and is applied) then gets those drafts, in that order, each in its own
  # transaction. Intermediate 0.9.0 release stages, local only; without STAGE_PLAN nothing changes.
  if [ -n "${STAGE_PLAN:-}" ]; then
    for d in $(awk -v s="$S" '$1 == s && $1 !~ /^#/ { for (i = 2; i <= NF; i++) print $i }' "$STAGE_PLAN"); do
      $PSQL -d $db -v ON_ERROR_STOP=1 -1 -f /dev/stdin <"$root/$d" >/dev/null || { echo "stage $S: $d failed"; exit 2; }
    done
  fi
  $PSQL -At -d $db -f /dev/stdin <"$web/catalog.sql" >"$work/cat_$S.json"
  $PSQL -d postgres -c "drop database $db" >/dev/null 2>&1
done

# The app's tree at <ref>, as the checker reads it.
tree() {  # tree <ref> <dir>
  mkdir -p "$2"; git -C "$root" archive "$1" mobile/app mobile/lib mobile/components mobile/shared | tar -x -C "$2"
  mv "$2/mobile/"* "$2/" && rmdir "$2/mobile"
  python3 - "$2/lib/crash.ts" <<'PY'
import re, sys
p = sys.argv[1]; s = open(p, encoding="utf-8").read()
m = re.search(r"export const API_SEGMENTS = new Set\(\[(.*?)\]\);", s, re.S)
if not m: sys.exit("crash.ts: API_SEGMENTS list not found; review this step")
if re.search(r"\.rpc\(|\.from\(|\brpc\(", m.group(1)): sys.exit("crash.ts: API_SEGMENTS contains a call; review this step")
open(p, "w", encoding="utf-8").write(s[:m.start()] + "export const API_SEGMENTS = new Set<string>([]);" + s[m.end():])
PY
}
# extract + resolve: <src dir> <stage> <out.json>; fails if any call is unaccounted
resolve() {
  TS_ROOT=$root REPO_ROOT=$root node "$web/extract.mjs" "$1" >"$1.raw.json"
  python3 -B "$web/resolve.py" "$1.raw.json" "$here/manual.json" "$work/cat_$2.json" "$1" "$3"
}

# Controls, once, on the newest stage: three deliberately wrong calls must each be caught.
cstage=$(printf '%s\n' $stages | sort | tail -1)
c=$work/control; tree HEAD "$c/base"
plant() {  # plant <name> <file> <line to append> <expected text> <how: resolve|check>
  rm -rf "$c/$1"; cp -r "$c/base" "$c/$1"; printf '\n%s\n' "$3" >>"$c/$1/$2"
  if [ "$5" = resolve ]; then
    out=$(resolve "$c/$1" "$cstage" "$c/$1.json" 2>&1) && { echo "CONTROL $1 NOT CAUGHT (resolve passed)"; exit 2; }
  else
    resolve "$c/$1" "$cstage" "$c/$1.json" >/dev/null 2>&1 || { echo "CONTROL $1: resolve failed instead"; exit 2; }
    out=$(python3 "$web/check.py" "$c/$1.json" "$cstage" "$cstage")
  fi
  echo "$out" | grep -q "$4" || { echo "CONTROL $1 NOT CAUGHT:"; echo "$out"; exit 2; }
}
plant wrapper lib/safety.ts 'export const __planted = () => rpc("block_player", { p_wrong: 1 });' 'UNMAPPED wrapper call' resolve
# 27 Dec: a wrapper call in an entry's 'also' file (DeleteAccount.tsx's own bound rpc) is re-read too
plant also components/DeleteAccount.tsx 'export const __planted = () => rpc("block_player", { p_wrong: 1 });' 'UNMAPPED wrapper call' resolve
plant name lib/gameActions.ts 'export const __planted = { fn: "admin_suspend", args: {} };' 'UNACCOUNTED function name "admin_suspend"' resolve
plant missing lib/games.ts 'export const __planted = () => supabase.rpc("planted_no_such_function", {});' 'planted_no_such_function' check
# Paul (16 Dec): the 0.9.0 registration calls are read by the checker itself (no reviewed mapping): a call with a key the
# function does not take, and one to a function the stage does not have, must each be caught there
plant regkey lib/clubApplications.ts 'export const __planted = (c: RpcClient) => c.rpc("club_application_submit", { p_id: null, p_wrong: 1 });' 'p_wrong' check
plant regfn lib/clubApplications.ts 'export const __planted = (c: RpcClient) => c.rpc("club_application_delete", { p_id: null });' 'club_application_delete' check
echo "controls: all deliberately wrong app calls caught"

bad=0
for a in "$@"; do
  IFS=: read -r ref s r <<<"$a"
  t=$work/app-$s-$r; tree "$ref" "$t"
  resolve "$t" "$s" "$t.json" || { bad=1; continue; }
  out=$(python3 "$web/check.py" "$t.json" "$s" "$r"); echo "${out/\#\# app-$s-$r.json/## app}"
  echo "$out" | grep -E "^- (MISSING|REGRESSION|refused|needs)" | grep -vq ": 0$" && bad=1
done
exit $bad
