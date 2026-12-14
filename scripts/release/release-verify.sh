#!/usr/bin/env bash
# Exact release identity check against docs/release/090/release-contract-090.json (Aux, 15 Dec, WS2). Read-only.
#   bash scripts/release/release-verify.sh <ref> drafts|numbered [--integrated]
# Equality, never presence: the whole mobile/ tree (app code, native configuration, assets, the four lost-response files,
# build profiles: one hash), the drafts and migrations trees, Main's manifest blob, the 0001–0135 digest, requirements.json
# bytes; the four lost-response files and the switches are re-checked by their own scripts for a readable reason.
# --integrated (Main's + the app's tree): also Main's src tree, and, when the contract pins them, the integrated trees.
# The contract and the helper scripts are read from THIS checkout (the reviewed branch), never from <ref>.
set -u
R=$(git rev-parse --verify "${1:?ref}^{commit}") || exit 2; S=${2:?drafts|numbered}; I=${3:-}
cd "$(git rev-parse --show-toplevel)"; K=docs/release/090/release-contract-090.json
python3 - "$R" "$S" "$I" "$K" <<'PY'
import json, subprocess, sys, hashlib
R, S, I, K = sys.argv[1:5]; k = json.load(open(K)); bad = []
run = lambda *a: subprocess.run(["git", *a], capture_output=True)
rp = lambda p: (lambda r: r.stdout.decode().strip() if r.returncode == 0 else "none")(run("rev-parse", f"{R}:{p}"))
def eq(label, got, want):
    ok = got.startswith(want) if len(want) < 40 else got == want
    print(("same     " if ok else "DIFFERS  ") + f"{label}: {got[:12]}" + ("" if ok else f" (contract {want[:12]})")); ok or bad.append(label)
if S not in ("drafts", "numbered"): sys.exit("state must be drafts or numbered")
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
