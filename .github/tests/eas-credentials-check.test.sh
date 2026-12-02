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
{"data":{"app":{"byFullName":{"androidAppCredentials":[{"applicationIdentifier":"app.courtbook.mobile","androidAppBuildCredentialsList":[{"name":"k","isDefault":true,"androidKeystore":{"type":"JKS","keyAlias":"a","createdAt":"2026-11-01"}}]}],
 "iosAppCredentials":[{"appleAppIdentifier":{"bundleIdentifier":"app.courtbook.mobile"},"iosAppBuildCredentialsList":$1}]}}}}
JSON
}
cred() { echo "{\"iosDistributionType\":\"$1\",\"distributionCertificate\":{\"validityNotAfter\":\"$2\"},\"provisioningProfile\":{\"expiration\":\"$3\",\"status\":\"$4\",\"appleDevices\":[]}}"; }
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1  [got: $2 | want: $3]"; fi; }
run() { FIXTURE="$work/f.json" EXPO_TOKEN=t node --import "$work/mock.mjs" "$here/scripts/eas-credentials-check.mjs" app.courtbook.mobile "$@" > "$work/out" 2>&1; echo $?; }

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
check "an unknown app name is a usage error" "$(run ios store)" 2
echo "eas-credentials-check: $pass ok, $fail failed"
[ "$fail" -eq 0 ]
