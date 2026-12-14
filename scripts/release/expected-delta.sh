#!/usr/bin/env bash
# Expected-delta check for the 0.9.0 app successor (Aux, 14 Dec, WS14). Read-only.
#   bash scripts/release/expected-delta.sh <candidate-ref> [p12-ref]
# PASS only when, relative to P12 (65d06c92):
#   1. every changed path is in the reviewed list below (anything else: UNEXPECTED, a new review is needed);
#   2. the backend the app is pinned to is unchanged (supabase/drafts 8e2f2d37, supabase/migrations c986c569), or the
#      14 drafts are numbered exactly as reviewed (the only allowed backend change: Main's promotion);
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
mobile/release/requirements.json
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
'
# whole folders of test journeys (test code only; never in a release bundle: check-release-excludes.sh)
ALLOWED_DIRS='mobile/e2e/club090/ mobile/e2e/journeys/ mobile/e2e/payments-db/ mobile/e2e/device-states/ supabase/migrations/'
echo "== expected delta: $(git rev-parse --short "$C") against P12 $(git rev-parse --short "$P")"
# the baseline is P12 itself: any other base would hide or invent differences
[ "$(git rev-parse "$P")" = "$P12" ] || { echo "BASELINE   $(git rev-parse --short "$P") is not P12 65d06c92: refused"; bad=1; }
while IFS= read -r f; do
  [ -z "$f" ] && continue
  if echo "$ALLOWED" | grep -qxF "$f"; then echo "expected   $f"; continue; fi
  if [ "$f" = .github/tests/website-stage-compat/deployed-stages.txt ]; then echo "expected   $f (promotion record only: post-freeze-check.sh decides)"; continue; fi
  hit=0; for d in $ALLOWED_DIRS; do case "$f" in $d*) hit=1;; esac; done
  if [ $hit = 1 ]; then echo "expected   $f (test folder / numbered migration)"
  else case "$f" in mobile/app.json|mobile/app.config.ts|mobile/eas.json|mobile/package.json|mobile/package-lock.json|mobile/plugins/*|mobile/android/*|mobile/ios/*|mobile/assets/*) echo "NATIVE     $f (native or build configuration changed: new review and a new native build)";; *) echo "UNEXPECTED $f";; esac; bad=1; fi
done < <(git diff --name-only "$P" "$C")
d=$(git rev-parse --short=8 "$C:supabase/drafts" 2>/dev/null || echo none); m=$(git rev-parse --short=8 "$C:supabase/migrations")
if [ "$d" = 8e2f2d37 ] && [ "$m" = c986c569 ]; then echo "backend    drafts $d, migrations $m: the reviewed #467 backend"
else
  # numbered: every migration 0136-0149 must equal its reviewed draft byte for byte (requirements.json table)
  if git show "$C:mobile/release/requirements.json" | python3 -c "
import json,sys,subprocess,hashlib
r=json.load(sys.stdin)['backend']['stage']; ok=r.get('numbered') is True
for f in r['reviewed']['files']:
    b=subprocess.run(['git','show','$C:'+f['migration']],capture_output=True).stdout
    ok=ok and hashlib.sha256(b).hexdigest()==f['sha256']
sys.exit(0 if ok else 1)"; then echo "backend    numbered: 0136-0149 equal the 14 reviewed drafts byte for byte"
  else echo "BACKEND    drafts $d / migrations $m differ from the reviewed #467 backend and are not the reviewed numbering"; bad=1; fi
fi
bash docs/release/ws7/verify-lost-response-files.sh "$C" | tail -1 | grep -q UNCHANGED && echo "lost-resp  the four accepted files, unchanged" || { echo "LOST-RESP  CHANGED: new independent review needed"; bad=1; }
for v in EXPO_PUBLIC_PUSH EXPO_PUBLIC_PHOTO_UPLOADS EXPO_PUBLIC_FEE_PAYMENTS; do
  if git grep -q "$v" "$C" -- mobile/eas.json .github/workflows 2>/dev/null; then
    git grep -n "$v" "$C" -- mobile/eas.json .github/workflows | grep -vE "(forbid|refus|never|guard|check|grep|FORBID)" | grep -q . && { echo "SWITCH     $v appears where a build reads it"; bad=1; } || echo "switch     $v: only in guards"
  else echo "switch     $v: not set by any build profile or workflow"; fi
done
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
