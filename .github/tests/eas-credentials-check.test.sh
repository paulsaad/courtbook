#!/usr/bin/env bash
# Local test of eas-credentials-check.mjs with mocked EAS answers (fetch is replaced; no network, no Expo account).
# Review 30 Nov: an iOS pilot build needs valid App Store distribution credentials.   bash .github/tests/eas-credentials-check.test.sh
set -u
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cat > "$work/mock.mjs" <<'MOCK'
import { readFileSync } from "node:fs";
globalThis.fetch = async () => ({ json: async () => JSON.parse(readFileSync(process.env.FIXTURE, "utf8")) });
MOCK
FUTURE=2099-01-01T00:00:00.000Z; PAST=2020-01-01T00:00:00.000Z
fixture() {   # iOS build credentials JSON list → fixture file
  cat > "$work/f.json" <<JSON
{"data":{"app":{"byFullName":{"androidAppCredentials":[{"applicationIdentifier":"${BUNDLE:-app.matchslot.mobile}","androidAppBuildCredentialsList":[{"name":"k","isDefault":${ADEF:-true},"androidKeystore":{"type":"JKS","keyAlias":"a","createdAt":"2026-11-01","sha256CertificateFingerprint":"${AFP-B6:20:7E:48:32:B5:27:92:84:C4:1B:7F:F4:10:CF:A0:1A:DD:AF:49:D0:48:A1:DB:E0:B4:8A:66:96:3B:DA:ED}"}}${EXTRA_ANDROID:-}]}],
 "iosAppCredentials":[{"appleAppIdentifier":{"bundleIdentifier":"${BUNDLE:-app.matchslot.mobile}"},"iosAppBuildCredentialsList":$1}]}}}}
JSON
}
# WS2 (10 Dec): each credential now carries its profile content (synthetic, lib/profile-fixture.mjs). Default content:
# a profile that fits app.courtbook.mobile's test team setup is not possible (CourtBook is retired), so these legacy
# cases run against MatchSlot's live bundle, and the profile content matches the distribution type.
PF="$here/tests/lib/profile-fixture.mjs"
TEAM=28GH75WDR6; LIVE=app.matchslot.mobile; STG=app.matchslot.mobile.staging
prof() { node "$PF" "$1"; }
P_STORE=$(prof "{\"ProvisionedDevices\":null,\"entitlements\":{\"application-identifier\":\"$TEAM.$LIVE\"}}")
P_ADHOC_LIVE=$(prof "{\"entitlements\":{\"application-identifier\":\"$TEAM.$LIVE\"}}")
cred() { local content=${5:-}; [ -z "$content" ] && { [ "$1" = APP_STORE ] && content=$P_STORE || content=$P_ADHOC_LIVE; }
  echo "{\"iosDistributionType\":\"$1\",\"distributionCertificate\":{\"validityNotAfter\":\"$2\",\"serialNumber\":\"1A2B3C4D\"},\"provisioningProfile\":{\"expiration\":\"$3\",\"status\":\"$4\",\"provisioningProfile\":\"$content\",\"appleDevices\":[{\"id\":\"d1\",\"identifier\":\"00008030-0018188A2E90402E\"}]}}"; }
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1  [got: $2 | want: $3]"; fi; }
echo '{"aps-environment":true,"com.apple.developer.applesignin":["Default"]}' > "$work/ent.json"
run() { FIXTURE="$work/f.json" EXPO_TOKEN=t IOS_REQUIRED_ENTITLEMENTS_FILE="${ENTF-$work/ent.json}" node --import "$work/mock.mjs" "$here/scripts/eas-credentials-check.mjs" "${BUNDLE:-app.matchslot.mobile}" "$@" > "$work/out" 2>&1; echo $?; }

fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "iOS pilot: valid App Store credentials accepted" "$(run ios pilot)" 0
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE)]"
check "iOS pilot: only ad hoc (test-phone) credentials refused" "$(run ios pilot)" 1
check "  ...and the message says why" "$(grep -c 'none of type APP_STORE (found: AD_HOC)' "$work/out")" 1
check "iOS live (test phones): ad hoc credentials still accepted" "$(run ios live)" 0
fixture "[$(cred APP_STORE $PAST $FUTURE ACTIVE)]"
check "iOS pilot: expired App Store certificate refused" "$(run ios pilot)" 1
fixture "[$(cred APP_STORE $FUTURE $PAST ACTIVE)]"
check "iOS pilot: expired App Store provisioning profile refused" "$(run ios pilot)" 1
fixture "[$(cred APP_STORE $FUTURE $FUTURE INVALID)]"
check "iOS pilot: App Store profile not active refused" "$(run ios pilot)" 1
fixture "[$(cred APP_STORE $FUTURE not-a-date ACTIVE)]"
check "iOS pilot: unreadable expiry date refused" "$(run ios pilot)" 1
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE),$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "iOS pilot: App Store credentials found among others accepted" "$(run ios pilot)" 0
fixture "[]"
check "iOS pilot: no iOS credentials at all refused" "$(run ios pilot)" 1
check "Android pilot: unchanged, the keystore is enough" "$(run android pilot)" 0
# 18 Dec: the iOS closed test (TestFlight) signs like the pilot: the live bundle's App Store credentials
fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "iOS closedtest: valid App Store credentials accepted" "$(run ios closedtest)" 0
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE)]"
check "iOS closedtest: only ad hoc credentials refused" "$(run ios closedtest)" 1
fixture "[$(cred APP_STORE $PAST $FUTURE ACTIVE)]"
check "iOS closedtest: expired App Store certificate refused" "$(run ios closedtest)" 1
fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "iOS closedtest: the staging bundle is refused" "$(BUNDLE=app.matchslot.mobile.staging run ios closedtest)" 1
check "an unknown app name is a usage error" "$(run ios store)" 2

