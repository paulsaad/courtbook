#!/usr/bin/env bash
# M3 (26 Dec): a paid Android build needs release-lint evidence for the commit it builds.
#
# Staging build 6 (EAS 0515e546, 25 Dec) failed after 16 minutes, and one paid credit, in :app:lintVitalRelease, a
# Gradle task no free check reached. mobile-android-lint.yml now runs that task on a GitHub runner. This script makes a
# green run of it a precondition of a paid Android build instead of a habit.
#
# Evidence = one SUCCESSFUL run of mobile-android-lint.yml (every matrix job green, the job for this app included) on a
# commit L such that
#   L is the build commit, or an ancestor of it, and
#   git diff L..BUILD changes nothing under NATIVE_INPUTS (the files that can change the generated Android project).
# That is the stage gate's shape: a later commit may differ only in files that cannot change what was linted.
#
# Exit 0: evidence found (or iOS: not applicable). Exit 1: no evidence. A checks_only run reports and goes on (it builds
# nothing); a real build stops. Never turned into a pass.
#
# Inputs (env): BUILD_SHA, APP (staging|closedtest|pilot|live), PLATFORM (android|ios), CHECKS_ONLY (true|false),
# REPO (owner/name), GH_TOKEN (actions: read). Needs the full git history (checkout fetch-depth 0).
# Test hook: LINT_RUNS_JSON / LINT_JOBS_DIR replace the two API reads (.github/tests/android-lint-evidence.sh).
set -euo pipefail

# Single source for what can change the generated Android project. mobile-android-lint.yml's on.push.paths and
# on.pull_request.paths must be exactly this list (checked by .github/tests/android-lint-evidence.sh), so a change that
# would need a new lint always starts one.
NATIVE_INPUTS=(
  "mobile/app.json" "mobile/app.config.ts" "mobile/eas.json" "mobile/config/**" "mobile/locales/**" "mobile/plugins/**"
  "mobile/assets/**" "mobile/package.json" "mobile/package-lock.json" ".github/workflows/mobile-android-lint.yml"
  ".github/scripts/manifest-permissions.py"
)
if [ "${1:-}" = "--list" ]; then printf '%s\n' "${NATIVE_INPUTS[@]}"; exit 0; fi

: "${BUILD_SHA:?}" "${APP:?}" "${PLATFORM:?}" "${CHECKS_ONLY:?}" "${REPO:?}"
case "$CHECKS_ONLY" in true|false) ;; *) echo "::error::CHECKS_ONLY must be true or false"; exit 1 ;; esac
if [ "$PLATFORM" != android ]; then echo "Android release lint: not applicable to $PLATFORM."; exit 0; fi
case "$APP" in staging|closedtest|pilot|live) ;; *) echo "::error::unknown app '$APP'"; exit 1 ;; esac
JOB="lintVitalRelease ($APP)"

stop() {
  echo "::error::No Android release-lint evidence for $BUILD_SHA ($APP): $1"
  echo "Run 'Mobile Android release lint' on this commit (Actions tab → Run workflow, or push it), wait for it to be green, then start the build again."
  if [ "$CHECKS_ONLY" = true ]; then echo "::warning::checks_only builds nothing, so it goes on; a real build would stop here."; exit 0; fi
  exit 1
}

git cat-file -e "$BUILD_SHA^{commit}" 2>/dev/null || stop "build commit not in the checkout (fetch-depth 0 needed)"
pathspec=(); for p in "${NATIVE_INPUTS[@]}"; do pathspec+=(":(glob)$p"); done

if [ -n "${LINT_RUNS_JSON:-}" ]; then runs=$(cat "$LINT_RUNS_JSON")
else runs=$(gh api "repos/$REPO/actions/workflows/mobile-android-lint.yml/runs?status=success&per_page=100" \
              --jq '[.workflow_runs[] | {id, head_sha, conclusion, path, event}]'); fi

# newest first, as the API returns them; the first qualifying run is reported. push and workflow_dispatch only: a
# pull_request run lints GitHub's merge commit with the base branch, not head_sha, so it proves nothing about head_sha.
for row in $(printf '%s' "$runs" | jq -r '.[] | select(.conclusion == "success") | select(.path == ".github/workflows/mobile-android-lint.yml") | select(.event == "push" or .event == "workflow_dispatch") | "\(.id):\(.head_sha)"'); do
  id=${row%%:*}; sha=${row#*:}
  git cat-file -e "$sha^{commit}" 2>/dev/null || continue                       # not in this history (another fork or a rewritten branch)
  git merge-base --is-ancestor "$sha" "$BUILD_SHA" || continue                   # not contained in the build
  changed=$(git diff --name-only "$sha" "$BUILD_SHA" -- "${pathspec[@]}")
  [ -z "$changed" ] || continue                                                  # native inputs changed since the lint
  if [ -n "${LINT_JOBS_DIR:-}" ]; then jobs=$(cat "$LINT_JOBS_DIR/$id.json")
  else jobs=$(gh api "repos/$REPO/actions/runs/$id/jobs?per_page=100" --jq '[.jobs[] | {name, conclusion}]'); fi
  # the job for this app must exist and be green (a run whose matrix lacks this app is no evidence for it)
  ok=$(printf '%s' "$jobs" | jq -r --arg j "$JOB" '[.[] | select(.name == $j and .conclusion == "success")] | length')
  bad=$(printf '%s' "$jobs" | jq -r '[.[] | select(.conclusion != "success")] | length')
  if [ "$ok" = 1 ] && [ "$bad" = 0 ]; then
    echo "Android release lint PROVEN for $BUILD_SHA ($APP): run $id on ${sha:0:8} ('$JOB' green; no native input changed since)."
    exit 0
  fi
done
stop "no successful lint run on this commit or on an ancestor with the same native inputs, with '$JOB' green"
