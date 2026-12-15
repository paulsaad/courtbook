#!/usr/bin/env bash
# Expected-delta check for the 0.9.0 app successor (Aux, 14 Dec, WS14). Read-only.
#   bash scripts/release/expected-delta.sh <candidate-ref> [p12-ref]
# PASS only when, relative to P12 (65d06c92):
#   1. every changed path is in the reviewed list below (anything else: UNEXPECTED, a new review is needed);
#   2. the backend is EXACTLY one of two states (15 Dec, WS2: Main's F7, an extra 0150 and an edited 0135 passed before):
#      pinned   = supabase/drafts and supabase/migrations byte-identical to P12 (#467: 8e2f2d37 / c986c569);
#      numbered = against P12, the ONLY changes under supabase/drafts and supabase/migrations are the 14 reviewed drafts
#                 deleted and the 14 reviewed migration names added, each byte for byte its reviewed sha256; 0001–0135
#                 untouched (also Main's applied-blob digest 9d690edf56c022ce); nothing else added, modified or removed.
#      The reviewed table is read from P12 (never from the candidate) and must equal Main's manifest row for row.
#      requirements.json may differ from P12 only in stage.drafts/stage.numbered (numbered state: the reviewed names in
#      order, true); deployed-stages.txt only in its staging lines (numbered state only: staging=0135 replaced by exactly
#      record 4, staging=0149 + staging_attested_run_id + staging_applied_sha256, scripts/release/stage-record.py);
#   3. the four lost-response files are the accepted ones (docs/release/ws7/verify-lost-response-files.sh);
#   4. the feature switches are off where a build reads them (eas.json, workflows) and the approved assets are pinned.
set -u
C=${1:?candidate ref}; P=${2:-65d06c92d36fa30b0340545972d06af011df694c}
P12=65d06c92d36fa30b0340545972d06af011df694c
cd "$(git rev-parse --show-toplevel)"
bad=0; say() { echo "$1"; }
ALLOWED='
docs/native/CLUB-OWNER-PARITY-090.md
docs/native/OVERNIGHT-090-14DEC.md
docs/native/PHYSICAL-ACCEPTANCE-090.md
docs/native/CONTRACT-INVENTORY-090.md
docs/native/RELEASE-PREP-090.md
docs/native/OVERNIGHT-090-15DEC.md
docs/pilot/CLUB-OWNER-GUIDE-090.md
docs/pilot/SUPPORT-TROUBLESHOOTING-090.md
docs/pilot/ISSUE-TRIAGE-090.md
scripts/release/contract-inventory.py
scripts/release/expected-delta.sh
mobile/__tests__/desk.test.ts
mobile/__tests__/deskReopenCourt.test.ts
mobile/__tests__/e2eBeirutTime.test.ts
mobile/app/coaches/index.tsx
mobile/app/design-preview.tsx
mobile/app/desk/(ws)/calendar.tsx
mobile/app/desk/(ws)/overview.tsx
mobile/app/desk/close.tsx
mobile/components/PushExplainer.tsx
mobile/components/PushExplainerCard.tsx
mobile/lib/desk/access.ts
mobile/lib/desk/sample.ts
mobile/lib/desk/source.ts
mobile/lib/push/prompt.ts
mobile/lib/push/texts.ts
mobile/scripts/release-manifest.mjs
mobile/scripts/release-manifest.nodetest.mjs
mobile/scripts/release/preflight-faults.mjs
mobile/scripts/release/number-stage.mjs
mobile/e2e/beirut.ts
mobile/e2e/time/clock-matrix.sh
mobile/app/desk/closure.tsx
mobile/app/(tabs)/index.tsx
mobile/lib/crash.ts
mobile/__tests__/homeOrder.test.tsx
mobile/app/desk/_layout.tsx
mobile/__tests__/deskClosureDetails.test.tsx
mobile/__tests__/deskSequences.test.tsx
scripts/release/post-freeze-check.sh
docs/release/ws7/verify-lost-response-files.sh
docs/release/ws7/verify-lost-response-selftest.sh
docs/native/RELEASE-INPUTS-090.md
docs/native/VISUAL-DIFFERENCES-090.md
docs/native/FULL-DAY-090-15DEC.md
scripts/release/schema-fingerprint.sh
scripts/release/release-verify.sh
scripts/release/release-gate-controls.sh
docs/release/090/release-contract-090.json
docs/native/FINAL-CONVERGENCE-090-15DEC.md
mobile/lib/desk/notes.ts
mobile/__tests__/deskNotes.test.ts
supabase/tests/club090/__pycache__/native_contract.cpython-313.pyc
docs/release/ws7/verify-lost-response-context.sh
docs/native/INSTALL-ROLLBACK-090.md
docs/release/090/REVIEW-INDEX-090.md
docs/native/BUILD-PROCEDURE-090.md
mobile/__tests__/nearMeApp.test.tsx
mobile/__tests__/pendingReservation.test.ts
mobile/__tests__/recoveryFailClosed.test.ts
mobile/jest.setup-after.ts
mobile/__tests__/realtimeLibrary.test.ts
mobile/__tests__/fixtures/releaseStage.ts
mobile/__tests__/buildGuard.test.ts
mobile/__tests__/otaGuard.test.ts
mobile/__tests__/releaseRequirements090.test.ts
mobile/__tests__/deskCustomers.test.ts
.github/workflows/mobile-checks.yml
mobile/e2e/__pycache__/ios-pick.cpython-313.pyc
.github/workflows/mobile-build.yml
.github/workflows/mobile-update.yml
.github/scripts/stage-attestation-check.mjs
.github/scripts/stage-evidence-fetch.sh
.github/scripts/stage-attest.sh
.github/tests/stage-attestation-check.test.mjs
.github/tests/stage-attest-local.sh
.github/tests/stage-policy.sh
.github/tests/ota-workflow.py
scripts/release/stage-record.py
docs/release/STAGE-ATTESTATION-090.md
'
# whole folders of test journeys (test code only; never in a release bundle: check-release-excludes.sh)
ALLOWED_DIRS='mobile/e2e/club090/ mobile/e2e/journeys/ mobile/e2e/payments-db/ mobile/e2e/device-states/'
echo "== expected delta: $(git rev-parse --short "$C") against P12 $(git rev-parse --short "$P")"
# the baseline is P12 itself: any other base would hide or invent differences
[ "$(git rev-parse "$P")" = "$P12" ] || { echo "BASELINE   $(git rev-parse --short "$P") is not P12 65d06c92: refused"; bad=1; }
while IFS= read -r f; do
  [ -z "$f" ] && continue
  if echo "$ALLOWED" | grep -qxF "$f"; then echo "expected   $f"; continue; fi
  case "$f" in supabase/drafts/*|supabase/migrations/*|mobile/release/requirements.json|.github/tests/website-stage-compat/deployed-stages.txt) continue;; esac  # decided below, exactly
  hit=0; for d in $ALLOWED_DIRS; do case "$f" in $d*) hit=1;; esac; done
  if [ $hit = 1 ]; then echo "expected   $f (test folder)"
  else case "$f" in mobile/app.json|mobile/app.config.ts|mobile/eas.json|mobile/package.json|mobile/package-lock.json|mobile/plugins/*|mobile/android/*|mobile/ios/*|mobile/assets/*) echo "NATIVE     $f (native or build configuration changed: new review and a new native build)";; *) echo "UNEXPECTED $f";; esac; bad=1; fi
done < <(git diff --name-only "$P" "$C")
python3 - "$P" "$C" <<'PY2' || bad=1
import json, subprocess, sys, hashlib, re
P, C = sys.argv[1], sys.argv[2]
run = lambda *a: subprocess.run(["git", *a], capture_output=True)
show = lambda ref, p: (lambda r: r.stdout if r.returncode == 0 else None)(run("show", f"{ref}:{p}"))
tree = lambda ref, p: (lambda r: r.stdout.decode().strip()[:8] if r.returncode == 0 else "none")(run("rev-parse", f"{ref}:{p}"))
bad = []
reqP = json.loads(show(P, "mobile/release/requirements.json")); reqC = json.loads(show(C, "mobile/release/requirements.json") or b"{}")
rows = reqP["backend"]["stage"]["reviewed"]["files"]
man = json.loads(show(P, "docs/club/090/backend-manifest-090.json"))["files"]
key = lambda r: (r["draft"], r["migration"], r["sha256"])
if [key(r) for r in rows] != [key(r) for r in man] or len(rows) != 14: bad.append("the P12 reviewed table differs from Main's manifest (or is not 14 rows)")
ns = [l.split("\t") for l in run("diff", "--name-status", "--no-renames", P, C, "--", "supabase/drafts", "supabase/migrations").stdout.decode().splitlines() if l]
got = sorted((st, p) for st, p in ns)
pinned = not ns
numbered = sorted([("D", r["draft"]) for r in rows] + [("A", r["migration"]) for r in rows])
def applied(ref):  # Main's promote_090.sh verify digest: blob ids of 0001–0135
    out = run("ls-tree", ref, "supabase/migrations/").stdout.decode().splitlines()
    lines = "".join(f"{l.split()[2]} {l.split(chr(9))[1].split('/')[-1]}\n" for l in out if l.split(chr(9))[1].split("/")[-1][:4] <= "0135")
    return hashlib.sha256(lines.encode()).hexdigest()[:16]
strip = lambda q: {**q, "backend": {**q.get("backend", {}), "stage": {k: v for k, v in q.get("backend", {}).get("stage", {}).items() if k not in ("drafts", "numbered")}}}
ds = lambda ref: [l for l in (show(ref, ".github/tests/website-stage-compat/deployed-stages.txt") or b"").decode().splitlines()]
dP, dC = ds(P), ds(C)
if pinned:
    print(f"backend    pinned: drafts {tree(C,'supabase/drafts')}, migrations {tree(C,'supabase/migrations')} = P12 (#467)")
    if reqC != reqP: bad.append("requirements.json differs from P12 although the backend is pinned")
    if dC != dP: bad.append("deployed-stages.txt changed although the backend is pinned")
elif got == numbered:
    for r in rows:
        b = show(C, r["migration"])
        if b is None or hashlib.sha256(b).hexdigest() != r["sha256"]: bad.append(f"{r['migration']} is not byte for byte the reviewed draft")
    st = reqC.get("backend", {}).get("stage", {})
    if st.get("numbered") is not True or st.get("drafts") != [r["migration"] for r in rows]: bad.append("requirements.json: stage.drafts is not the reviewed names in order, or numbered is not true")
    if strip(reqC) != strip(reqP): bad.append("requirements.json: something other than stage.drafts / stage.numbered differs from P12")
    # stage record 4 (docs/release/STAGE-ATTESTATION-090.md §2), recomputed by scripts/release/stage-record.py: the line
    # staging=0135 becomes exactly staging=<C's highest migration> + staging_attested_run_id=<run ID> +
    # staging_applied_sha256=<64 hex>; those two typed values are the only free bytes
    vals = subprocess.run(["python3", "-I", "scripts/release/stage-record.py", "values", "/dev/stdin"], input="\n".join(dC).encode(), capture_output=True).stdout.decode().split()
    vals = vals if len(vals) == 2 else ["100000000", "0" * 64]
    names = "\n".join(n.rsplit("/", 1)[-1] for n in run("ls-tree", "--name-only", C, "supabase/migrations/").stdout.decode().split())
    import tempfile
    with tempfile.NamedTemporaryFile("w", delete=False) as fh: fh.write("\n".join(dP) + "\n"); fpath = fh.name
    exp = subprocess.run(["python3", "-I", "scripts/release/stage-record.py", "expected", fpath, "-", *vals], input=names.encode(), capture_output=True).stdout.decode().splitlines()
    if dC not in (dP, exp): bad.append("deployed-stages.txt: only stage record 4 is allowed (staging=0149, one staging_attested_run_id, one staging_applied_sha256, in that order)")
    if not bad: print("backend    numbered: exactly the 14 reviewed drafts moved to 0136–0149, byte for byte; nothing else under supabase/drafts or supabase/migrations")
else:
    extra = [f"{st} {p}" for st, p in got if (st, p) not in numbered]; miss = [f"{st} {p}" for st, p in numbered if (st, p) not in got]
    bad.append("backend is neither pinned nor the exact reviewed numbering: " + "; ".join((["unexpected " + x for x in extra] + ["missing " + x for x in miss])[:8]))
aP, aC = applied(P), applied(C)
if aP != "9d690edf56c022ce": bad.append(f"P12's 0001–0135 digest is {aP}, not Main's 9d690edf56c022ce")
if aC != "9d690edf56c022ce": bad.append(f"0001–0135 differ from the applied files ({aC}, wanted 9d690edf56c022ce)")
else: print("history    0001–0135 are the applied files (9d690edf56c022ce, Main's digest)")
for x in bad: print("BACKEND    " + x)
sys.exit(1 if bad else 0)
PY2
bash docs/release/ws7/verify-lost-response-files.sh "$C" | tail -1 | grep -q UNCHANGED && echo "lost-resp  the four accepted files, unchanged" || { echo "LOST-RESP  CHANGED: new independent review needed"; bad=1; }
# feature switches (15 Dec: no keyword filter, which a trailing "# check" could defeat). A switch is ON if a build can
# read it: any env of any eas.json profile, any workflow, any committed mobile/.env* other than .env.example, app.json.
python3 - "$C" <<'PY3' || bad=1
import json, re, subprocess, sys
C = sys.argv[1]; bad = []
run = lambda *a: subprocess.run(["git", *a], capture_output=True)
SW = ("EXPO_PUBLIC_PUSH", "EXPO_PUBLIC_PHOTO_UPLOADS", "EXPO_PUBLIC_FEE_PAYMENTS")
eas = json.loads(run("show", f"{C}:mobile/eas.json").stdout or b"{}")
for name, prof in (eas.get("build") or {}).items():
    for k in SW:
        if k in (prof.get("env") or {}): bad.append(f"eas.json profile {name} sets {k}")
files = [f for f in run("ls-tree", "-r", "--name-only", C, "--", ".github/workflows", "mobile").stdout.decode().splitlines()
         if f.startswith(".github/workflows/") or re.fullmatch(r"mobile/\.env[^/]*", f) or f == "mobile/app.json"]
assign = re.compile(r"(EXPO_PUBLIC_(?:PUSH|PHOTO_UPLOADS|FEE_PAYMENTS))\s*[:=]\s*[\"']?\s*(1|true|on|yes|enabled)\b", re.I)
for f in files:
    if f == "mobile/.env.example": continue
    for i, l in enumerate(run("show", f"{C}:{f}").stdout.decode(errors="replace").splitlines(), 1):
        m = assign.search(l)
        if m: bad.append(f"{f}:{i} switches {m.group(1)} on")
ex = run("show", f"{C}:mobile/.env.example").stdout.decode()
if assign.search(ex): bad.append("mobile/.env.example switches a feature on (copied into local .env files)")
for x in bad: print("SWITCH     " + x)
if not bad: print("switch     push, photo uploads, fee payments: not switched on by any eas.json profile, workflow, .env or app.json")
sys.exit(1 if bad else 0)
PY3
# every intended functional change must be PRESENT (a list of allowed paths alone would pass an empty candidate)
need() { git show "$C:$2" 2>/dev/null | grep -qF -- "$3" && echo "intended   $1" || { echo "MISSING    $1 ($2)"; bad=1; }; }
need "reopen a closed court (calendar → details)"            "mobile/app/desk/(ws)/calendar.tsx" 'pathname: "/desk/closure"'
need "closure details screen with confirmation"               "mobile/app/desk/closure.tsx" 'Keep it closed'
need "reception may close and reopen (close_court: 1)"       "mobile/lib/desk/access.ts" 'close_court: 1'
need "hidden is not gone (membership re-read before 'already')" "mobile/lib/desk/source.ts" 'db.rpc("my_clubs", {})'
need "Home: next booking before the areas question"         "mobile/app/(tabs)/index.tsx" 'userId && next ? <AreasQuestionCard'
need "club logo on the workspace overview"                   "mobile/app/desk/(ws)/overview.tsx" 'ClubLogo'
need "approved permission-card wording"                      "mobile/lib/push/texts.ts" 'Stay in the loop'
need "Arabic left-to-right correction (385a649a)"            "mobile/app.json" 'withLtrLayout'
need "photo uploads off by switch"                           "mobile/lib/photoSwitch.ts" 'EXPO_PUBLIC_PHOTO_UPLOADS'
need "fingerprint only from a lockfile-exact node_modules"   "mobile/scripts/release-manifest.mjs" 'lockfileProblems'
# server-side switches the build reads: push and photos not approved
git show "$C:mobile/release/requirements.json" | python3 -c "import json,sys;a=json.load(sys.stdin).get('approvedFeatures',{});sys.exit(1 if any(a.get(k) for k in ('push','photoUploads','photos','feePayments','payments')) else 0)" \
  && echo "switch     approvedFeatures: push, photos, payments not approved" || { echo "SWITCH     approvedFeatures approves push, photos or payments"; bad=1; }
git diff --quiet "$P" "$C" -- mobile/assets mobile/assets/artwork-approvals.json && echo "assets     unchanged since P12 (icon C, logos, splash, approved artwork)" || { echo "ASSETS     changed since P12: visual review needed"; bad=1; }
[ $bad = 0 ] && echo "EXPECTED DELTA: PASS" || { echo "EXPECTED DELTA: FAIL"; exit 1; }
