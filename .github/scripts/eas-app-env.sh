#!/usr/bin/env bash
# Which app a build or update is for, and proof that it is wired to the right database.
#   live    → CourtBook          channel preview, EAS environment "preview",      live database  (APK, test phones)
#   pilot   → CourtBook          channel pilot,   EAS environment "production",   live database  (app bundle for
#             Google Play closed testing; its own update channel, so updates for test phones never reach pilot players)
#   staging → CourtBook Staging  channel staging, EAS environment "development",  staging database
# (EAS's free plan has only the three standard environments, so "development" holds the staging
# app's settings; the development build profile is not used.)
# Order (review 30 Nov): (1) every check, before EAS is changed: this run's own switches, forbidden variable names in
# EAS (any visibility, project or account scope), and the database the app will use; (2) only then the EAS settings:
# for staging, the database settings are copied from the GitHub secrets every time, so GitHub is the single place they
# are kept; (3) what EAS will actually use is read back and checked again. Any refusal stops the run before anything is
# built or published. Run from mobile/.
set -euo pipefail
APP="${1:?live, pilot or staging}"
# CHECKS_ONLY=true (mobile-build's checks_only input, #407 WS2 review 10 Dec): every check of (1) and (3) runs, but
# nothing in EAS is written or deleted: section (2) and the crash-reporting and source-map settings are skipped; it only
# confirms EAS already holds the names a build would need. Independent of EAS_APP_ENV_MODE (the update workflow's
# verify), which compares values. Merged 11 Dec (candidate cand/090-app-p1): both modes kept, neither weakened.
# EAS_APP_ENV_MODE=verify (the update workflow's "check", review 5 Dec): every check below runs, but EAS is NOT
# changed: section 2 compares what EAS holds with what it would set and stops on any difference. Default: apply.
MODE="${EAS_APP_ENV_MODE:-apply}"
case "$MODE" in apply|verify) ;; *) echo "::error::EAS_APP_ENV_MODE must be apply or verify"; exit 1 ;; esac
export EAS_APP_ENV_MODE="$MODE"
LIVE_REF=lgujfbwunokobjxlvpuf
STAGING_REF=pwznauyioqykdwodwpvx
case "$APP" in
  live)    EAS_ENV=preview;     CHANNEL=preview; PROFILE=preview; VARIANT="";      WANT=$LIVE_REF ;;
  pilot)   EAS_ENV=production;  CHANNEL=pilot;   PROFILE=pilot;   VARIANT="";      WANT=$LIVE_REF ;;
  staging) EAS_ENV=development; CHANNEL=staging; PROFILE=staging; VARIANT=staging; WANT=$STAGING_REF ;;
  # closed test (Paul 16 Dec): the live package (no APP_VARIANT in this run; app.config.ts ignores the environment's
  # APP_VARIANT for this profile) built with the staging app's EAS environment, on its own channel
  closedtest) EAS_ENV=development; CHANNEL=closedtest; PROFILE=closedtest; VARIANT=""; WANT=$STAGING_REF ;;
  *) echo "::error::app must be live, pilot, staging or closedtest"; exit 1 ;;
esac
# the staging database's settings (GitHub secrets copied into EAS, as for the staging app)
case "$APP" in staging|closedtest) STAGING_DB=true ;; *) STAGING_DB=false ;; esac


refuse() {
  echo "::error::$1 Nothing was built or published, and the EAS environment was not changed."
  exit 1
}

# ── 1. Every check first, before anything in EAS is changed (review 30 Nov): a refused run leaves EAS as it was. ──

# This run's own settings: the live and pilot apps are never built or published as the Staging app or a test build.
if [ "$APP" != staging ]; then
  for v in APP_VARIANT EXPO_PUBLIC_APPLE_DELETION; do
    if [ -n "${!v:-}" ]; then refuse "$v is set in this run; the $APP app must not have it."; fi
  done
fi
for v in E2E_BUILD EXPO_PUBLIC_E2E; do
  if [ -n "${!v:-}" ]; then refuse "$v is set in this run; no distributed build may have it."; fi
done

# Switches no distributed build of this app may get from EAS: emulator test builds and screens (E2E_BUILD,
# EXPO_PUBLIC_E2E, local emulator workflow only); for live and pilot also the Staging app's identity (APP_VARIANT) and
# Apple account deletion (EXPO_PUBLIC_APPLE_DELETION, off until its activation PR, docs/m5/apple-revocation.md).
forbidden="E2E_BUILD EXPO_PUBLIC_E2E"
if [ "$STAGING_DB" != true ]; then forbidden="$forbidden APP_VARIANT EXPO_PUBLIC_APPLE_DELETION"; fi