# --- WS2 (10 Dec): the profile's content is checked against the app (build #22 failed in Xcode for want of this) ---
BUNDLE=$STG
P_STG=$(prof '{}')
P_STG_NOPUSH=$(prof '{"entitlements":{"aps-environment":null}}')
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG")]"
check "iOS staging: profile with Push + Sign In with Apple, iPhone, certificate accepted" "$(run ios staging)" 0
check "  ...and its summary is printed without secrets" "$(grep -c 'ios profile: AD_HOC, team 28GH75WDR6, app.matchslot.mobile.staging, until .*, 1 device(s), 1 certificate(s), entitlements: aps-environment, com.apple.developer.applesignin' "$work/out")" 1
check "  ...and no profile bytes are printed" "$(grep -c "${P_STG:0:40}" "$work/out")" 0
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG_NOPUSH")]"
check "#22 reproduced: staging profile without Push Notifications refused before the build" "$(run ios staging)" 1
check "  ...naming the capability and the fix" "$(grep -c 'does not include aps-environment (Push Notifications capability)' "$work/out")" 1
check "  ...with the fix instructions" "$(grep -c 'regenerate the profile' "$work/out")" 1
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_ADHOC_LIVE")]"
check "staging build offered the live app's profile: refused (wrong variant)" "$(run ios staging)" 1
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "bm90IGEgcHJvZmlsZQ==")]"
check "malformed profile content refused" "$(run ios staging)" 1
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "")]"
check "profile content missing from EAS refused" "$(run ios staging)" 1
# 11 Dec review: the set EAS will take, not a filtered list; EAS's own status and dates; incomplete sets
incomplete='{"iosDistributionType":"AD_HOC","distributionCertificate":{"validityNotAfter":"'$FUTURE'","serialNumber":"1A2B3C4D"},"provisioningProfile":null}'
fixture "[$incomplete,$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG")]"
check "staging: an incomplete ad hoc set beside a fitting one is still ambiguous (EAS may take the incomplete one)" "$(BUNDLE=$STG run ios staging)" 1
fixture "[$incomplete]"
check "staging: the only ad hoc set has no profile: refused as missing" "$(BUNDLE=$STG run ios staging)" 1
check "  ...saying the profile is missing" "$(grep -c 'have no provisioning profile' "$work/out")" 1
fixture "[$(cred AD_HOC $PAST $FUTURE ACTIVE "$P_STG")]"
check "staging: distribution certificate expired (EAS's own date): refused" "$(BUNDLE=$STG run ios staging)" 1
fixture "[$(cred AD_HOC $FUTURE $FUTURE INVALID "$P_STG")]"
check "staging: EAS says the profile is INVALID: refused" "$(BUNDLE=$STG run ios staging)" 1
fixture "[$(cred AD_HOC $FUTURE $PAST ACTIVE "$P_STG")]"
check "staging: EAS says the profile expired: refused" "$(BUNDLE=$STG run ios staging)" 1
cat > "$work/f.json" <<JSON
{"data":{"app":{"byFullName":{"androidAppCredentials":[],"iosAppCredentials":[
 {"appleAppIdentifier":{"bundleIdentifier":"$STG"},"iosAppBuildCredentialsList":[$(cred APP_STORE $FUTURE $FUTURE ACTIVE "$P_STG")]},
 {"appleAppIdentifier":{"bundleIdentifier":"$STG"},"iosAppBuildCredentialsList":[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG")]}]}}}}
JSON
check "staging: two app credential records for one bundle (EAS takes the first, which has no ad hoc set): refused as ambiguous" "$(BUNDLE=$STG run ios staging)" 1
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG")]"
check "no profile content, certificate or private material is printed (no base64 profile, no p12)" "$(BUNDLE=$STG run ios staging >/dev/null; grep -c "${P_STG:0:40}\|certificateP12\|BEGIN" "$work/out")" 0
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG"),$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG_NOPUSH")]"
check "two ad hoc credential sets (one fitting): refused as ambiguous, never 'one of them fits' (review 10 Dec)" "$(run ios staging)" 1
check "  ...saying which profile the build would use is ambiguous" "$(grep -c 'is ambiguous' "$work/out")" 1
fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE "$P_STG"),$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG_NOPUSH")]"
check "staging (internal → ad hoc): a fitting App Store set does not count; the ad hoc one EAS uses lacks Push → refused" "$(run ios staging)" 1
fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG")]"
check "required entitlements not computed: refused (never 'nothing required')" "$(ENTF=/nonexistent run ios staging)" 1
check "staging app name with the live bundle: refused" "$(BUNDLE=$LIVE run ios staging)" 1
AFP=11:22:33 fixture "[$(cred AD_HOC $FUTURE $FUTURE ACTIVE "$P_STG")]"   # WS9: the staging key is not the live one
check "Android staging: unaffected by the iOS profile check" "$(run android staging)" 0
# 15 Dec, run #25: Expo reports the provisioning profile status in lower case ("active"); the fixtures above used an
# invented "ACTIVE", so a real, valid profile was refused. Expo's actual value must be accepted (both spellings), and
# every other status still refused, on both the staging (ad hoc) and the pilot (App Store) paths.
BUNDLE=$STG
fixture "[$(cred AD_HOC $FUTURE $FUTURE active "$P_STG")]"
check "status as Expo reports it (active): staging ad hoc profile accepted" "$(run ios staging)" 0
check "  ...and its content was still checked (team, bundle, entitlements printed)" "$(grep -c 'ios profile: ' "$work/out")" 1
for st in expired invalid EXPIRED INVALID " active" "" ; do
  fixture "[$(cred AD_HOC $FUTURE $FUTURE "$st" "$P_STG")]"
  check "status '$st': staging ad hoc profile refused" "$(run ios staging)" 1
done
fixture "[$(cred AD_HOC $FUTURE $FUTURE active "$P_STG")]"; sed -i 's/"status":"active",//' "$work/f.json"
check "status missing: staging ad hoc profile refused" "$(run ios staging)" 1
fixture "[$(cred AD_HOC $FUTURE $FUTURE active "$P_STG_NOPUSH")]"
check "status active does not excuse a missing entitlement (no Push): refused" "$(run ios staging)" 1
fixture "[$(cred AD_HOC $PAST $FUTURE active "$P_STG")]"
check "status active does not excuse an expired certificate: refused" "$(run ios staging)" 1
fixture "[$(cred AD_HOC $FUTURE $PAST active "$P_STG")]"
check "status active does not excuse an expired profile: refused" "$(run ios staging)" 1
unset BUNDLE
fixture "[$(cred APP_STORE $FUTURE $FUTURE active)]"
check "status as Expo reports it (active): pilot App Store credentials accepted" "$(run ios pilot)" 0
for st in expired invalid " active" ""; do
  fixture "[$(cred APP_STORE $FUTURE $FUTURE "$st")]"
  check "status '$st': pilot App Store credentials refused" "$(run ios pilot)" 1
done
# WS9 (24 Dec): the Play upload key pinned for the live package
fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "Android closedtest: the Play upload key accepted" "$(run android closedtest)" 0
AFP=AA:BB:CC fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "Android closedtest: another key refused" "$(run android closedtest)" 1
check "  ...and the message names the expected key" "$(grep -c 'not the Play upload key B6:20' "$work/out")" 1
check "Android pilot: another key refused" "$(run android pilot)" 1
check "Android live: another key refused" "$(run android live)" 1
AFP= fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "Android closedtest: no fingerprint reported refused" "$(run android closedtest)" 1
EXTRA_ANDROID=',{"name":"k2","isDefault":true,"androidKeystore":{"type":"JKS","keyAlias":"b","createdAt":"2026-12-01","sha256CertificateFingerprint":"AA"}}' fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "Android closedtest: two default keys (ambiguous) refused" "$(run android closedtest)" 1
# 24 Dec (Aux's review of b7ea0a1a): a set with no keystore is never silently skipped
EXTRA_ANDROID=',{"name":"k0","isDefault":true,"androidKeystore":null}' fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "Android closedtest: a second default set with no keystore makes the choice ambiguous: refused" "$(run android closedtest)" 1
check "  ...as ambiguous (before: the empty set was dropped and the other accepted)" "$(grep -c 'is ambiguous' "$work/out")" 1
ADEF=false EXTRA_ANDROID=',{"name":"k0","isDefault":true,"androidKeystore":null}' fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "Android closedtest: the default set has no keystore: refused, no TypeError" "$(run android closedtest)" 1
check "  ...with the clear message" "$(grep -c 'has no keystore' "$work/out")" 1
check "  ...and no stack trace" "$(grep -c 'TypeError' "$work/out")" 0
ADEF=false EXTRA_ANDROID=',{"name":"k0","isDefault":false,"androidKeystore":null}' fixture "[$(cred APP_STORE $FUTURE $FUTURE ACTIVE)]"
check "Android closedtest: two sets, none default (one empty): refused as ambiguous" "$(run android closedtest)" 1
unset ADEF EXTRA_ANDROID
BUNDLE=app.matchslot.mobile.staging fixture "[]"
check "Android staging: signed with the LIVE key refused" "$(BUNDLE=app.matchslot.mobile.staging run android staging)" 1
BUNDLE=app.matchslot.mobile.staging AFP=11:22:33 fixture "[]"
check "Android staging: its own key accepted" "$(BUNDLE=app.matchslot.mobile.staging run android staging)" 0
unset AFP EXTRA_ANDROID
unset BUNDLE
echo "eas-credentials-check: $pass ok, $fail failed"
[ "$fail" -eq 0 ]
