#!/usr/bin/env bash
# G1/G2: behaviour of .github/scripts/secret-guard.sh, case by case. Runs locally; no network, no secret.
#   bash .github/tests/secret-guard-cases.sh
set -uo pipefail
G="$(cd "$(dirname "$0")/../scripts" && pwd)/secret-guard.sh"
pass=0; failn=0
FAKE=FAKE_TOKEN_VALUE_9f3a   # a value that must never appear in any output

# case_ <id> <label> <want ok|refused> <expected text or -> <mode> [VAR=value ...]
case_() {
  local label="$1 $2" want="$3" text="$4" mode="$5"; shift 5
  local out rc
  out=$(env -i PATH="$PATH" EXPO_TOKEN="$FAKE" STAGING_DB_URL="$FAKE" GITHUB_SHA=abc1234 "$@" bash "$G" "$mode" 2>&1); rc=$?
  local got=ok; [ $rc -eq 0 ] || got=refused
  local why=""
  [ "$got" = "$want" ] || why="expected $want, got $got"
  if [ -z "$why" ] && [ "$text" != - ] && ! grep -qF -- "$text" <<<"$out"; then why="missing text: $text"; fi
  if [ -z "$why" ] && grep -qF "$FAKE" <<<"$out"; then why="printed a secret value"; fi
  if [ -z "$why" ]; then pass=$((pass+1)); echo "ok   $label"
  else failn=$((failn+1)); echo "FAIL $label — $why"; echo "$out" | sed 's/^/     | /'; fi
}
CLEAN=(REPO_EXPO_TOKEN=false REPO_SENTRY_AUTH_TOKEN=false)
DBCLEAN=(REPO_STAGING_DB_URL=false REPO_STAGING_SERVICE_ROLE_KEY=false REPO_STAGING_TESTER_PASSWORD=false)

echo "— eas-target (before approval, no environment)"
case_ T1 "staging app from the release branch"      ok      "environment eas."      eas-target APP=staging REF=refs/heads/int/pilot-26nov-staging "${CLEAN[@]}"
case_ T2 "live app from main"                         ok      "environment eas-live." eas-target APP=live REF=refs/heads/main "${CLEAN[@]}"
case_ T3 "live app from a candidate branch"           refused "only from main"        eas-target APP=live REF=refs/heads/cand/050-full "${CLEAN[@]}"
case_ T4 "live app from the release branch"           refused "only from main"        eas-target APP=live REF=refs/heads/int/pilot-26nov-staging "${CLEAN[@]}"
case_ T5 "live app from a tag named main"             refused "only from main"        eas-target APP=live REF=refs/tags/main "${CLEAN[@]}"
case_ T6 "unknown app"                                refused "live, pilot, staging or closedtest" eas-target APP=prod REF=refs/heads/main "${CLEAN[@]}"
case_ T6a "closedtest from main"                       ok      "environment eas."      eas-target APP=closedtest REF=refs/heads/main "${CLEAN[@]}"
case_ T6b "closedtest from the closed-test branch"     refused "only from main"        eas-target APP=closedtest REF=refs/heads/aux/090-closedtest "${CLEAN[@]}"
case_ T6c "closedtest from the release branch"         refused "only from main"        eas-target APP=closedtest REF=refs/heads/int/pilot-26nov-staging "${CLEAN[@]}"
case_ T6d "closedtest from release/closedtest"         ok      "environment eas."      eas-target APP=closedtest REF=refs/heads/release/closedtest "${CLEAN[@]}"
case_ T6e "pilot from release/closedtest"              refused "only from main"        eas-target APP=pilot REF=refs/heads/release/closedtest "${CLEAN[@]}"
case_ T6f "live from release/closedtest"               refused "only from main"        eas-target APP=live REF=refs/heads/release/closedtest "${CLEAN[@]}"
case_ T6g "closedtest from a look-alike branch"        refused "only from main"        eas-target APP=closedtest REF=refs/heads/release/closedtest-x "${CLEAN[@]}"
case_ T7 "Expo token still a repository secret"       refused "EXPO_TOKEN"            eas-target APP=staging REF=refs/heads/main REPO_EXPO_TOKEN=true REPO_SENTRY_AUTH_TOKEN=false
case_ T8 "Sentry token still a repository secret"     refused "SENTRY_AUTH_TOKEN"     eas-target APP=staging REF=refs/heads/main REPO_EXPO_TOKEN=false REPO_SENTRY_AUTH_TOKEN=true
case_ T9 "no placement inputs at all"                 refused "no REPO_ checks"       eas-target APP=staging REF=refs/heads/main
case_ T10 "summary for the approver"                  ok      "-"                     eas-target APP=live REF=refs/heads/main "${CLEAN[@]}" GITHUB_STEP_SUMMARY=/tmp/g1g2-summary.$$
grep -qF 'Waiting for approval: environment `eas-live`' /tmp/g1g2-summary.$$ && grep -qF 'live database' /tmp/g1g2-summary.$$ \
  && { pass=$((pass+1)); echo "ok   T10b summary names eas-live and the live database"; } \
  || { failn=$((failn+1)); echo "FAIL T10b summary"; }