# Names of every variable EAS has for this environment, whatever their visibility (plaintext, sensitive or secret)
# and scope (project or account-wide). `eas env:pull` leaves secret ones out of the file, so the names are listed with
# `eas env:list`. Only names are kept: the listing is never printed and values are discarded at once. If a listing
# fails, the run stops (nothing is assumed).
# No --non-interactive here: eas-cli 27.x's env:list has no such flag and refuses the whole command ("Nonexistent
# flag", run 46727102699). It never prompts when the environment is given, as here (it resolves the project with
# nonInteractive forced, and CI is non-interactive by default anyway).
eas_names=""; project_names=""; account_names=""
for scope in project account; do
  listing=$(NO_COLOR=1 FORCE_COLOR=0 eas env:list "$EAS_ENV" --scope "$scope" --format short) \
    || refuse "Could not list the $scope variables of EAS environment '$EAS_ENV'."
  # The CLI's short format (eas-cli env:list): a header "Environment: <name>", then one "NAME=value" line per variable,
  # or "No variables found for this environment.". Anything else (another format, a notice, a value running over
  # several lines) means the listing can't be read reliably, so the run stops rather than guess.
  plain=$(printf '%s\n' "$listing" | sed -E 's/\x1b\[[0-9;]*m//g')
  listing=""
  if ! printf '%s\n' "$plain" | grep -qxF "Environment: $EAS_ENV"; then
    plain=""; refuse "The $scope variables of EAS environment '$EAS_ENV' were not listed in the expected format."
  fi
  if printf '%s\n' "$plain" | grep -vE '^[[:space:]]*$' | grep -vxF "Environment: $EAS_ENV" \
       | grep -vxF "No variables found for this environment." | grep -qvE '^[A-Za-z_][A-Za-z0-9_]*='; then
    plain=""; refuse "The $scope variables of EAS environment '$EAS_ENV' contain a line that is not 'NAME=value'; cannot check them reliably."
  fi
  names=$(printf '%s\n' "$plain" | sed -nE 's/^([A-Za-z_][A-Za-z0-9_]*)=.*/\1/p' | tr '\n' ' ')
  eas_names="$eas_names $names"
  if [ "$scope" = project ]; then project_names=$names; else account_names=$names; fi
  plain=""
done
# WS3 (10 Dec): a name set both for this project and account-wide is ambiguous (the project's value wins in this build,
# while the account-wide one also reaches every other project): refused, naming only the variable.
for v in $account_names; do
  case " $project_names " in *" $v "*) refuse "$v is set both in the project and account-wide for EAS environment '$EAS_ENV'; keep one (names only shown)." ;; esac
done
for v in $forbidden; do
  case " $eas_names " in *" $v "*) refuse "The $APP app's EAS environment '$EAS_ENV' has $v, which no distributed $APP build may have. Remove it in EAS." ;; esac
done

# The database each app will use. Staging: the GitHub secret about to be copied into EAS. Live and pilot: what EAS has.
db_ref() { printf '%s' "$1" | sed -nE 's#^https://([a-z0-9]{20})\.supabase\.co/?$#\1#p'; }
# Review 30 Nov: fails (non-zero) unless `eas env:pull` succeeded AND wrote the URL. It pulls into a new, empty folder,
# so no earlier file can be read in its place (env:pull also reuses values from a file already at its path).
pulled_url() {
  local dir rc=0 line=""
  dir=$(mktemp -d) || return 1
  eas env:pull "$EAS_ENV" --path "$dir/app.env" --non-interactive >/dev/null || rc=$?
  if [ "$rc" -eq 0 ] && [ -f "$dir/app.env" ]; then line=$(grep -E '^EXPO_PUBLIC_SUPABASE_URL=' "$dir/app.env" | head -1) || true; fi
  rm -rf "$dir"
  [ "$rc" -eq 0 ] && [ -n "$line" ] || return 1
  printf '%s' "${line#*=}" | tr -d '"'"'"' '
}
if [ "$STAGING_DB" = true ]; then
  : "${STAGING_SUPABASE_URL:?STAGING_SUPABASE_URL secret missing}" "${STAGING_ANON_KEY:?STAGING_ANON_KEY secret missing}"
  url=$STAGING_SUPABASE_URL
else
  url=$(pulled_url) || refuse "Could not read the database setting of EAS environment '$EAS_ENV' (eas env:pull failed or wrote none)."
fi
ref=$(db_ref "$url")
if [ "$ref" != "$WANT" ]; then refuse "The $APP app would use database '${ref:-invalid URL}', not $WANT."; fi

# One variable's value from a fresh `eas env:pull` (plaintext and sensitive values are written; secret ones are not).
# Fails if the pull fails or the name is absent. The value is only compared, never printed.
pulled_value() {
  local dir rc=0 line=""
  dir=$(mktemp -d) || return 1
  eas env:pull "$EAS_ENV" --path "$dir/app.env" --non-interactive >/dev/null || rc=$?
  if [ "$rc" -eq 0 ] && [ -f "$dir/app.env" ]; then line=$(grep -E "^$1=" "$dir/app.env" | head -1) || true; fi
  rm -rf "$dir"
  [ "$rc" -eq 0 ] && [ -n "$line" ] || return 1
  printf '%s' "${line#*=}" | tr -d '"'"'"''
}

