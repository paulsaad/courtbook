#!/usr/bin/env bash
# The 0136 backup proof's implementation binding (staging-backup-proof.py, decide_implementation) against GitHub's REAL
# git trees answer (review of #492/#493, item 6), not a fixture: the tree of the commit under test, read with the
# workflow token exactly as the placement job reads a backup run's commit, must be whole (not truncated), name that
# commit, and give the reviewed IMPLEMENTATION_DIGEST; the same answer with one implementation blob changed is refused.
#   GH_TOKEN=… REPO=owner/repo bash .github/tests/backup-proof-real-tree.sh <full commit sha>
set -euo pipefail
sha=${1:?full commit sha}; [[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo "not a full commit sha: $sha"; exit 2; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
gh api "repos/${REPO:?}/git/trees/$sha?recursive=1" > "$T/tree.json"
python3 -I - "$sha" "$T/tree.json" <<'PY'
import contextlib, copy, importlib.util, io, json, sys
sys.dont_write_bytecode = True
sha, path = sys.argv[1], sys.argv[2]
spec = importlib.util.spec_from_file_location("proof", ".github/scripts/staging-backup-proof.py")
proof = importlib.util.module_from_spec(spec); spec.loader.exec_module(proof)
tree = json.load(open(path))
print(f"GitHub's answer: keys {sorted(tree)}, {len(tree['tree'])} entries, truncated {tree['truncated']}, sha {tree['sha']}")
fails = 0
def check(label, ok):
    global fails; print(("ok    " if ok else "FAIL  ") + label); fails += 0 if ok else 1
try:
    line = proof.decide_implementation({"id": "ci", "head_sha": sha}, tree); accepted = True
except SystemExit:
    line, accepted = "", False
check(f"the real tree of {sha[:12]} gives the reviewed implementation: {line}", accepted and line.endswith(proof.IMPLEMENTATION_DIGEST))
bad = copy.deepcopy(tree)
for e in bad["tree"]:
    if e["path"] == ".github/workflows/db-backup.yml": e["sha"] = "e" * 40
try:
    with contextlib.redirect_stdout(io.StringIO()):   # the refusal's ::error:: line is expected here, not a CI error
        proof.decide_implementation({"id": "ci", "head_sha": sha}, bad)
    refused = False
except SystemExit:
    refused = True
check("the same answer with db-backup.yml's blob changed: refused", refused)
try:
    with contextlib.redirect_stdout(io.StringIO()):
        proof.decide_implementation({"id": "ci", "head_sha": "f" * 40}, tree)
    refused = False
except SystemExit:
    refused = True
check("the same answer for another commit: refused (the tree must name the run's commit)", refused)
sys.exit(1 if fails else 0)
PY