rm -f /tmp/g1g2-summary.$$

echo "— eas-in-job (after eas-app-env.sh, inside the approved job)"
case_ J1 "staging: eas / staging / development"       ok      "Target confirmed"      eas-in-job APP=staging REF=refs/heads/int/pilot-26nov-staging TARGET_ENV=eas CHANNEL=staging EAS_ENV=development
case_ J1a "closedtest: eas / closedtest / development on main" ok "Target confirmed"     eas-in-job APP=closedtest REF=refs/heads/main TARGET_ENV=eas CHANNEL=closedtest EAS_ENV=development
case_ J1b "closedtest on the staging channel"         refused "channel must be closedtest" eas-in-job APP=closedtest REF=refs/heads/main TARGET_ENV=eas CHANNEL=staging EAS_ENV=development
case_ J1c "closedtest on the pilot channel"           refused "channel must be closedtest" eas-in-job APP=closedtest REF=refs/heads/main TARGET_ENV=eas CHANNEL=pilot EAS_ENV=development
case_ J1d "closedtest in the live environment"        refused "must run in environment eas" eas-in-job APP=closedtest REF=refs/heads/main TARGET_ENV=eas-live CHANNEL=closedtest EAS_ENV=development
case_ J1e "closedtest with the production EAS env"    refused "EAS environment must be development" eas-in-job APP=closedtest REF=refs/heads/main TARGET_ENV=eas CHANNEL=closedtest EAS_ENV=production
case_ J1f "closedtest not from main"                  refused "only from main"        eas-in-job APP=closedtest REF=refs/heads/aux/090-closedtest TARGET_ENV=eas CHANNEL=closedtest EAS_ENV=development
case_ J1h "closedtest on release/closedtest"          ok      "Target confirmed"      eas-in-job APP=closedtest REF=refs/heads/release/closedtest TARGET_ENV=eas CHANNEL=closedtest EAS_ENV=development
case_ J1i "pilot channel on release/closedtest"        refused "only from main"        eas-in-job APP=pilot REF=refs/heads/release/closedtest TARGET_ENV=eas-live CHANNEL=pilot EAS_ENV=production
case_ J1g "pilot posing as closedtest's channel"      refused "channel must be pilot" eas-in-job APP=pilot REF=refs/heads/main TARGET_ENV=eas-live CHANNEL=closedtest EAS_ENV=production
case_ J2 "live: eas-live / preview / preview on main" ok      "Target confirmed"      eas-in-job APP=live REF=refs/heads/main TARGET_ENV=eas-live CHANNEL=preview EAS_ENV=preview
case_ J3 "staging app pointed at the live channel"    refused "channel must be staging" eas-in-job APP=staging REF=refs/heads/main TARGET_ENV=eas CHANNEL=preview EAS_ENV=development
case_ J4 "staging app with the live EAS environment"  refused "EAS environment must be development" eas-in-job APP=staging REF=refs/heads/main TARGET_ENV=eas CHANNEL=staging EAS_ENV=preview
case_ J5 "staging app in environment eas-live"        refused "must run in environment eas" eas-in-job APP=staging REF=refs/heads/main TARGET_ENV=eas-live CHANNEL=staging EAS_ENV=development
case_ J6 "live app in environment eas"                refused "must run in environment eas-live" eas-in-job APP=live REF=refs/heads/main TARGET_ENV=eas CHANNEL=preview EAS_ENV=preview
case_ J7 "live channel from another branch"           refused "only from main"        eas-in-job APP=live REF=refs/heads/int/pilot-26nov-staging TARGET_ENV=eas-live CHANNEL=preview EAS_ENV=preview
case_ J8 "channel not set"                            refused "channel must be"       eas-in-job APP=staging REF=refs/heads/main TARGET_ENV=eas EAS_ENV=development
# pilot (#85): the live app's Play build (live database, channel pilot) is held to the live app's rules
case_ L1 "pilot app from main"                         ok      "environment eas-live." eas-target APP=pilot REF=refs/heads/main "${CLEAN[@]}"
case_ L2 "pilot app from the release branch"           refused "only from main"        eas-target APP=pilot REF=refs/heads/int/pilot-26nov-staging "${CLEAN[@]}"
case_ L3 "pilot while the Expo token is a repository secret" refused "EXPO_TOKEN"     eas-target APP=pilot REF=refs/heads/main REPO_EXPO_TOKEN=true REPO_SENTRY_AUTH_TOKEN=false
case_ L4 "pilot: eas-live / pilot / production on main" ok     "Target confirmed"      eas-in-job APP=pilot REF=refs/heads/main TARGET_ENV=eas-live CHANNEL=pilot EAS_ENV=production
case_ L5 "pilot in environment eas"                    refused "must run in environment eas-live" eas-in-job APP=pilot REF=refs/heads/main TARGET_ENV=eas CHANNEL=pilot EAS_ENV=production
case_ L6 "pilot pointed at the test phones' channel"   refused "channel must be pilot" eas-in-job APP=pilot REF=refs/heads/main TARGET_ENV=eas-live CHANNEL=preview EAS_ENV=production
case_ L7 "pilot with the test phones' EAS environment" refused "EAS environment must be production" eas-in-job APP=pilot REF=refs/heads/main TARGET_ENV=eas-live CHANNEL=pilot EAS_ENV=preview
case_ L8 "pilot channel from another branch"           refused "only from main"        eas-in-job APP=pilot REF=refs/heads/int/pilot-26nov-staging TARGET_ENV=eas-live CHANNEL=pilot EAS_ENV=production
case_ L9 "live app pointed at the pilot channel"       refused "channel must be preview" eas-in-job APP=live REF=refs/heads/main TARGET_ENV=eas-live CHANNEL=pilot EAS_ENV=preview
case_ L10 "staging app pointed at the pilot channel"   refused "channel must be staging" eas-in-job APP=staging REF=refs/heads/main TARGET_ENV=eas CHANNEL=pilot EAS_ENV=development