CHECKS_ONLY=${CHECKS_ONLY:-false}
case "$CHECKS_ONLY" in true|false) ;; *) refuse "CHECKS_ONLY must be true or false." ;; esac
if [ "$CHECKS_ONLY" = true ]; then
  # names EAS must already hold for this app (values are never read except the plaintext database URL, above)
  need="EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_ANON_KEY"
  if [ "$STAGING_DB" = true ]; then need="$need APP_VARIANT"; fi
  for v in $need; do
    case " $eas_names " in *" $v "*) ;; *) refuse "Checks only: EAS environment '$EAS_ENV' has no $v (a build would write it; nothing was written now)." ;; esac
  done
  echo "Checks only: EAS settings were NOT written or deleted (a build would copy the database settings and crash-report settings first)."
fi

# ── 2. Only now are EAS settings changed (apply), or compared with what would be set (verify); never in checks-only. ──
if [ "$CHECKS_ONLY" = true ]; then :
elif [ "$MODE" = verify ]; then
  if [ "$STAGING_DB" = true ]; then
    for pair in "EXPO_PUBLIC_SUPABASE_URL:STAGING_SUPABASE_URL" "EXPO_PUBLIC_SUPABASE_ANON_KEY:STAGING_ANON_KEY"; do
      name=${pair%%:*}; secret=${pair#*:}
      have=$(pulled_value "$name") || refuse "verify: EAS environment '$EAS_ENV' has no readable $name."
      [ "$have" = "${!secret}" ] || { have=""; refuse "verify: $name in EAS environment '$EAS_ENV' differs from the $secret secret (run a build or a publish to set it)."; }
      have=""
    done
    have=$(pulled_value APP_VARIANT) || refuse "verify: EAS environment '$EAS_ENV' has no APP_VARIANT."
    [ "$have" = staging ] || refuse "verify: APP_VARIANT in EAS environment '$EAS_ENV' is '$have', not staging."
  fi
  bash "$(dirname "$0")/crash-reporting-env.sh" "$APP" "$EAS_ENV" || exit 1
  echo "Verify only: EAS environment '$EAS_ENV' already holds the expected settings; nothing was changed."
elif [ "$STAGING_DB" = true ]; then
  eas env:set "$EAS_ENV" --name EXPO_PUBLIC_SUPABASE_URL --value "$STAGING_SUPABASE_URL" --visibility plaintext --non-interactive >/dev/null
  eas env:set "$EAS_ENV" --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "$STAGING_ANON_KEY" --visibility sensitive --non-interactive >/dev/null
  eas env:set "$EAS_ENV" --name APP_VARIANT --value staging --visibility plaintext --non-interactive >/dev/null
fi

if [ "$MODE" = apply ] && [ "$CHECKS_ONLY" != true ]; then
# Crash reporting (live and pilot off unless LIVE_CRASH_REPORTING=on): see crash-reporting-env.sh.
bash "$(dirname "$0")/crash-reporting-env.sh" "$APP" "$EAS_ENV" || exit 1

# Readable crash locations (source maps): uploaded by the build with SENTRY_AUTH_TOKEN (a secret
# EAS keeps hidden). Staging only for now, like crash reporting itself. Without the token, upload is
# switched off so a build never fails for want of it.
if [ "$APP" = staging ] && [ -n "${SENTRY_AUTH_TOKEN:-}" ]; then
  eas env:set "$EAS_ENV" --name SENTRY_AUTH_TOKEN --value "$SENTRY_AUTH_TOKEN" --visibility secret --non-interactive >/dev/null
  eas env:set "$EAS_ENV" --name SENTRY_DISABLE_AUTO_UPLOAD --value false --visibility plaintext --non-interactive >/dev/null
  echo "Source maps: uploaded to Sentry by builds"
else
  eas env:delete "$EAS_ENV" --variable-name SENTRY_AUTH_TOKEN --non-interactive >/dev/null 2>&1 || true
  eas env:set "$EAS_ENV" --name SENTRY_DISABLE_AUTO_UPLOAD --value true --visibility plaintext --non-interactive >/dev/null
  echo "Source maps: not uploaded"
fi
fi

# ── 3. Read back what EAS will actually use (a change made by another run meanwhile would show here). ──
if ! after=$(pulled_url); then
  echo "::error::Could not read back the database setting of EAS environment '$EAS_ENV' after its settings were written. Nothing was built or published."
  exit 1
fi
ref=$(db_ref "$after")
if [ "$ref" != "$WANT" ]; then
  echo "::error::The $APP app's EAS environment '$EAS_ENV' points at '${ref:-invalid URL}', not $WANT, after its settings were written. Nothing was built or published."
  exit 1
fi
echo "App: $APP · EAS environment: $EAS_ENV · channel: $CHANNEL · database project: $ref (correct for this app)"
{
  echo "EAS_ENV=$EAS_ENV"; echo "CHANNEL=$CHANNEL"; echo "PROFILE=$PROFILE"
  if [ -n "$VARIANT" ]; then echo "APP_VARIANT=$VARIANT"; fi
} >> "${GITHUB_ENV:-/dev/null}"
