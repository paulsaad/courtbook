#!/usr/bin/env python3
# 30 Dec: the live and pilot apps' database-stage gate is PRODUCTION's own attestation (STAGE_GATE_ENV=production,
# deployed-production.txt), never staging's; staging and closedtest keep staging's gate unchanged. Both mobile workflows.
# Then the real gate runs on the current production record (no attestation yet): it must refuse (never a pass).
import os, subprocess, sys, tempfile, yaml

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
REC_P = ".github/tests/website-stage-compat/deployed-production.txt"
REC_S = ".github/tests/website-stage-compat/deployed-stages.txt"
bad, ok = [], 0
for wf in ("mobile-build.yml", "mobile-update.yml"):
    w = yaml.safe_load(open(os.path.join(root, ".github/workflows", wf)))
    steps = w["jobs"]["database-stage"]["steps"]
    gates = [s for s in steps if "stage-attestation-check.mjs" in (s.get("run") or "")]
    prod = [s for s in gates if (s.get("env") or {}).get("STAGE_GATE_ENV") == "production"]
    stag = [s for s in gates if (s.get("env") or {}).get("STAGE_GATE_ENV") is None]
    if len(prod) != 1: bad.append(f"{wf}: {len(prod)} production gate steps (exactly 1 required)"); continue
    if len(stag) != 1: bad.append(f"{wf}: {len(stag)} staging gate steps (exactly 1 required)"); continue
    p, s = prod[0], stag[0]
    cond = str(p.get("if", ""))
    if "'live'" not in cond or "'pilot'" not in cond or "staging" in cond or "closedtest" in cond:
        bad.append(f"{wf}: the production gate does not run for exactly live and pilot ({cond})")
    if REC_P not in p["run"] or REC_S in p["run"]: bad.append(f"{wf}: the production gate does not read {REC_P} alone")
    if "stage-evidence-fetch.sh" not in p["run"]: bad.append(f"{wf}: the production gate fetches no evidence")
    if "STAGE_GATE_APP" in (p.get("env") or {}): bad.append(f"{wf}: the production gate takes the closed-test exception")
    sc = str(s.get("if", ""))
    if "'staging'" not in sc or "'closedtest'" not in sc or "live" in sc or "pilot" in sc:
        bad.append(f"{wf}: the staging gate's apps changed ({sc})")
    if REC_S not in s["run"] or REC_P in s["run"]: bad.append(f"{wf}: the staging gate no longer reads {REC_S} alone")
    for st in (p, s):
        if 'if [ "$rc" = 0 ]; then exit 0; fi' not in st["run"] or not st["run"].rstrip().endswith("exit 1"):
            bad.append(f"{wf}: a gate step can pass without rc 0")
    compat = next((x for x in steps if "mobile-stage-compat/run.sh" in (x.get("run") or "")), None)
    if not compat or REC_P not in compat["run"] or "echo production" not in compat["run"]:
        bad.append(f"{wf}: the stage-compat step does not take production's stage from {REC_P}")
    elif "^[0-9]{4}$" not in compat["run"]:
        bad.append(f"{wf}: the stage-compat step goes on without a recorded stage")
    if not any(b.startswith(wf) for b in bad): ok += 1; print(f"ok   {wf}: live/pilot on production's attestation, staging/closedtest unchanged")

with tempfile.TemporaryDirectory() as d:
    env = {**os.environ, "STAGE_GATE_ENV": "production"}
    r = subprocess.run(["node", ".github/scripts/stage-attestation-check.mjs", REC_P, d], cwd=root, env=env, capture_output=True, text=True)
    if r.returncode == 0: bad.append("the production gate PASSED with no production attestation")
    else: ok += 1; print(f"ok   no production attestation yet: the gate refuses (exit {r.returncode})")
    env["STAGE_GATE_ENV"] = "staging"
    r = subprocess.run(["node", ".github/scripts/stage-attestation-check.mjs", REC_P, d], cwd=root, env=env, capture_output=True, text=True)
    if r.returncode == 0: bad.append("staging's rules accepted production's record")
    else: ok += 1; print("ok   production's record read with staging's names: refused")

for b in bad: print("FAIL", b)
print(f"production-gate-mobile: {ok} ok, {len(bad)} failed")
sys.exit(1 if bad else 0)
