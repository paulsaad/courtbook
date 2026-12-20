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
# 20 Dec (Aux): the closed-test app is updatable with the SAME protections as its build: staging database, B' (STAGE_GATE_APP),
# the "eas" environment (never eas-live), and only from release/closedtest (secret-guard).
app_in = w.get(True, w.get("on", {}))["workflow_dispatch"]["inputs"]["app"]
if "closedtest" not in app_in.get("options", []): p.append("closedtest is not an app option")
gate = next((s for s in ds if "stage-attestation-check.mjs" in (s.get("run") or "")), {})
if "closedtest" not in str(gate.get("if", "")) or gate.get("env", {}).get("STAGE_GATE_APP") != "${{ inputs.app }}": p.append("the attestation gate does not run for closedtest with STAGE_GATE_APP (B')")
compat = next((s for s in ds if "mobile-stage-compat/run.sh" in (s.get("run") or "")), {})
if "staging|closedtest) echo staging" not in compat.get("run", ""): p.append("stage-compat does not check closedtest against the staging database")
env = str(jobs["update"].get("environment", ""))
if "inputs.app == 'closedtest'" not in env or "'eas'" not in env: p.append(f"the update job's environment for closedtest is not eas ({env})")
# Main's review (20 Dec): the closed-test update carries the live package's identity, not the staging app's
pubstep = steps[pub] if pub >= 0 else {}
if pubstep.get("env", {}).get("EAS_BUILD_PROFILE") != "${{ inputs.app == 'closedtest' && 'closedtest' || '' }}": p.append("Publish does not resolve the closed-test identity (EAS_BUILD_PROFILE)")
if guard.get("env", {}).get("PUBLISH_PROFILE") != pubstep.get("env", {}).get("EAS_BUILD_PROFILE"): p.append("the identity check does not use Publish's own profile value")
if not re.search(r'(?m)^\s*EAS_BUILD_PROFILE="\$PUBLISH_PROFILE" node \.\./\.github/scripts/update-identity-check\.mjs "\$APP" "\$d/app\.env"\s*$', guard.get("run", "")): p.append("the build-guard step does not check the update's app identity")
if p: print("\n".join("FAIL " + x for x in p)); sys.exit(1)
print(f"ota-workflow: {len(steps)} update steps; database stage, build guard, fingerprint and order checks all precede Publish")
