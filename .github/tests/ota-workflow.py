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
# 20 Dec (closed-test OTA assessment): the closed test is resolved as its build resolves it (EAS_BUILD_PROFILE=closedtest)
# BEFORE the fingerprint gate and Publish, and the update's config must be the build's identity before Publish.
prof = idx("Closed test — resolve the app as its build does")
if prof < 0: p.append("missing step: closed test resolved with EAS_BUILD_PROFILE")
else:
    st = steps[prof]
    if st.get("if") != "inputs.app == 'closedtest'": p.append("the EAS_BUILD_PROFILE step is not limited to closedtest")
    if 'echo "EAS_BUILD_PROFILE=closedtest" >> "$GITHUB_ENV"' not in (st.get("run") or ""): p.append("the EAS_BUILD_PROFILE step does not set closedtest for later steps")
    if '[ "$GITHUB_REF" = refs/heads/release/closedtest ] || {' not in (st.get("run") or "") or "exit 1" not in (st.get("run") or ""): p.append("a closed-test update is not limited to release/closedtest")
    if idx("Publish") >= 0 and idx("Roll back") >= 0 and min(idx("Publish"), idx("Roll back")) < prof: p.append("the release/closedtest check runs after a publishing step")
    for later in ["Native fingerprint must match", "Publish"]:
        if idx(later) >= 0 and idx(later) < prof: p.append(f"'{later}' runs before EAS_BUILD_PROFILE is set")
cc = idx("app config is the build's identity")
if cc < 0: p.append("missing step: update config identity check")
else:
    st = steps[cc]
    if pub >= 0 and cc > pub: p.append("the config identity check runs after Publish")
    if "publish" not in str(st.get("if", "")): p.append("the config identity check is not run for publish")
    if not re.search(r'(?m)^\s*node scripts/ota-config-check\.mjs "\$APP" "\$d/app\.env"\s*$', st.get("run", "")) or "set -euo pipefail" not in st.get("run", ""): p.append("the config identity check is not fail-closed")
if p: print("\n".join("FAIL " + x for x in p)); sys.exit(1)
print(f"ota-workflow: {len(steps)} update steps; database stage, build guard, fingerprint and order checks all precede Publish")
