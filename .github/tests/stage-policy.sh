#!/usr/bin/env bash
# 11 Dec: the database-stage step's decision, run for real with stub `gh` and `node`: consistent goes on, stale stops,
# unknown stops a real build and only warns in checks_only. Uncertainty is never a pass.
set -uo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
python3 - "$root/.github/workflows/mobile-build.yml" > "$work/step.sh" <<'PY'
import sys, yaml
w = yaml.safe_load(open(sys.argv[1]))
st = next(s for s in w["jobs"]["database-stage"]["steps"] if "stage-record-check.mjs" in (s.get("run") or ""))
print(st["run"].replace("${{ github.repository }}", "owner/repo"))
PY
mkdir -p "$work/bin"; printf '#!/bin/sh\necho "[]"\n' > "$work/bin/gh"; printf '#!/bin/sh\nexit "$NODE_RC"\n' > "$work/bin/node"; chmod +x "$work/bin/"*
pass=0; fail=0
case_() { local rc; (cd "$work" && PATH="$work/bin:$PATH" RUNNER_TEMP="$work" NODE_RC=$2 CHECKS_ONLY=$3 bash -e step.sh >/dev/null 2>&1); rc=$?
  if [ "$rc" = "$4" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1 [got $rc want $4]"; fi; }
case_ "consistent, real build: goes on" 0 false 0
case_ "consistent, checks_only: goes on" 0 true 0
case_ "stale, real build: stops" 1 false 1
case_ "stale, checks_only: stops too" 1 true 1
case_ "unknown, real build: STOPS" 3 false 1
case_ "unknown, checks_only: warns and goes on" 3 true 0
case_ "a crash of the checker (any other code), checks_only: stops" 2 true 1
echo "stage-policy: $pass ok, $fail failed"; [ "$fail" = 0 ]
