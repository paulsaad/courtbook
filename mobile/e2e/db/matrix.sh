#!/usr/bin/env bash
# The migration compatibility matrix (§16): builds each stage, runs the harness, and prints one table.
#   bash mobile/e2e/db/matrix.sh            (from the repository root; local only; ~1 min per stage)
set -u
cd "$(dirname "$0")/../../.."
stages=${STAGES:-"0122 0123 0124 0125 0126"}
for s in $stages; do
  rm -f /tmp/native-db/$s.json      # never report an earlier run's result for this stage
  if bash mobile/e2e/db/build.sh "$s" > /tmp/native-db-build-$s.log 2>&1; then
    bash mobile/e2e/db/run.sh "$s" > /tmp/native-db-run-$s.log 2>&1
    [ -s /tmp/native-db/$s.json ] || echo "{\"stage\":\"$s\",\"unavailable\":\"harness did not complete: $(grep -m1 -E 'Error|refusing' /tmp/native-db-run-$s.log | tr -d '\"')\"}" > /tmp/native-db/$s.json
  else echo "{\"stage\":\"$s\",\"unavailable\":\"$(tail -1 /tmp/native-db-build-$s.log | tr -d '\"')\"}" > /tmp/native-db/$s.json; fi
done
python3 - $stages <<'PY'
import json, sys, os
stages = sys.argv[1:]; data = {}
for s in stages:
    try: data[s] = json.load(open(f"/tmp/native-db/{s}.json"))
    except Exception as e: data[s] = {"unavailable": str(e)}
rows = {}
for s, d in data.items():
    for r in d.get("results", []): rows.setdefault((r["fn"], r["check"]), {})[s] = r
print("| function | check | " + " | ".join(stages) + " |"); print("|---|---|" + "---|" * len(stages))
for (fn, check), per in rows.items():
    print(f"| `{fn}` | {check} | " + " | ".join(per.get(s, {}).get("status", "—") for s in stages) + " |")
for s, d in data.items():
    if "unavailable" in d: print(f"\nstage {s}: {d['unavailable']}")
print("\nCauses (FAIL only):")
for (fn, check), per in rows.items():
    for s, r in per.items():
        if r["status"] == "FAIL": print(f"- {s} `{fn}` — {check}: {r['cause']}")
PY
