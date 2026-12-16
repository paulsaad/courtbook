#!/usr/bin/env bash
# Local test of eas-app-env.sh with a stand-in `eas` (no network, no Expo account): which EAS environment, channel and
# build profile each app gets, that the live and pilot apps never get crash reporting, and that a build is refused when
# the environment points at the wrong database.   bash .github/scripts/eas-app-env.test.sh
set -u
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin"
cat > "$work/bin/eas" <<'STUB'
#!/usr/bin/env bash
# Stand-in EAS. Variables per environment: URL_<env> (plaintext EXPO_PUBLIC_SUPABASE_URL), and EXTRA_VARS, lines of
# "scope visibility NAME=value" applying to every environment. Like the real CLI, `env:pull` writes secret variables
# only as a commented line and leaves account-scope ones in; `env:list --scope S` lists that scope, values masked
# unless plaintext. LIST_FAILS makes a listing fail.
echo "eas $*" >> "$EAS_LOG"
# Like the real CLI (eas-cli 27.11.0, `eas <command> --help`), a flag the command does not have fails the whole command
# before anything happens. run 46727102699: `env:list --non-interactive` was refused this way.
case "$1" in
  env:list)   known="--scope --format --environment --include-sensitive --include-file-content" ;;
  env:pull)   known="--path --environment --non-interactive" ;;
  env:set)    known="--name --value --visibility --environment --scope --type --json --non-interactive" ;;
  env:delete) known="--variable-name --variable-environment --scope --non-interactive" ;;
  *)          known="" ;;
esac
if [ -n "$known" ]; then
  for a in "$@"; do
    case "$a" in --*) case " $known " in *" ${a%%=*} "*) ;; *) echo "Nonexistent flag: $a" >&2; exit 2 ;; esac ;; esac
  done
fi
# Like the real service, what a run sets is there afterwards and what it deletes is gone ($EAS_SET: "env NAME=value"
# lines; review 5 Dec: crash-reporting-env.sh confirms its result by listing again).
SETF="${EAS_SET:-/dev/null}"
case "$1" in
  env:set)
    n=$(echo "$@" | sed -nE 's/.*--name ([^ ]+).*/\1/p'); v=$(echo "$@" | sed -nE 's/.*--value ([^ ]+).*/\1/p')
    grep -v "^$2 $n=" "$SETF" > "$SETF.t" 2>/dev/null; echo "$2 $n=$v" >> "$SETF.t"; mv "$SETF.t" "$SETF" ;;
  env:delete)
    n=$(echo "$@" | sed -nE 's/.*--variable-name ([^ ]+).*/\1/p')
    grep -q "^$2 $n=" "$SETF" 2>/dev/null || exit 1
    grep -v "^$2 $n=" "$SETF" > "$SETF.t"; mv "$SETF.t" "$SETF" ;;
  env:pull)
    [ -n "${PULL_FAILS:-}" ] && { echo "network error" >&2; exit 1; }
    [ -n "${PULL_NOWRITE:-}" ] && exit 0
    envname=$2; out=$(echo "$@" | sed -nE 's/.*--path ([^ ]+).*/\1/p')
    var="URL_$envname"; { echo "# Environment: $envname"; echo "EXPO_PUBLIC_SUPABASE_URL=${!var:-}"; } > "$out"
    sed -nE "s/^$envname (.*)/\1/p" "$SETF" 2>/dev/null | grep -v '^EXPO_PUBLIC_SUPABASE_URL=' >> "$out" || true
    printf '%s\n' "${EXTRA_VARS:-}" | while read -r scope vis kv; do
      [ -n "${kv:-}" ] || continue
      if [ "$vis" = secret ]; then echo "# ${kv%%=*}=***** (secret)" >> "$out"; else echo "$kv" >> "$out"; fi
    done ;;
  env:list)
    [ -n "${LIST_FAILS:-}" ] && { echo "network error" >&2; exit 1; }
    envname=$2; want=$(echo "$@" | sed -nE 's/.*--scope ([a-z]+).*/\1/p')
    [ -n "${LIST_NOHEADER:-}" ] || printf '\033[1mEnvironment: %s\033[0m\n' "$envname"
    [ -n "${LIST_EXTRA_LINE:-}" ] && printf '%s\n' "$LIST_EXTRA_LINE"
    var="URL_$envname"; [ "$want" = project ] && [ -n "${!var:-}" ] && printf '\033[1mEXPO_PUBLIC_SUPABASE_URL\033[22m=%s\n' "${!var}"
    [ "$want" = project ] && sed -nE "s/^$envname (.*)/\1/p" "$SETF" 2>/dev/null | grep -v '^EXPO_PUBLIC_SUPABASE_URL=' | sed -E 's/^([^=]+)=.*/\x1b[1m\1\x1b[22m=*****/' || true
    printf '%s\n' "${EXTRA_VARS:-}" | while read -r scope vis kv; do
      [ -n "${kv:-}" ] && [ "$scope" = "$want" ] || continue
      if [ "$vis" = plaintext ]; then printf '\033[1m%s\033[22m=%s\n' "${kv%%=*}" "${kv#*=}"; else printf '\033[1m%s\033[22m=***** (%s)\n' "${kv%%=*}" "$vis"; fi
    done ;;
