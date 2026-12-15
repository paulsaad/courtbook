#!/usr/bin/env python3
"""WS7 (11 Dec): mobile-update.yml publishes only after the same gates as a build, in order.
Every one of these must hold; removing any is a failure (negative controls in the commit message)."""
import sys, yaml, pathlib
root = pathlib.Path(__file__).resolve().parents[2]
w = yaml.safe_load((root / ".github/workflows/mobile-update.yml").read_text())
p = []
jobs = w["jobs"]
if "database-stage" not in jobs: p.append("no database-stage job")
if jobs.get("target", {}).get("needs") != "database-stage": p.append("target does not wait for database-stage")
steps = jobs["update"]["steps"]
names = [s.get("name", "") for s in steps]
def idx(sub):
    return next((i for i, n in enumerate(names) if sub in n), -1)
pub = idx("Publish")
for need in ["Native fingerprint must match", "environment passes the build guard", "Not older than the published update"]:
    i = idx(need)
    if i < 0: p.append(f"missing step: {need}")
    elif pub >= 0 and i > pub: p.append(f"step '{need}' runs after Publish")
    elif "publish" not in str(steps[i].get("if", "")): p.append(f"step '{need}' is not run for publish (if: {steps[i].get('if')})")
guard = steps[idx("environment passes the build guard")] if idx("environment passes the build guard") >= 0 else {}
import re
if not re.search(r'(?m)^\s*node scripts/ota-guard\.mjs "\$APP" "\$d/app\.env" "\$d/names"\s*$', guard.get("run", "")) or "set -euo pipefail" not in guard.get("run", ""): p.append("the build-guard step does not run scripts/ota-guard.mjs fail-closed")
co = next((s for s in steps if str(s.get("uses", "")).startswith("actions/checkout")), {})
if co.get("with", {}).get("fetch-depth") != 0: p.append("the update job's checkout is shallow (the order check needs history)")
ds = jobs.get("database-stage", {}).get("steps", [])
if not any("mobile-stage-compat/run.sh" in (s.get("run") or "") for s in ds): p.append("database-stage does not run the stage-compatibility check")
# 15 Dec: the stage is proven by the database's attestation (stage-attestation-check.mjs), never by run history
if not any("stage-attestation-check.mjs" in (s.get("run") or "") and "stage-evidence-fetch.sh" in (s.get("run") or "") for s in ds): p.append("database-stage does not run the stage attestation gate")
if any("stage-record-check.mjs" in (s.get("run") or "") for s in ds): p.append("database-stage still decides on run history (stage-record-check.mjs)")
if p: print("\n".join("FAIL " + x for x in p)); sys.exit(1)
print(f"ota-workflow: {len(steps)} update steps; database stage, build guard, fingerprint and order checks all precede Publish")
