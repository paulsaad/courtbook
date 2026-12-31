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
# 11 Dec review: indirect actions. Every script a step runs BEFORE Build (and the package.json scripts it calls) is
# read and must contain none of: an EAS write, a GraphQL mutation, an EAS update/OTA or store submission, a migration
# or database write tool, a website deployment, a git push, a GitHub API write. HTTP write methods are allowed only in
# check-api-origin.mjs, whose probes carry a deliberately invalid bearer ("probe.not-a-token") and expect refusal.
OTHER = re.compile(r"\b(supabase\s+(db\s+push|migration)|psql\b|vercel\b|expo\s+publish|eas\s+update|fastlane|xcrun\s+altool|git\s+push|"
                   r"gh\s+api\s+(-X|--method)\s*(POST|PUT|PATCH|DELETE)|gh\s+(workflow\s+run|release\s+create|pr\s+merge))\b")
HTTPW = re.compile(r"method:\s*[\"'](POST|PUT|PATCH|DELETE)[\"']")
pkg = __import__("json").loads((root / "mobile/package.json").read_text())["scripts"]
def scripts_of(run):
    out = set()
    for m in re.finditer(r"(?:bash|node)\s+((?:\.\./)?[\w./-]+\.(?:sh|mjs|js))", run): out.add(m.group(1))
    for m in re.finditer(r"npm\s+(?:run\s+)?(typecheck|test|check:bundle)\b", run):
        out |= {x for x in re.findall(r"(?:bash|node)\s+([\w./-]+\.(?:sh|mjs|js))", pkg.get(m.group(1), ""))}
    return out
seen_scripts = set()
for st in steps:
    if st.get("name") == "Build": break
    for sc in scripts_of(st.get("run", "") or ""):
        path = (root / "mobile" / sc).resolve() if not sc.startswith("..") else (root / "mobile" / sc).resolve()
        if not path.exists(): path = (root / sc.lstrip("./")).resolve()
        if not path.exists(): problems.append(f"step '{st.get('name')}' runs {sc}, which was not found to inspect"); continue
        rel = str(path.relative_to(root)); seen_scripts.add(rel)
        text = path.read_text()
        if rel != ".github/scripts/eas-app-env.sh" and WRITES.search(text): problems.append(f"{rel} (run before Build) contains an EAS write")
        if re.search(r"\bmutation\b", text): problems.append(f"{rel} (run before Build) contains a GraphQL mutation")
        if OTHER.search(text): problems.append(f"{rel} (run before Build) can deploy, migrate, push or write to GitHub: {OTHER.search(text).group(0)}")
        # the EAS GraphQL read is a POST carrying a `query` (never a mutation: checked just above)
        graphql_read = rel == ".github/scripts/eas-credentials-check.mjs" and "JSON.stringify({ query," in text
        if HTTPW.search(text) and not graphql_read and not (rel == "mobile/scripts/check-api-origin.mjs" and "probe.not-a-token" in text):
            problems.append(f"{rel} (run before Build) sends HTTP write requests")
for must in [".github/scripts/eas-app-env.sh", ".github/scripts/eas-credentials-check.mjs", ".github/scripts/secret-guard.sh", "mobile/scripts/check-bundle.sh", "mobile/scripts/ios-entitlements.mjs"]:
    if must not in seen_scripts: problems.append(f"expected to inspect {must} (run before Build) but the workflow no longer names it: update this check")
if not any(st.get("name") == "Build" and str(st.get("if")) == SKIPPED for st in steps):
    problems.append("the Build step is not skipped in checks_only")
if problems:
    print("\n".join("FAIL " + p for p in problems)); sys.exit(1)
print(f"checks-only: {len(steps)} build-job steps and {len(seen_scripts)} scripts run before Build inspected; every EAS write is skipped or read-only in checks_only; no deploy, migration, push, OTA, submission or GitHub write before Build")
