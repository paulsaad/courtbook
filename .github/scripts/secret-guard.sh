#!/usr/bin/env bash
# G1/G2 credential checks. They never read or print a secret value: the workflow passes only
# "true"/"false" for whether a secret is visible, plus the app, branch and target names.
#
#   eas-target   Runs in a job WITHOUT an environment, before any Expo job. Refuses the live app
#                (CourtBook, live database: "live", channel preview, and "pilot", channel pilot for Google
#                Play closed testing) unless the run is from main, and refuses
#                while an Expo or Sentry token is still a repository secret (readable by any branch's
#                workflow). Nothing is asked of Paul for a run that would be refused.
#   eas-in-job   Runs inside the Expo job after eas-app-env.sh: the channel and EAS environment must
#                be the ones of the approved GitHub environment (eas → staging, eas-live → live or pilot).
#   placement    Runs in a job WITHOUT an environment, before a staging-database job: refuses while
#                a staging database credential is still a repository secret.
#   live-placement  The same before the live-database job (live-db.yml): refuses while LIVE_DB_URL is a
#                repository secret, and unless the run is from main.
#
# These checks catch mistakes early and say why. The protection itself is GitHub's: the secrets
# exist only in the eas / eas-live / staging-db environments, which allow named branches only and
# wait for Paul's approval.
#
# Inputs (environment variables):
#   APP, REF                 eas-target, eas-in-job
#   TARGET_ENV, CHANNEL, EAS_ENV   eas-in-job
#   REPO_<NAME>=true|false   eas-target, placement: whether secret <NAME> is visible to a job
#                            that names no environment (that is, it is a repository secret)
set -euo pipefail
mode="${1:?usage: secret-guard.sh eas-target|eas-in-job|placement|live-placement}"
fail() { echo "::error::$*"; exit 1; }
branch="${REF:-}"; branch="${branch#refs/heads/}"
# Proposal (Aux, 19 Dec; Paul's decision): the closed-test app (live package, STAGING database, channel closedtest) may
# also build from this ONE branch, created by Paul from the qualified closed-test candidate. Live and pilot stay main only.
CLOSEDTEST_REF=refs/heads/release/closedtest
allowed_ref() { [ "${REF:-}" = refs/heads/main ] || { [ "$1" = closedtest ] && [ "${REF:-}" = "$CLOSEDTEST_REF" ]; }; }

repo_level() {
  local found="" name
  while IFS='=' read -r name value; do
    case "$name" in REPO_*) [ "$value" = true ] && found="$found ${name#REPO_}" ;; esac
  done < <(env | LC_ALL=C sort)
  [ -z "$found" ] || fail "Still a repository secret:${found}. Any branch's workflow can read a repository secret. Delete the repository copy (Settings → Secrets and variables → Actions → Repository secrets); the copy in the environment stays. Nothing done."
  [ -n "$(env | grep -E '^REPO_' || true)" ] || fail "secret-guard: no REPO_ checks passed in. Nothing done."
}

case "$mode" in
  eas-target)
    case "${APP:-}" in
      live|pilot) env_name=eas-live ;;
      staging)    env_name=eas ;;
      closedtest) env_name=eas ;;   # the staging database's settings; the live PACKAGE, so main only (below)
      *) fail "app must be live, pilot, staging or closedtest. Nothing done." ;;
    esac
    if [ "$APP" != staging ] && ! allowed_ref "$APP"; then
      fail "The ${APP} app (CourtBook, live database) is built or updated only from main$([ "$APP" = closedtest ] && echo " or release/closedtest"). This run is from '${branch}'. Nothing done."
    fi
    repo_level
    echo "App ${APP} from ${branch} → environment ${env_name}."
    if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
      { echo "### Waiting for approval: environment \`${env_name}\`"
        case "$APP" in
          live)  what='CourtBook, channel preview, live database' ;;
          pilot) what='CourtBook for Google Play closed testing, channel pilot, live database' ;;
          closedtest) what='MatchSlot closed test: live package, channel closedtest, STAGING database (Play closed testing only, never production)' ;;
          *)     what='CourtBook Staging, channel staging, staging database' ;;
        esac
        echo "- App: **${APP}** (${what})"
        echo "- Branch: \`${branch}\` @ \`${GITHUB_SHA:-?}\`"
        echo "- Approve only a run you started yourself."; } >> "$GITHUB_STEP_SUMMARY"
    fi
    ;;
  eas-in-job)
    case "${APP:-}" in
      live)    want_target=eas-live; want_channel=preview; want_eas=preview ;;
      pilot)   want_target=eas-live; want_channel=pilot;   want_eas=production ;;
      staging) want_target=eas;      want_channel=staging; want_eas=development ;;
      closedtest) want_target=eas;   want_channel=closedtest; want_eas=development ;;
      *) fail "app must be live, pilot, staging or closedtest. Nothing done." ;;
    esac
    [ "${TARGET_ENV:-}" = "$want_target" ] || fail "The ${APP} app must run in environment ${want_target}, not '${TARGET_ENV:-}'. Nothing done."
    [ "${CHANNEL:-}" = "$want_channel" ]   || fail "The ${APP} app's channel must be ${want_channel}, not '${CHANNEL:-}'. Nothing done."
    [ "${EAS_ENV:-}" = "$want_eas" ]       || fail "The ${APP} app's EAS environment must be ${want_eas}, not '${EAS_ENV:-}'. Nothing done."
    if [ "$CHANNEL" != staging ] && ! allowed_ref "$CHANNEL"; then
      fail "Channel ${CHANNEL} (the live app, live database) only from main. This run is from '${branch}'. Nothing done."
    fi
    echo "Target confirmed: app ${APP}, environment ${TARGET_ENV}, channel ${CHANNEL}, EAS environment ${EAS_ENV}, branch ${branch}."
    ;;
  placement)
    repo_level
    echo "No staging database credential is a repository secret."
    ;;
  live-placement)
    [ "${REF:-}" = refs/heads/main ] || fail "The live database is changed or checked only from main. This run is from '${branch}'. Nothing done."
    repo_level
    echo "Live database from main; LIVE_DB_URL is not a repository secret."
    ;;
  *) fail "unknown mode '${mode}'" ;;
esac
