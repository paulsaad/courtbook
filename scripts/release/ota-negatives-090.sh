#!/usr/bin/env bash
# WS9 (Aux, 16 Dec night): negative controls for OTA publishing of 0.9.0 to the two installed staging apps.
# Each control plants one defect and asserts that the REAL gate refuses it; positives assert the genuine state passes.
#   D  database stage   (mobile/scripts/ota-guard.mjs -> config/backendStage.js; the CI stage-attestation gate has
#                        its own suite, .github/tests/stage-attestation-check.test.mjs, run at the end)
#   F  native fingerprint (mobile/scripts/release-manifest.mjs verify against the contract's native fingerprints; the
#                        publish workflow's own gate asks EAS for an installed build with the same fingerprint)
#   I  app identity / database wiring (ota-guard.mjs -> buildGuard.js)
#   S  restricted features: push, photo uploads, payments (ota-guard.mjs, environment file and runner environment)
# Never publishes, never contacts EAS or a database. A throwaway worktree is removed at the end.
#   bash scripts/release/ota-negatives-090.sh [<ref, default HEAD>]
set -u
cd "$(git rev-parse --show-toplevel)"; TOP=$PWD; REF=$(git rev-parse "${1:-HEAD}")
W=$(mktemp -d); trap 'cd "$TOP"; git worktree remove --force "$W" >/dev/null 2>&1; rm -rf "$W"' EXIT
git worktree add -q --detach "$W" "$REF"
ln -s "$(readlink -f "$TOP/mobile/node_modules")" "$W/mobile/node_modules"
S=https://pwznauyioqykdwodwpvx.supabase.co; L=https://lgujfbwunokobjxlvpuf.supabase.co
pass=0; fail=0
expect() { # expect allow|refuse "label" command...
  local want=$1 label=$2; shift 2
  ( cd "$W/mobile" && "$@" ) >/tmp/otaneg.out 2>&1; local rc=$?
  local got=allow; [ $rc -ne 0 ] && got=refuse
  if [ "$got" = "$want" ]; then pass=$((pass+1)); printf 'ok    %-7s %s\n' "$want" "$label"
  else fail=$((fail+1)); printf 'FAIL  want %-6s got %-6s %s\n' "$want" "$got" "$label"; sed 's/^/        /' /tmp/otaneg.out | head -5; fi
}
envf() { printf '%s\n' "$@" > "$W/env.txt"; echo "$W/env.txt"; }
guard() { node scripts/ota-guard.mjs "$@"; }
# the staging native fingerprint of the worktree must equal the contract's (the installed staging build's)
fpcheck() { node --input-type=module -e '
  import { readFileSync } from "node:fs"; const { generate } = await import("./scripts/release-manifest.mjs");
  const k = JSON.parse(readFileSync("../docs/release/090/release-contract-090.json", "utf8"));
  const fp = generate({ profile: "staging" }).nativeFingerprint;
  if (fp !== k.native.staging) { console.error("fingerprint", fp.slice(0, 8), "!= contract", k.native.staging.slice(0, 8)); process.exit(1); }'; }

echo "== positives (the genuine candidate)"
expect allow  "staging update, staging database, no switch"            guard staging "$(envf EXPO_PUBLIC_SUPABASE_URL=$S APP_VARIANT=staging)"
expect allow  "runner environment clean"                               env -u EXPO_PUBLIC_PUSH -u EXPO_PUBLIC_PHOTO_UPLOADS -u EXPO_PUBLIC_FEE_PAYMENTS node scripts/ota-guard.mjs --runner-env
expect allow  "native fingerprint = contract (staging)"                fpcheck

echo "== I  app identity and database wiring"
expect refuse "staging app wired to the LIVE database"                 guard staging "$(envf EXPO_PUBLIC_SUPABASE_URL=$L APP_VARIANT=staging)"
expect refuse "staging channel building the LIVE app (no APP_VARIANT)" guard staging "$(envf EXPO_PUBLIC_SUPABASE_URL=$S)"
expect refuse "live (preview) update wired to staging"                 guard live "$(envf EXPO_PUBLIC_SUPABASE_URL=$S)"
expect refuse "pilot update wired to staging"                          guard pilot "$(envf EXPO_PUBLIC_SUPABASE_URL=$S)"
expect refuse "unknown app"                                            guard closedtest "$(envf EXPO_PUBLIC_SUPABASE_URL=$S)"

echo "== S  restricted features"
# 17 Dec (Paul): push and badges approved for the STAGING app only (requirements approvedFeatureApps); still refused on
# the live and pilot channels, with any spelling but "1", hidden, or from the runner. Photos and payments stay refused.
expect allow  "EXPO_PUBLIC_PUSH=1 in the staging channel (approved for staging)" guard staging "$(envf EXPO_PUBLIC_SUPABASE_URL=$S APP_VARIANT=staging EXPO_PUBLIC_PUSH=1)"
expect refuse "EXPO_PUBLIC_PUSH=1 in the pilot channel"                guard pilot "$(envf EXPO_PUBLIC_SUPABASE_URL=$L EXPO_PUBLIC_PUSH=1)"
expect refuse "EXPO_PUBLIC_PUSH=1 in the live channel"                 guard live "$(envf EXPO_PUBLIC_SUPABASE_URL=$L EXPO_PUBLIC_PUSH=1)"
expect refuse "EXPO_PUBLIC_PUSH=true in the staging channel"           guard staging "$(envf EXPO_PUBLIC_SUPABASE_URL=$S APP_VARIANT=staging EXPO_PUBLIC_PUSH=true)"
for sw in EXPO_PUBLIC_PUSH EXPO_PUBLIC_PHOTO_UPLOADS EXPO_PUBLIC_FEE_PAYMENTS; do
  [ "$sw" = EXPO_PUBLIC_PUSH ] || expect refuse "$sw=1 in the channel environment" guard staging "$(envf EXPO_PUBLIC_SUPABASE_URL=$S APP_VARIANT=staging $sw=1)"
  printf '%s\n' "$sw" > "$W/names.txt"
  expect refuse "$sw present but hidden (secret visibility)"           guard staging "$(envf EXPO_PUBLIC_SUPABASE_URL=$S APP_VARIANT=staging)" "$W/names.txt"
  expect refuse "$sw set (even empty) in the runner environment"       env "$sw=" node scripts/ota-guard.mjs --runner-env
done

echo "== D  database stage (planted in the worktree, restored after each)"
plant() { ( cd "$W" && eval "$1" ); }
restore() { ( cd "$W" && git checkout -q -- . && git clean -qfd supabase ); }
for m in "git rm -q supabase/migrations/0153_s9_internal_helper_grants.sql" \
         "git mv supabase/migrations/0152_club_reports_policy.sql supabase/migrations/0154_club_reports_policy.sql" \
         "printf '%s\n' '-- planted' >> supabase/migrations/0150_club_applications.sql" \
         "printf '%s\n' 'select 1;' > supabase/migrations/0154_extra.sql"; do
  plant "$m"; expect refuse "stage: $m" guard staging "$(envf EXPO_PUBLIC_SUPABASE_URL=$S APP_VARIANT=staging)"; restore
done

echo "== F  native fingerprint (planted native-input change)"
for m in "printf '%s\n' '// planted' >> mobile/config/backendStage.js" "printf '%s\n' '// planted' >> mobile/config/buildGuard.js" \
         "python3 -c 'import json;f=\"mobile/app.json\";j=json.load(open(f));j[\"expo\"][\"android\"][\"blockedPermissions\"].append(\"android.permission.CAMERA\");json.dump(j,open(f,\"w\"),indent=2)'"; do
  plant "$m"
  expect refuse "fingerprint: $(echo "$m" | cut -c1-70)" fpcheck
  restore
done

echo "== D  CI stage-attestation gate (its own suite)"
expect allow "stage-attestation-check.test.mjs (refusals R W H A B T E ... inside)" sh -c "cd .. && node --test .github/tests/stage-attestation-check.test.mjs"

echo "OTA NEGATIVES at ${REF:0:8}: $pass ok, $fail failed"
[ $fail -eq 0 ]
