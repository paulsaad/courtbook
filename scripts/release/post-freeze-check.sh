#!/usr/bin/env bash
# Post-freeze delta check (Aux, 15 Dec, WS43). Read-only.
#   bash scripts/release/post-freeze-check.sh <frozen-ref> <build-ref>
# After the freeze, the ONLY changes allowed before a staging build are the records of the authorized promotion:
#   1. the 14 reviewed drafts leave supabase/drafts and appear as supabase/migrations/0136–0149, byte for byte equal to
#      the reviewed sha256 (mobile/release/requirements.json backend.stage.reviewed);
#   2. mobile/release/requirements.json: only backend.stage.drafts (the drafts' paths → the numbered paths, same order)
#      and backend.stage.numbered (false → true) change; everything else in the file is identical;
#   3. .github/tests/website-stage-compat/deployed-stages.txt: only the staging= line changes, to the last numbered
#      migration (0149); the live= line is unchanged.
# Anything else (any other path, any other byte) fails: a functional change after freeze needs a new review and freeze.
set -u
F=${1:?frozen ref}; B=${2:?build ref}
cd "$(git rev-parse --show-toplevel)"
python3 - "$F" "$B" <<'PY'
import json, subprocess, sys, hashlib
F, B = sys.argv[1], sys.argv[2]
git = lambda *a: subprocess.run(["git", *a], capture_output=True, check=False)
show = lambda ref, p: (lambda r: r.stdout if r.returncode == 0 else None)(git("show", f"{ref}:{p}"))
bad = []
req_f = json.loads(show(F, "mobile/release/requirements.json"))
rows = req_f["backend"]["stage"]["reviewed"]["files"]
drafts = {r["draft"] for r in rows}; migs = {r["migration"] for r in rows}
changed = [l.split("\t") for l in git("diff", "--name-status", "--no-renames", F, B).stdout.decode().splitlines() if l]
allowed = drafts | migs | {"mobile/release/requirements.json", ".github/tests/website-stage-compat/deployed-stages.txt"}
for st, p, *rest in changed:
    if p not in allowed: bad.append(f"not an allowed post-freeze change: {st} {p}")
    elif p in drafts and st != "D": bad.append(f"a reviewed draft may only be removed (moved to migrations): {st} {p}")
    elif p in migs and st != "A": bad.append(f"a numbered migration may only be added: {st} {p}")
for r in rows:
    b = show(B, r["migration"])
    if b is None: bad.append(f"missing at the build ref: {r['migration']}")
    elif hashlib.sha256(b).hexdigest() != r["sha256"]: bad.append(f"{r['migration']} is not the reviewed draft (sha256 {hashlib.sha256(b).hexdigest()[:12]})")
    if show(B, r["draft"]) is not None: bad.append(f"the draft is still present next to its migration: {r['draft']}")
req_b = json.loads(show(B, "mobile/release/requirements.json"))
sb, sf = req_b["backend"]["stage"], req_f["backend"]["stage"]
if sb.get("numbered") is not True: bad.append("requirements: stage.numbered is not true")
if sb.get("drafts") != [r["migration"] for r in rows]: bad.append("requirements: stage.drafts is not the reviewed numbered list in order")
strip = lambda q: {**q, "backend": {**q["backend"], "stage": {k: v for k, v in q["backend"]["stage"].items() if k not in ("drafts", "numbered")}}}
if strip(req_b) != strip(req_f): bad.append("requirements: something other than stage.drafts / stage.numbered changed")
ds = lambda ref: dict(l.split("=", 1) for l in (show(ref, ".github/tests/website-stage-compat/deployed-stages.txt") or b"").decode().splitlines() if "=" in l and not l.startswith("#"))
df, db = ds(F), ds(B)
last = sorted(migs)[-1].split("/")[-1][:4]
if db.get("staging") not in (df.get("staging"), last): bad.append(f"deployed-stages: staging={db.get('staging')} (allowed: unchanged or {last})")
if db.get("live") != df.get("live"): bad.append("deployed-stages: the live line changed")
if {k for k in db} != {k for k in df}: bad.append("deployed-stages: lines added or removed")
print(f"== post-freeze delta {F[:8]} -> {B[:8]}: {len(changed)} changed paths")
for x in bad: print("REFUSED  " + x)
print("POST-FREEZE DELTA: " + ("PASS (only the promotion records)" if not bad else "FAIL"))
sys.exit(1 if bad else 0)
PY
