#!/usr/bin/env bash
# Website ↔ database stage compatibility (review of #61, 25 Nov). LOCAL ONLY: never touches staging.
#
# For each "<website commit>:<stage>:<reference stage>" argument: every Supabase call in that website's src/ (tests
# excluded) — .from() chains with their select lists, embeds, filters, order, insert/update/upsert keys and delete, and
# .rpc() with its argument names — is checked against a scratch database migrated to <stage> (0001..<stage> from this
# checkout, on the repository's Supabase shim): the relation or function exists, every column exists, the privilege is
# granted (table or column level) to anon, authenticated and service_role, RLS has a permissive policy for the command,
# and an rpc signature takes exactly those argument names with EXECUTE granted. Any verdict that differs from the
# reference stage is reported. A call the extractor cannot read (a function name, row or arguments that are not
# literals) must be covered by a reviewed entry in manual.json, bound to the reviewed source by fingerprint, or the run
# FAILS (resolve.py; resolve-controls.sh plants unaccounted calls, and edits reviewed ones in place, and requires that failure). controls.json are deliberately wrong calls that must be caught.
# Limit: RLS is checked for the presence of a permissive policy, not for whether its condition admits the caller's rows.
#
#   REPO_ROOT=$PWD bash .github/tests/website-stage-compat/run.sh 59a2f11:0089:0086 6e499a5:0089:0092 ...
#   F1 (#101): its two move calls are resolved by name (see the python block). F1's 8-argument call is checked whenever
#   both stages are 0099 or later (F1_SQL=1 forces it).
# Needs: local PostgreSQL (psql as the postgres user through sudo), node, and npm ci (for typescript).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=${REPO_ROOT:-$(cd "$here/../../.." && pwd)}
work=$(mktemp -d); chmod 755 "$work"; export CATALOG_DIR=$work
trap 'rm -rf "$work"' EXIT
PSQL="sudo -u postgres psql -X -q"
stages=$(for a in "$@"; do IFS=: read -r _ s r <<<"$a"; echo "$s"; echo "$r"; done | sort -u)
for S in $stages; do
  db=compat_$S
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
  $PSQL -At -d $db -f /dev/stdin <"$here/catalog.sql" >"$work/cat_$S.json"
  $PSQL -d postgres -c "drop database $db" >/dev/null 2>&1
done
# the controls run on the newest stage built (they hold at any stage from 0092 on; they used to be pinned to 0092)
cstage=$(printf '%s\n' $stages | sort | tail -1)
python3 "$here/check.py" "$here/controls.json" "$cstage" "$cstage" >"$work/controls.txt" 2>&1 || true
grep -q "MISSING at this stage (relation, column or function): 2" "$work/controls.txt" \
  && grep -q "refused for the role the call uses .*: 3" "$work/controls.txt" \
  || { echo "CONTROLS NOT CAUGHT — the checker is not trustworthy:"; cat "$work/controls.txt"; exit 2; }
echo "controls: all deliberately wrong calls caught"
bad=0
for a in "$@"; do
  IFS=: read -r ref s r <<<"$a"
  # F1's 8-argument move exists from 0099 on (integrated 28 Nov): when both stages have it, its call is checked too
  if [[ "$s" > "0098" && "$r" > "0098" ]]; then export F1_SQL=1; else unset F1_SQL; fi
  mkdir -p "$work/$ref"; git -C "$root" archive "$ref" src | tar -x -C "$work/$ref"
  REPO_ROOT=$root node "$here/extract.mjs" "$work/$ref/src" >"$work/$ref.raw.json"
  # every call the extractor could not read must be covered by the reviewed mapping (resolve.py), or the run fails
  if ! python3 -B "$here/resolve.py" "$work/$ref.raw.json" "$here/manual.json" "$work/cat_$s.json" "$work/$ref/src" "$work/$ref.json"; then
    bad=1; continue
  fi
  if [ -z "${controls_done:-}" ]; then   # once per run: planted unaccounted calls must make resolve.py fail
    REPO_ROOT=$root bash "$here/resolve-controls.sh" "$work/$ref/src" "$work/cat_$s.json" || exit 2
    controls_done=1
  fi
  out=$(python3 "$here/check.py" "$work/$ref.json" "$s" "$r"); echo "$out"
  echo "$out" | grep -E "^- (MISSING|REGRESSION|refused|needs)" | grep -vq ": 0$" && bad=1
done
exit $bad