echo "— placement (before a staging-db job, no environment)"
case_ P1 "all staging credentials in the environment" ok      "No staging database credential" placement "${DBCLEAN[@]}"
case_ P2 "database URL still a repository secret"     refused "STAGING_DB_URL"        placement REPO_STAGING_DB_URL=true REPO_STAGING_SERVICE_ROLE_KEY=false REPO_STAGING_TESTER_PASSWORD=false
case_ P3 "two still repository secrets, both named"   refused "STAGING_SERVICE_ROLE_KEY STAGING_TESTER_PASSWORD" placement REPO_STAGING_DB_URL=false REPO_STAGING_SERVICE_ROLE_KEY=true REPO_STAGING_TESTER_PASSWORD=true
case_ P4 "unknown mode"                               refused "unknown mode"          bogus

echo "— live-placement (before the live-db job, no environment)"
case_ L1 "from main, LIVE_DB_URL only in the environment" ok   "LIVE_DB_URL is not a repository secret" live-placement REF=refs/heads/main REPO_LIVE_DB_URL=false
case_ L2 "LIVE_DB_URL a repository secret"            refused "Still a repository secret: LIVE_DB_URL" live-placement REF=refs/heads/main REPO_LIVE_DB_URL=true
case_ L3 "from the release branch"                    refused "only from main"        live-placement REF=refs/heads/int/pilot-26nov-staging REPO_LIVE_DB_URL=false
case_ L4 "from a tag named main"                      refused "only from main"        live-placement REF=refs/tags/main REPO_LIVE_DB_URL=false
case_ L5 "no REPO_ check passed in"                   refused "no REPO_ checks"       live-placement REF=refs/heads/main

echo "$pass passed, $failn failed"
[ "$failn" -eq 0 ]
