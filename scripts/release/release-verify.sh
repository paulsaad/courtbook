#!/usr/bin/env bash
# Exact release identity check against docs/release/090/release-contract-090.json (Aux, 15 Dec, WS2). Read-only.
#   bash scripts/release/release-verify.sh <ref> drafts|numbered [--integrated]
# Equality, never presence: the whole mobile/ tree (app code, native configuration, assets, the four lost-response files,
# build profiles: one hash), the drafts and migrations trees, Main's manifest blob, the 0001–0135 digest, requirements.json
# bytes; the four lost-response files and the switches are re-checked by their own scripts for a readable reason.
# --integrated (Main's + the app's tree): also Main's src tree, and, when the contract pins them, the integrated trees.
# 15 Dec (WS14): the contract is read from CONTRACT_REF, an immutable reviewed commit (required; never the working tree,
# never <ref>), and <ref> must carry exactly that contract blob: a candidate cannot authorize itself by rewriting it.
# s9 (16 Dec): when the contract has backend.s9, the reviewed table is P12's 14 rows followed by Main's s9 manifest rows.
# Independently of the contract: the reviewed table at <ref> must equal P12's, and the 0001–0135 digest must equal the
# literal in Main's promote_090.sh at P12-independent <ref> when that script exists.
#   CONTRACT_REF=<reviewed commit> bash scripts/release/release-verify.sh <ref> drafts|numbered [--integrated]
set -u
R=$(git rev-parse --verify "${1:?ref}^{commit}") || exit 2; S=${2:?drafts|numbered}; I=${3:-}
CR=$(git rev-parse --verify "${CONTRACT_REF:?CONTRACT_REF=<the reviewed commit holding the contract> is required}^{commit}") || exit 2
cd "$(git rev-parse --show-toplevel)"; K=$(mktemp); trap 'rm -f "$K"' EXIT
git show "$CR:docs/release/090/release-contract-090.json" > "$K" || { echo "no contract at $CR"; exit 2; }
echo "contract  $(git rev-parse --short=12 "$CR:docs/release/090/release-contract-090.json") from $(git rev-parse --short=8 "$CR")"
python3 - "$R" "$S" "$I" "$K" "$CR" <<'PY'
import json, subprocess, sys, hashlib
R, S, I, K = sys.argv[1:5]; k = json.load(open(K)); bad = []
run = lambda *a: subprocess.run(["git", *a], capture_output=True)
rp = lambda p: (lambda r: r.stdout.decode().strip() if r.returncode == 0 else "none")(run("rev-parse", f"{R}:{p}"))
def eq(label, got, want):
    ok = got.startswith(want) if len(want) < 40 else got == want
    print(("same     " if ok else "DIFFERS  ") + f"{label}: {got[:12]}" + ("" if ok else f" (contract {want[:12]})")); ok or bad.append(label)
