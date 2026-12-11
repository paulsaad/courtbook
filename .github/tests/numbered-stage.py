#!/usr/bin/env python3
"""Final review item 2 (11 Dec): the numbered-database rule is on the paths that ship code, before anything ships.
  build:  mobile-build.yml runs config/backendStage.js before the Build step (not skipped in checks_only), and the EAS
          build itself evaluates app.config.ts → config/buildGuard.js checkResolvedConfig → checkBackendStage;
  update: mobile-update.yml runs scripts/ota-guard.mjs (→ checkBackendStage) before Publish, for publish and check.
Negative controls: the same checks on copies with the step removed, moved after Build/Publish, or made conditional on
checks_only, and on a buildGuard/ota-guard without the call, must FAIL.
  python3 .github/tests/numbered-stage.py
"""
import re, sys, pathlib
R = pathlib.Path(__file__).resolve().parents[2]

def steps(text):
    out = []
    for m in re.finditer(r"^      - (?:name: (.+)|uses: .+)$", text, re.M):
        end = text.find("\n      - ", m.end()); body = text[m.start(): end if end > 0 else len(text)]
        out.append((m.group(1) or "", body))
    return out

def check_build(yml, guard_js, app_config):
    errs = []
    st = steps(yml)
    names = [n for n, _ in st]
    gi = next((i for i, (n, b) in enumerate(st) if "checkBackendStage" in b), None)
    bi = next((i for i, n in enumerate(names) if n == "Build"), None)
    if gi is None: errs.append("build: no step runs checkBackendStage")
    elif bi is None or gi > bi: errs.append("build: checkBackendStage does not run before Build")
    elif re.search(r"^\s+if:", st[gi][1], re.M): errs.append("build: the numbered-stage step is conditional")
    if "checkBackendStage(" not in guard_js: errs.append("buildGuard.js: checkResolvedConfig does not call checkBackendStage")
    if "checkResolvedConfig(" not in app_config: errs.append("app.config.ts: the resolved-config guard is not called")
    return errs

def check_update(yml, ota_guard):
    errs = []
    st = steps(yml)
    gi = next((i for i, (n, b) in enumerate(st) if "ota-guard.mjs" in b), None)
    pi = next((i for i, (n, _) in enumerate(st) if n == "Publish"), None)
    if gi is None: errs.append("update: no step runs ota-guard.mjs")
    elif pi is None or gi > pi: errs.append("update: ota-guard.mjs does not run before Publish")
    else:
        cond = re.search(r"^\s+if:\s*(.+)$", st[gi][1], re.M)
        if not cond or "publish" not in cond.group(1): errs.append("update: ota-guard.mjs is not run for publish")
    if "checkBackendStage(" not in ota_guard: errs.append("ota-guard.mjs does not call checkBackendStage")
    return errs

rd = lambda p: (R / p).read_text()
B, U = rd(".github/workflows/mobile-build.yml"), rd(".github/workflows/mobile-update.yml")
G, A, O = rd("mobile/config/buildGuard.js"), rd("mobile/app.config.ts"), rd("mobile/scripts/ota-guard.mjs")
fails = check_build(B, G, A) + check_update(U, O)
for f in fails: print("FAIL", f)
# negative controls
step_re = re.compile(r"\n      - name: The database changes this release needs are numbered migrations[^\n]*\n(?:        [^\n]*\n)+")
ctl = {
  "step removed": (check_build(step_re.sub("\n", B), G, A), "no step runs checkBackendStage"),
  "step conditional on checks_only": (check_build(B.replace("refused while they are drafts)\n        run:", "refused while they are drafts)\n        if: inputs.checks_only\n        run:"), G, A), "conditional"),
  "guard without the call": (check_build(B, G.replace("checkBackendStage(req", "void (req"), A), "does not call checkBackendStage"),
  "ota guard without the call": (check_update(U, O.replace("checkBackendStage(req)", "void req")), "does not call checkBackendStage"),
}
m = re.search(r"\n      - name: Build\n(?:        [^\n]*\n)+", B)
moved = step_re.sub("\n", B)
moved = moved.replace(m.group(0), m.group(0) + step_re.search(B).group(0)[1:]) if m else moved
ctl["step after Build"] = (check_build(moved, G, A), "does not run before Build")
for name, (errs, want) in ctl.items():
    ok = any(want in e for e in errs)
    print(("caught " if ok else "MISSED ") + f"control {name}")
    if not ok: fails.append(name)
print(f"numbered-stage: {'PASS' if not fails else 'FAIL'}")
sys.exit(1 if fails else 0)
