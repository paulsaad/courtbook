#!/usr/bin/env python3
"""WS2 review (10 Dec): mobile-build.yml's checks_only run is read-only towards Expo/EAS.
Every step that could change something outside the runner must be skipped (or read-only) when checks_only is true."""
import re, sys, yaml, subprocess, pathlib
root = pathlib.Path(__file__).resolve().parents[2]
wf = yaml.safe_load((root / ".github/workflows/mobile-build.yml").read_text())
problems = []
inputs = wf.get(True, wf.get("on"))["workflow_dispatch"]["inputs"]
if inputs.get("checks_only", {}).get("type") != "boolean" or inputs["checks_only"].get("default") is not False:
    problems.append("checks_only must be a boolean input defaulting to false")
WRITES = re.compile(r"\beas\s+(build(?!:view|:list)|update|submit|credentials|env:(set|delete|create|update|push)|build:version:set|init|metadata:push|device:create)\b")
SKIPPED = "${{ !inputs.checks_only }}"
steps = wf["jobs"]["build"]["steps"]
for st in steps:
    run, name, cond = st.get("run", "") or "", st.get("name", st.get("uses", "?")), str(st.get("if", ""))
    if WRITES.search(run) and cond != SKIPPED:
        problems.append(f"step '{name}' can change EAS but is not skipped in checks_only (if: {cond or 'none'})")
    if "eas-app-env.sh" in run and "inputs.checks_only" not in str(st.get("env", {}).get("CHECKS_ONLY", "")):
        problems.append(f"step '{name}' runs eas-app-env.sh without CHECKS_ONLY from the input")
# the scripts the steps call: only eas-app-env.sh may write, and only outside checks-only mode (eas-app-env.test.sh)
for script in [".github/scripts/eas-build-env.sh", ".github/scripts/eas-credentials-check.mjs", ".github/scripts/secret-guard.sh"]:
    text = (root / script).read_text()
    if WRITES.search(text) or re.search(r"\bmutation\b", text):
        problems.append(f"{script} contains an EAS write")
if not any(st.get("name") == "Build" and str(st.get("if")) == SKIPPED for st in steps):
    problems.append("the Build step is not skipped in checks_only")
if problems:
    print("\n".join("FAIL " + p for p in problems)); sys.exit(1)
print(f"checks-only: {len(steps)} build-job steps inspected; every EAS write is skipped or read-only in checks_only")