esac
exit 0
STUB
chmod +x "$work/bin/eas"
LIVE=https://lgujfbwunokobjxlvpuf.supabase.co; STG=https://pwznauyioqykdwodwpvx.supabase.co
pass=0; fail=0
check() { if [ "$2" = "$3" ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1  [got: $2 | want: $3]"; fi; }
run() {   # app, URL for production/preview/development → exit code; GITHUB_ENV, log and pull file kept
  : > "$work/ghenv"; : > "$work/log"; cp "$work/preset" "$work/set" 2>/dev/null || : > "$work/set"
  ( cd "$work" && PATH="$work/bin:$PATH" EAS_LOG="$work/log" EAS_SET="$work/set" GITHUB_ENV="$work/ghenv" URL_production="$2" URL_preview="$3" URL_development="$4" \
    STAGING_SUPABASE_URL="${STAGING_URL_OVERRIDE:-$STG}" STAGING_ANON_KEY=k SENTRY_DSN=https://dsn.example/1 \
    env ${RUN_CHECKS_ONLY:+CHECKS_ONLY=$RUN_CHECKS_ONLY} ${RUN_MODE:+EAS_APP_ENV_MODE=$RUN_MODE} ${RUN_APP_VARIANT:+APP_VARIANT=$RUN_APP_VARIANT} ${RUN_E2E_BUILD:+E2E_BUILD=$RUN_E2E_BUILD} ${RUN_APPLE:+EXPO_PUBLIC_APPLE_DELETION=$RUN_APPLE} bash "$here/eas-app-env.sh" "$1" >/dev/null 2>&1 ); echo $?
}
rc=$(run pilot "$LIVE" "" ""); check "pilot: accepted with the live database" "$rc" 0
check "pilot: EAS environment production, channel pilot, profile pilot" "$(tr '\n' ' ' < "$work/ghenv")" "EAS_ENV=production CHANNEL=pilot PROFILE=pilot "
check "pilot: crash reporting removed, never set" "$(grep -c 'env:delete production --variable-name EXPO_PUBLIC_SENTRY_DSN' "$work/log")/$(grep -c 'EXPO_PUBLIC_SENTRY_DSN --value' "$work/log")" "1/0"
check "pilot: no staging settings written" "$(grep -c 'APP_VARIANT --value staging' "$work/log")" "0"
rc=$(run pilot "$STG" "" ""); check "pilot: refused when production points at the staging database" "$rc" 1
rc=$(run pilot "" "$LIVE" ""); check "pilot: refused when only the test-phone environment (preview) is set" "$rc" 1
rc=$(run live "" "$LIVE" ""); check "live: unchanged (preview environment, live database)" "$rc/$(tr '\n' ' ' < "$work/ghenv")" "0/EAS_ENV=preview CHANNEL=preview PROFILE=preview "
check "live: crash reporting removed" "$(grep -c 'env:delete preview --variable-name EXPO_PUBLIC_SENTRY_DSN' "$work/log")" "1"
rc=$(run staging "" "" "$STG"); check "staging: unchanged (development environment, staging database, crash reporting on)" "$rc/$(tr '\n' ' ' < "$work/ghenv")/$(grep -c 'EXPO_PUBLIC_SENTRY_DSN --value' "$work/log")" "0/EAS_ENV=development CHANNEL=staging PROFILE=staging APP_VARIANT=staging /1"
rc=$(run store "$LIVE" "$LIVE" ""); check "an unknown app is refused" "$rc" 1
# review 5 Dec: the update workflow's "check" runs in verify mode: it compares, it never writes to EAS
mutations_v() { grep -cE '^eas env:(set|delete|create|update|push)' "$work/log"; }
printf 'development EXPO_PUBLIC_SUPABASE_ANON_KEY=k\ndevelopment APP_VARIANT=staging\ndevelopment EXPO_PUBLIC_SENTRY_DSN=https://dsn.example/1\n' > "$work/preset"
rc=$(RUN_MODE=verify run staging "" "" "$STG"); check "verify, staging already right: accepted, EAS not changed" "$rc/$(mutations_v)/$(tr '\n' ' ' < "$work/ghenv")" "0/0/EAS_ENV=development CHANNEL=staging PROFILE=staging APP_VARIANT=staging "
printf 'development EXPO_PUBLIC_SUPABASE_ANON_KEY=old\ndevelopment APP_VARIANT=staging\ndevelopment EXPO_PUBLIC_SENTRY_DSN=https://dsn.example/1\n' > "$work/preset"
rc=$(RUN_MODE=verify run staging "" "" "$STG"); check "verify, staging anon key differs from the secret: refused, EAS not changed" "$rc/$(mutations_v)" "1/0"
printf 'development EXPO_PUBLIC_SUPABASE_ANON_KEY=k\ndevelopment EXPO_PUBLIC_SENTRY_DSN=https://dsn.example/1\n' > "$work/preset"
rc=$(RUN_MODE=verify run staging "" "" "$STG"); check "verify, staging without APP_VARIANT: refused, EAS not changed" "$rc/$(mutations_v)" "1/0"
printf 'development EXPO_PUBLIC_SUPABASE_ANON_KEY=k\ndevelopment APP_VARIANT=staging\n' > "$work/preset"
rc=$(RUN_MODE=verify run staging "" "" "$STG"); check "verify, staging crash reporting missing: refused, EAS not changed" "$rc/$(mutations_v)" "1/0"
: > "$work/preset"
rc=$(RUN_MODE=verify run live "" "$LIVE" ""); check "verify, live (crash reporting off): accepted, EAS not changed" "$rc/$(mutations_v)" "0/0"
printf 'preview EXPO_PUBLIC_SENTRY_DSN=https://dsn.example/1\n' > "$work/preset"
rc=$(RUN_MODE=verify run live "" "$LIVE" ""); check "verify, live with a left-over crash DSN: refused, not removed by a check" "$rc/$(mutations_v)" "1/0"
rm -f "$work/preset"
rc=$(RUN_MODE=apply-ish run live "" "$LIVE" ""); check "an unknown mode is refused before anything" "$rc/$(mutations_v)" "1/0"

# review 30 Nov: every check happens before EAS is changed; names are found whatever their visibility or scope
mutations() { grep -cE '^eas env:(set|delete|create|update|push)' "$work/log"; }
rc=$(EXTRA_VARS="project secret EXPO_PUBLIC_APPLE_DELETION=1" run pilot "$LIVE" "" ""); check "pilot: Apple switch as a SECRET (absent from env:pull) is still refused, EAS unchanged" "$rc/$(mutations)" "1/0"
EXTRA_VARS="project secret EXPO_PUBLIC_APPLE_DELETION=1" EAS_LOG=/dev/null URL_production="$LIVE" "$work/bin/eas" env:pull production --path "$work/pull.env" --non-interactive
check "  ...which env:pull's file alone would have missed (only a commented line)" "$(grep -c '^EXPO_PUBLIC_APPLE_DELETION=' "$work/pull.env")/$(grep -c '^# EXPO_PUBLIC_APPLE_DELETION=' "$work/pull.env")" "0/1"
rc=$(EXTRA_VARS="project sensitive EXPO_PUBLIC_APPLE_DELETION=1" run live "" "$LIVE" ""); check "live: Apple switch as a sensitive variable refused, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(EXTRA_VARS="account plaintext EXPO_PUBLIC_E2E=1" run pilot "$LIVE" "" ""); check "pilot: test screens set account-wide refused, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(EXTRA_VARS="project plaintext APP_VARIANT=staging" run pilot "$LIVE" "" ""); check "pilot: APP_VARIANT in EAS refused, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(EXTRA_VARS="project plaintext E2E_BUILD=1" run live "" "$LIVE" ""); check "live: E2E_BUILD in EAS refused, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(EXTRA_VARS="project secret E2E_BUILD=1" run staging "" "" "$STG"); check "staging: E2E_BUILD in EAS refused too, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(EXTRA_VARS="project plaintext APP_VARIANT=staging" run staging "" "" "$STG"); check "staging: its own APP_VARIANT accepted" "$rc" 0
rc=$(EXTRA_VARS="project sensitive EXPO_PUBLIC_APPLE_DELETION=1" run staging "" "" "$STG"); check "staging: Apple switch allowed (for the approved RV-E1 test only)" "$rc" 0
rc=$(EXTRA_VARS="project plaintext EXPO_PUBLIC_E2E_NOTE=x" run pilot "$LIVE" "" ""); check "pilot: another name with the same prefix is not refused" "$rc" 0
# WS3 (10 Dec): one name both in the project and account-wide is ambiguous: refused, EAS unchanged; names only
TWO=$'project plaintext EXPO_PUBLIC_SENTRY_DSN=https://a\naccount plaintext EXPO_PUBLIC_SENTRY_DSN=https://b'
rc=$(EXTRA_VARS="$TWO" run staging "" "" "$STG"); check "staging: a variable set in the project AND account-wide is refused, EAS unchanged" "$rc/$(mutations)" "1/0"
out=$( cd "$work" && PATH="$work/bin:$PATH" EAS_LOG=/dev/null GITHUB_ENV=/dev/null URL_development="$STG" STAGING_SUPABASE_URL="$STG" STAGING_ANON_KEY=k \
  SENTRY_DSN=https://dsn.example/1 EXTRA_VARS="$TWO" bash "$here/eas-app-env.sh" staging 2>&1 )
check "  ...naming it, never its values" "$(printf '%s' "$out" | grep -c 'EXPO_PUBLIC_SENTRY_DSN is set both in the project and account-wide')/$(printf '%s' "$out" | grep -c 'https://[ab]')" "1/0"
rc=$(EXTRA_VARS="account plaintext SOME_ACCOUNT_ONLY=1" run staging "" "" "$STG"); check "staging: an account-only variable alone is not a conflict" "$rc" 0
rc=$(RUN_APP_VARIANT=staging run pilot "$LIVE" "" ""); check "pilot: APP_VARIANT=staging in the run itself refused, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(RUN_E2E_BUILD=1 run live "" "$LIVE" ""); check "live: E2E_BUILD=1 in the run itself refused, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(LIST_FAILS=1 run pilot "$LIVE" "" ""); check "pilot: a listing that fails stops the run (fail closed), EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(run pilot "$STG" "" ""); check "pilot: wrong database refused BEFORE any change (crash-reporting delete not run)" "$rc/$(mutations)" "1/0"
# closed test (Paul 16 Dec): the staging app's EAS environment and database, its own channel and profile, NO APP_VARIANT handed to the build
rc=$(run closedtest "" "" "$STG"); check "closedtest: development environment, staging database, channel and profile closedtest, no APP_VARIANT" "$rc/$(tr '\n' ' ' < "$work/ghenv")" "0/EAS_ENV=development CHANNEL=closedtest PROFILE=closedtest "
rc=$(EXTRA_VARS="project plaintext APP_VARIANT=staging" run closedtest "" "" "$STG"); check "closedtest: the shared environment's APP_VARIANT accepted (the profile ignores it)" "$rc" 0
rc=$(RUN_APP_VARIANT=staging run closedtest "" "" "$STG"); check "closedtest: APP_VARIANT=staging in the run itself refused, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(STAGING_URL_OVERRIDE="$LIVE" run closedtest "" "" "$STG"); check "closedtest: a staging secret pointing at the live database is refused before it is copied" "$rc/$(mutations)" "1/0"
rc=$(EXTRA_VARS="project secret E2E_BUILD=1" run closedtest "" "" "$STG"); check "closedtest: E2E_BUILD in EAS refused" "$rc/$(mutations)" "1/0"
rc=$(STAGING_URL_OVERRIDE="$LIVE" run staging "" "" "$STG"); check "staging: a staging secret pointing at the live database is refused before it is copied into EAS" "$rc/$(mutations)" "1/0"
# review 30 Nov (2): the database read-back fails closed; a stale file is never read; the run-level Apple switch;
# a listing that can't be read reliably stops the run
rc=$(PULL_FAILS=1 run pilot "$LIVE" "" ""); check "pilot: eas env:pull failing stops the run before any change" "$rc/$(mutations)" "1/0"
echo "EXPO_PUBLIC_SUPABASE_URL=$LIVE" > /tmp/app.env
rc=$(PULL_NOWRITE=1 run pilot "$LIVE" "" ""); check "pilot: pull 'succeeds' but writes nothing, with a stale /tmp/app.env holding the right URL: refused" "$rc/$(mutations)" "1/0"
rm -f /tmp/app.env
rc=$(PULL_FAILS=1 run staging "" "" "$STG"); check "staging: read-back after the changes failing stops the run, nothing handed to the build" "$rc/$(wc -c < "$work/ghenv" | tr -d ' ')" "1/0"
rc=$(RUN_APPLE=1 run pilot "$LIVE" "" ""); check "pilot: EXPO_PUBLIC_APPLE_DELETION in the run itself refused, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(RUN_APPLE=1 run live "" "$LIVE" ""); check "live: EXPO_PUBLIC_APPLE_DELETION in the run itself refused, EAS unchanged" "$rc/$(mutations)" "1/0"
rc=$(RUN_APPLE=1 run staging "" "" "$STG"); check "staging: the run-level Apple switch is allowed (approved RV-E1 test only)" "$rc" 0
rc=$(LIST_NOHEADER=1 run pilot "$LIVE" "" ""); check "pilot: a listing without the expected 'Environment:' header stops the run" "$rc/$(mutations)" "1/0"
rc=$(LIST_EXTRA_LINE="Name                      EXPO_PUBLIC_APPLE_DELETION" run pilot "$LIVE" "" ""); check "pilot: a listing in another format (a long-format line) stops the run" "$rc/$(mutations)" "1/0"
rc=$(LIST_EXTRA_LINE="  continued value line" run pilot "$LIVE" "" ""); check "pilot: a value running over several lines stops the run" "$rc/$(mutations)" "1/0"
rc=$(LIST_EXTRA_LINE="No variables found for this environment." run pilot "$LIVE" "" ""); check "pilot: the CLI's 'No variables found' line is understood" "$rc" 0
out=$(cd "$work" && PATH="$work/bin:$PATH" EAS_LOG=/dev/null GITHUB_ENV=/dev/null URL_production="$LIVE" EXTRA_VARS="project secret EXPO_PUBLIC_APPLE_DELETION=topsecretvalue123
project sensitive SOME_KEY=sensitivevalue456" bash "$here/eas-app-env.sh" pilot 2>&1)
check "no variable value is ever printed (only names)" "$(printf '%s' "$out" | grep -cE 'topsecretvalue123|sensitivevalue456')" "0"
check "  ...while the refusal names the variable" "$(printf '%s' "$out" | grep -c 'has EXPO_PUBLIC_APPLE_DELETION')" "1"
out=$(cd "$work" && PATH="$work/bin:$PATH" EAS_LOG=/dev/null GITHUB_ENV=/dev/null URL_production="https://user:pw@not-a-supabase-url.example/raw?token=abc" bash "$here/eas-app-env.sh" pilot 2>&1 || true)
check "a malformed database URL is never echoed; only 'invalid URL' is shown" "$(printf '%s' "$out" | grep -c 'not-a-supabase-url\|token=abc')/$(printf '%s' "$out" | grep -c "would use database 'invalid URL'")" "0/1"
# the store profiles never carry the Staging identity or the emulator test build
for p in production preview pilot; do
  check "eas.json $p profile: no APP_VARIANT or E2E_BUILD" "$(node -e "const e=(require('$here/../../mobile/eas.json').build['$p']||{}).env||{}; console.log(['APP_VARIANT','E2E_BUILD','EXPO_PUBLIC_E2E','EXPO_PUBLIC_APPLE_DELETION'].filter(k=>k in e).join(',')||'none')")" "none"
done
# the profile the pilot uses exists, builds an app bundle for the store, on channel pilot, never the APK test profiles
prof=$(node -e "const b=require('$here/../../mobile/eas.json').build.pilot; console.log([b.distribution,b.android.buildType,b.channel,b.environment,b.autoIncrement].join(' '))")
check "eas.json pilot profile: store app bundle, channel pilot, environment production, version code auto-increment" "$prof" "store app-bundle pilot production true"
# --- #407 WS2 review (10 Dec), merged 11 Dec: checks_only must be read-only towards EAS: no env:set/delete, ever ---
HAVE=$'project sensitive EXPO_PUBLIC_SUPABASE_ANON_KEY=k\nproject plaintext APP_VARIANT=staging'
rc=$(RUN_CHECKS_ONLY=true EXTRA_VARS="$HAVE" run staging "" "" "$STG"); check "checks only, staging: passes and writes nothing to EAS" "$rc/$(mutations)" "0/0"
check "  ...and the only EAS calls are listings and pulls" "$(grep -cvE '^eas env:(list|pull) ' "$work/log")" 0
rc=$(RUN_CHECKS_ONLY=true EXTRA_VARS="project sensitive EXPO_PUBLIC_SUPABASE_ANON_KEY=k" run staging "" "" "$STG"); check "checks only, staging: EAS without APP_VARIANT is refused (a build would have written it), nothing written" "$rc/$(mutations)" "1/0"
rc=$(RUN_CHECKS_ONLY=true EXTRA_VARS="$HAVE" run staging "" "" "$LIVE"); check "checks only, staging: EAS pointing at the live database is refused at read-back, nothing written" "$rc/$(mutations)" "1/0"
rc=$(RUN_CHECKS_ONLY=true EXTRA_VARS="project sensitive EXPO_PUBLIC_SUPABASE_ANON_KEY=k" run live "" "$LIVE" ""); check "checks only, live: passes, and the crash-report setting is not touched" "$rc/$(mutations)" "0/0"
rc=$(RUN_CHECKS_ONLY=true EXTRA_VARS="project sensitive EXPO_PUBLIC_SUPABASE_ANON_KEY=k" run pilot "$LIVE" "" ""); check "checks only, pilot: passes, crash-reporting-env.sh not run (no listing of SENTRY), nothing written" "$rc/$(mutations)" "0/0"
rc=$(RUN_CHECKS_ONLY=yes EXTRA_VARS="$HAVE" run staging "" "" "$STG"); check "CHECKS_ONLY with any value other than true/false is refused, nothing written" "$rc/$(mutations)" "1/0"
rc=$(RUN_CHECKS_ONLY=false EXTRA_VARS="$HAVE" run staging "" "" "$STG"); check "negative control: a normal (build) run does write EAS" "$rc/$( [ "$(mutations)" -gt 0 ] && echo writes)" "0/writes"
echo "eas-app-env: $pass ok, $fail failed"
[ "$fail" -eq 0 ]
