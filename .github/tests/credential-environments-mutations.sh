#!/usr/bin/env bash
# G1/G2: proves credential-environments.py catches each way the protection could be undone.
# Each case copies the workflows to a temporary folder, breaks one thing, and expects the check
# to FAIL naming that thing. Runs locally; reads files only.
#   bash .github/tests/credential-environments-mutations.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SRC="$HERE/../workflows"; CHECK="$HERE/credential-environments.py"
pass=0; failn=0

python3 "$CHECK" "$SRC" >/dev/null || { echo "FAIL baseline: the unbroken workflows do not pass"; exit 1; }
echo "ok   M0 baseline passes"

# mut <id> <label> <expected text> <python snippet editing dict `f` of filename -> text>
mut() {
  local id="$1" label="$2" want="$3" code="$4" tmp out
  tmp=$(mktemp -d); cp "$SRC"/*.yml "$tmp"/
  python3 - "$tmp" "$code" <<'EOF' || { echo "FAIL $1 mutation did not apply"; }
import pathlib, sys
d = pathlib.Path(sys.argv[1]); f = {p.name: p.read_text() for p in d.glob("*.yml")}
def sub(name, old, new, count=1):
    assert f[name].count(old) >= count and old, f"{name}: {old!r} not found"
    f[name] = f[name].replace(old, new, count)
exec(sys.argv[2])
for k, v in f.items(): (d / k).write_text(v)
EOF
  out=$(python3 "$CHECK" "$tmp" 2>&1); local rc=$?
  rm -rf "$tmp"
  if [ $rc -ne 0 ] && grep -qF -- "$want" <<<"$out"; then pass=$((pass+1)); echo "ok   $id $label"
  else failn=$((failn+1)); echo "FAIL $id $label (rc=$rc, wanted: $want)"; echo "$out" | sed 's/^/     | /' | head -8; fi
}
E="\${{ (inputs.app == 'staging' || inputs.app == 'closedtest') && 'eas' || 'eas-live' }}"   # 20 Dec: mobile-update.yml also serves closedtest (same form as mobile-build.yml)

mut M1  "e2e job loses its environment"            "e2e: reads STAGING_DB_URL in environment None" \
  'sub("mobile-android-e2e.yml", "    needs: placement\n    environment: staging-db\n", "    needs: placement\n")'
mut M2  "Expo job uses eas for the live app too"   "reads EXPO_TOKEN in environment 'eas'" \
  "sub('mobile-update.yml', \"    environment: $E\n\", '    environment: eas\n')"
mut M3  "Expo job no longer waits for the target check" "without needs: target" \
  'sub("mobile-build.yml", "    needs: target\n", "")'
mut M4  "rollback republishes onto the group's own branch" "update:republish without --destination-branch" \
  'sub("mobile-update.yml", " --destination-branch \"$CHANNEL\"", "")'
mut M5  "rollback skips the group's branch check"  "without checking the group's branch first" \
  'sub("mobile-update.yml", "          eas update:view \"$GROUP\" --json > /tmp/group.json\n", "")'
mut M6  "Sentry token back in the e2e job"         "e2e: reads SENTRY_AUTH_TOKEN in environment 'staging-db'" \
  'sub("mobile-android-e2e.yml", "      SENTRY_DISABLE_AUTO_UPLOAD: \"true\"\n", "      SENTRY_AUTH_TOKEN: ${{ secrets.SENTRY_AUTH_TOKEN }}\n      SENTRY_DISABLE_AUTO_UPLOAD: \"true\"\n")'
mut M7  "new workflow reads the Expo token without an environment" "rogue.yml:x: reads EXPO_TOKEN in environment None" \
  'f["rogue.yml"] = "on: workflow_dispatch\njobs:\n  x:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n        env:\n          T: ${{ secrets.EXPO_TOKEN }}\n"'
mut M8  "pull_request_target trigger"               "trigger pull_request_target is not allowed" \
  'sub("web-checks.yml", "on:\n", "on:\n  pull_request_target:\n")'
mut M9  "in-job check moved before the channel is known" "runs before eas-app-env.sh" \
  'import re; t=f["mobile-build.yml"]; blk=re.search(r"\n      - name: Target matches the approved environment\n(?:        .*\n)+", t).group(0); t=t.replace(blk, "\n"); t=t.replace("\n      - uses: actions/checkout@v4\n\n      - name: Fail early", "\n      - uses: actions/checkout@v4\n" + blk + "\n      - name: Fail early", 1); f["mobile-build.yml"]=t'
mut M10 "target check stops checking the Expo token's placement" "does not check that EXPO_TOKEN is not a repository secret" \
  'sub("mobile-update.yml", "          REPO_EXPO_TOKEN: ${{ secrets.EXPO_TOKEN != '"''"' }}\n", "")'
mut M11 "presence check in a gated job"            "presence check of STAGING_DB_URL outside a guard job" \
  'sub("staging-db.yml", "      LIVE_REF: lgujfbwunokobjxlvpuf\n", "      LIVE_REF: lgujfbwunokobjxlvpuf\n      HAS: ${{ secrets.STAGING_DB_URL != '"''"' }}\n")'
mut M12 "Expo workflow also runs on push"          "Expo job must be manual only" \
  'sub("mobile-update.yml", "on:\n  workflow_dispatch:\n", "on:\n  push:\n  workflow_dispatch:\n")'
mut M13 "one job reads both kinds of credential"   "reads both Expo/Sentry and staging-database credentials" \
  'sub("mobile-build.yml", "          EXPO_TOKEN: ${{ secrets.EXPO_TOKEN }}\n", "          EXPO_TOKEN: ${{ secrets.EXPO_TOKEN }}\n          DB: ${{ secrets.STAGING_DB_URL }}\n")'
mut M14 "guard job given an environment"           "guard job must name no environment" \
  'sub("staging-db.yml", "    name: Secret placement check (no secret)\n", "    name: Secret placement check (no secret)\n    environment: staging-db\n")'
mut M15 "workflow-level env reads a secret"         "workflow-level env reads a secret" \
  'sub("staging-db.yml", "\njobs:\n", "\nenv:\n  X: ${{ secrets.STAGING_DB_URL }}\n\njobs:\n")'

if [ -f "$SRC/db-url-check.yml" ]; then
mut M16 "database check may also choose live-backup"   "environment choices must be within" \
  'sub("db-url-check.yml", "options: [staging-db, staging-backup]", "options: [staging-db, staging-backup, live-backup]")'
mut M17 "database check also reads the server key"      "only STAGING_DB_URL" \
  'sub("db-url-check.yml", "          DB_URL: ${{ secrets.STAGING_DB_URL }}\n", "          DB_URL: ${{ secrets.STAGING_DB_URL }}\n          K: ${{ secrets.STAGING_SERVICE_ROLE_KEY }}\n")'
mut M18 "database check runs another command"           "the only step with a secret must be" \
  'sub("db-url-check.yml", "        run: python3 -I .github/scripts/db-url-check.py\n", "        run: python3 -I .github/scripts/db-url-check.py; psql \"$DB_URL\" -c \"select 1\"\n")'
mut M19 "database check also runs on push"              "must be manual only" \
  'sub("db-url-check.yml", "on:\n  workflow_dispatch:\n", "on:\n  push:\n  workflow_dispatch:\n")'
mut M20 "hand-chosen environment used by another workflow" "only db-url-check.yml may" \
  'f["other.yml"] = "on:\n  workflow_dispatch:\n    inputs:\n      environment:\n        type: choice\n        options: [staging-db]\njobs:\n  x:\n    runs-on: ubuntu-latest\n    environment: ${{ inputs.environment }}\n    steps:\n      - run: echo\n        env:\n          D: ${{ secrets.STAGING_DB_URL }}\n"'
mut M21 "database check gets write access"              "permissions must be" \
  'sub("db-url-check.yml", "    permissions:\n      contents: read\n", "    permissions:\n      contents: write\n")'
fi

if [ -f "$SRC/credential-check.yml" ]; then
mut M22 "credential check may also choose live-backup"  "environment choices must be within" \
  'sub("credential-check.yml", "options: [eas, eas-live, staging-db]", "options: [eas, eas-live, staging-db, live-backup]")'
mut M23 "expo step also gets the database URL"          "only the listed credential-check commands" \
  'sub("credential-check.yml", "          EXPO_TOKEN: ${{ secrets.EXPO_TOKEN }}\n", "          EXPO_TOKEN: ${{ secrets.EXPO_TOKEN }}\n          D: ${{ secrets.STAGING_DB_URL }}\n")'
mut M24 "server-key step given the tester password"     "only the listed credential-check commands" \
  'sub("credential-check.yml", "          SERVICE_KEY: ${{ secrets.STAGING_SERVICE_ROLE_KEY }}\n", "          SERVICE_KEY: ${{ secrets.STAGING_TESTER_PASSWORD }}\n")'
mut M25 "expo job condition widened to staging-db"      "condition must be exactly" \
  'sub("credential-check.yml", "    if: inputs.environment == '"'"'eas'"'"' || inputs.environment == '"'"'eas-live'"'"'\n", "    if: always()\n")'
mut M26 "credential check runs on push"                 "must be manual only" \
  'sub("credential-check.yml", "on:\n  workflow_dispatch:\n", "on:\n  push:\n  workflow_dispatch:\n")'
mut M27 "credential check job gets write access"        "job permissions must be contents: read" \
  'sub("credential-check.yml", "    environment: staging-db\n    permissions:\n      contents: read\n", "    environment: staging-db\n    permissions:\n      contents: write\n")'
mut M28 "a step runs another command with the token"    "only the listed credential-check commands" \
  'sub("credential-check.yml", "        run: python3 -I .github/scripts/credential-check.py expo\n", "        run: curl https://example.com\n")'
mut M29 "context job reads a value"                     "context job reads the value of EXPO_TOKEN" \
  'sub("credential-check.yml", "          REPO_EXPO_TOKEN: ${{ secrets.EXPO_TOKEN != '"''"' }}\n", "          REPO_EXPO_TOKEN: ${{ secrets.EXPO_TOKEN }}\n")'
mut M30 "an extra job reads a secret"                   "only the expo and staging jobs" \
  'sub("credential-check.yml", "\n  staging:\n", "\n  extra:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo\n        env:\n          T: ${{ secrets.EXPO_TOKEN }}\n\n  staging:\n")'
fi

mut M31 "live job loses its environment"            "live: reads LIVE_DB_URL in environment None" \
  'sub("live-db.yml", "    environment: live-db\n", "")'
mut M32 "live job no longer waits for its guard"    "environment live-db without needs: live-guard" \
  'sub("live-db.yml", "    needs: live-guard\n", "")'
mut M33 "live guard stops checking LIVE_DB_URL placement" "guard does not check that LIVE_DB_URL is not a repository secret" \
  'sub("live-db.yml", "          REPO_LIVE_DB_URL: ${{ secrets.LIVE_DB_URL != '"''"' }}\n", "")'
mut M34 "live job runs in the staging-db environment" "reads LIVE_DB_URL in environment 'staging-db'" \
  'sub("live-db.yml", "    environment: live-db\n", "    environment: staging-db\n")'
mut M35 "staging job reads the live credential"     "reads LIVE_DB_URL in environment 'staging-db'" \
  'sub("staging-db.yml", "      DB: ${{ secrets.STAGING_DB_URL }}\n", "      DB: ${{ secrets.STAGING_DB_URL }}\n      L: ${{ secrets.LIVE_DB_URL }}\n")'

echo "$pass passed, $failn failed"
[ "$failn" -eq 0 ]
