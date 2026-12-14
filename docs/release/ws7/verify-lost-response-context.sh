#!/usr/bin/env bash
# WS8 (Main, 14 Dec): the lost-response mechanism's SURROUNDINGS at a ref. Matching the four files (verify-lost-response-
# files.sh) is not enough if the code that registers or gates them changed. Read-only; needs nothing but git.
#   bash docs/release/ws7/verify-lost-response-context.sh <ref>
# Checks:
#   1. the four protected files are the accepted ones (calls verify-lost-response-files.sh);
#   2. exactly these modules import mobile/lib/testFaults: app/(tabs)/profile.tsx, app/_layout.tsx,
#      components/TestFaultBanner.tsx, lib/pendingReservation.ts (a new importer = a new entry point: new review);
#   3. the gates are present, word for word: the staging-app-only availability, setFault's refusal, the fixture
#      account and club tests, the profile switch behind TEST_BUILD and faultsAvailable(), the test-build rule, the
#      variant taken from the native bundle id, and the two reservation calls wrapped;
#   4. no build profile or workflow sets a variable that could turn faults on (there is none: availability is native).
# Exit 0 only when all pass. CONTROL=<name> plants a defect in a scratch copy and must make it fail (see the self-test).
set -u
REF=${1:?usage: verify-lost-response-context.sh <git ref>}
cd "$(git rev-parse --show-toplevel)"
REF=$(git rev-parse -q --verify "$REF^{commit}") || { echo "unknown ref: $1"; exit 2; }
bad=0
show() { git show "$REF:$1" 2>/dev/null; }
here=$(dirname "$0")
bash "$here/verify-lost-response-files.sh" "$REF" >/tmp/lrf.$$ 2>&1 && echo "files    the four protected files are the accepted ones" || { echo "FILES    $(tail -1 /tmp/lrf.$$)"; bad=1; }
rm -f /tmp/lrf.$$
want='mobile/app/(tabs)/profile.tsx
mobile/app/_layout.tsx
mobile/components/TestFaultBanner.tsx
mobile/lib/pendingReservation.ts'
got=$(git grep -l -E "from \"(\.\./)*(\./)?(lib/)?testFaults\"|from \"\./testFaults\"" "$REF" -- mobile ':!mobile/__tests__' ':!mobile/e2e' 2>/dev/null | sed "s/^$REF://" | sort)
[ "$got" = "$(echo "$want" | sort)" ] && echo "imports  testFaults is imported by exactly the 4 reviewed modules" || { echo "IMPORTS  testFaults importers differ: [$(echo "$got" | paste -sd' ')]"; bad=1; }
need() {  # file, fixed string, what
  show "$1" | grep -qF -- "$2" && echo "gate     $3" || { echo "GATE     missing: $3 ($1)"; bad=1; }
}
need mobile/lib/testFaults.ts 'let available = installedVariant === "staging";' "faults exist only in the staging app (native bundle id)"
need mobile/lib/testFaults.ts 'if (!available && f !== "off") return false;' "setFault refuses outside the staging app"
need mobile/lib/testFaults.ts 'export const FIXTURE_ACCOUNT_ID = /^df09\d{2}00-0000-4000-8000-0000000000\d{2}$/;' "a fault acts only for a dfx-090 fixture account"
need mobile/lib/testFaults.ts "if (error || !/^dfx-090-/.test(club?.fixture_generation ?? \"\")) return { ok: false, why: \"club\" };" "a fault acts only at a dfx-090 fixture club (read fresh)"
need mobile/lib/testBuild.ts 'return dev || channel === "preview" || variant === "staging";' "test builds: development, preview channel, staging app"
need mobile/lib/appIdentity.ts 'export const installedVariant: Variant | null = variantFromAppId(Application.applicationId);' "the variant comes from the native bundle id"
need "mobile/app/(tabs)/profile.tsx" '{TEST_BUILD && (' "the profile's test tools are inside TEST_BUILD"
need "mobile/app/(tabs)/profile.tsx" '{faultsAvailable() && (' "the fault switch is shown only when faults are available"
need mobile/lib/pendingReservation.ts 'reserve: (a, auth) => withReserveFault((x) => reserve(x, { auth }), a),' "the reservation call is the only wrapped write"
need mobile/lib/pendingReservation.ts 'withLookupFault((x) => findByToken(x, auth, e), t)' "the lookup by token is the only wrapped read"
if git grep -nE "FAULT|testFault" "$REF" -- mobile/eas.json mobile/app.json mobile/app.config.ts .github/workflows 2>/dev/null | grep -q .; then
  echo "SWITCH   a build profile or workflow mentions faults"; bad=1
else echo "switch   no build profile or workflow mentions faults (availability is native only)"; fi
c=$(git rev-parse --short=8 "$REF^{commit}")
[ $bad -eq 0 ] && echo "LOST-RESPONSE CONTEXT at $c: UNCHANGED (files, importers, gates)" || { echo "LOST-RESPONSE CONTEXT at $c: CHANGED — new independent review required"; exit 1; }