if S not in ("drafts", "numbered"): sys.exit("state must be drafts or numbered")
CR = sys.argv[5]
eq("the contract carried by the candidate (must be the reviewed one)", rp("docs/release/090/release-contract-090.json"), run("rev-parse", f"{CR}:docs/release/090/release-contract-090.json").stdout.decode().strip())
P12 = k["baselineP12"]
if P12 != "65d06c92d36fa30b0340545972d06af011df694c": print("DIFFERS  contract baseline is not P12 65d06c92"); bad.append("baseline")
key = lambda r: (r["draft"], r["migration"], r["sha256"])
rowsP = [key(r) for r in json.loads(run("show", f"{P12}:mobile/release/requirements.json").stdout)["backend"]["stage"]["reviewed"]["files"]]
rowsR = [key(r) for r in json.loads(run("show", f"{R}:{k['backend']['manifest']}").stdout or b'{"files":[]}')["files"]]
ok = rowsP == rowsR and len(rowsP) == 14
print(("same     " if ok else "DIFFERS  ") + "Main's manifest at the candidate = P12's reviewed table (14 rows, order, sha256)"); ok or bad.append("manifest rows")
# s9 (16 Dec): the stage's later rows (0150, 0151) are Main's second manifest, pinned by blob in the contract; the
# candidate's reviewed table = P12's 14 rows, then exactly that manifest's rows (migration, sha256), in order
s9 = k["backend"].get("s9")
if s9:
    eq("Main's s9 manifest blob", rp(s9["manifest"]), s9["manifestBlob"])
    rowsC = json.loads(run("show", f"{R}:mobile/release/requirements.json").stdout)["backend"]["stage"]["reviewed"]["files"]
    later = [(r["migration"], r["sha256"]) for r in json.loads(run("show", f"{R}:{s9['manifest']}").stdout or b'{"files":[]}')["files"]]
    extra = [(r["migration"], r["sha256"]) for r in s9.get("extraRows", [])]   # rows not yet in Main's manifest (0152)
    ok = [key(r) for r in rowsC[:14]] == rowsP and [(r["migration"], r["sha256"]) for r in rowsC[14:]] == later + extra and len(later) == s9["rows"]
    print(("same     " if ok else "DIFFERS  ") + f"reviewed table at the candidate = P12's 14 rows + the s9 manifest's {s9['rows']} rows + {len(extra)} contract row(s)"); ok or bad.append("s9 rows")
pm = run("show", f"{R}:supabase/tools/promotion/promote_090.sh")
if pm.returncode == 0:
    ok = k["backend"]["appliedDigest0001to0135"] in pm.stdout.decode()
    print(("same     " if ok else "DIFFERS  ") + "0001–0135 digest: the contract's value is the one Main's promote_090.sh enforces"); ok or bad.append("digest literal")
eq("mobile/ tree (app code, native config, assets, lost-response, profiles)", rp("mobile"), k["app"]["mobileTree"][S])
eq("supabase/migrations tree", rp("supabase/migrations"), k["backend"]["migrationsTree"][S])
d = rp("supabase/drafts")
if S == "drafts": eq("supabase/drafts tree", d, k["backend"]["draftsTree"])
else: print(("same     " if d == "none" else "DIFFERS  ") + f"supabase/drafts: {'absent' if d == 'none' else d[:12] + ' (must be absent once numbered)'}"); d == "none" or bad.append("drafts left")
eq("Main's manifest blob", rp(k["backend"]["manifest"]), k["backend"]["manifestBlob"])
b = run("show", f"{R}:mobile/release/requirements.json").stdout
eq("requirements.json sha256", hashlib.sha256(b).hexdigest(), k["app"]["requirementsSha256"][S])
out = run("ls-tree", R, "supabase/migrations/").stdout.decode().splitlines()
dig = hashlib.sha256("".join(f"{l.split()[2]} {l.split(chr(9))[1].split('/')[-1]}\n" for l in out if l.split(chr(9))[1].split("/")[-1][:4] <= "0135").encode()).hexdigest()[:16]
eq("0001–0135 applied digest", dig, k["backend"]["appliedDigest0001to0135"])
if I == "--integrated":
    eq("integrated src tree (Main + privacy text)", rp("src"), k["integrated"]["srcTree"])
    for key, want in (("frozenTree", "drafts"), ("buildTree", "numbered")):
        v = k["integrated"].get(key)
        if v and S == want: eq(f"integrated root tree ({key})", rp(""), v)
        elif S == want: print(f"note     integrated {key} not pinned yet in the contract")
for x in bad: pass
sys.exit(1 if bad else 0)
PY
r=$?
lr=$(bash docs/release/ws7/verify-lost-response-files.sh "$R"); echo "$lr" | tail -1 | sed 's/^/         /'
echo "$lr" | tail -1 | grep -q UNCHANGED || r=1
[ $r = 0 ] && echo "RELEASE VERIFY ($S): PASS" || { echo "RELEASE VERIFY ($S): FAIL"; exit 1; }
