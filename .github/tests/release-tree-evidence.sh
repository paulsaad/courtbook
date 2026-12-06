#!/usr/bin/env bash
# Independently reproducible tree-equivalence evidence for a staging website release (review of #288, finding 5).
# READ ONLY: fetches and compares; never pushes, merges or deploys. Anyone can run it on a fresh clone.
#
#   bash .github/tests/release-tree-evidence.sh <candidate-ref> <deploy-ref> <rollback-ref> [<live-ref>=staging-web] [<base-ref>=int/pilot-26nov-staging]
#   e.g. bash .github/tests/release-tree-evidence.sh cand/070-staging-6 deploy/d8-staging-candidate deploy/d8-staging-rollback
#
# PASS only if every one holds (each is printed with the exact commits and trees):
#   T1 the deploy commit has exactly the candidate's files        (tree equal, and git diff finds no path)
#   T2 the deploy commit's only parent is the live branch's commit (so moving the live branch to it is a fast-forward)
#   T3 the rollback commit has exactly the live branch's files     (tree equal, and git diff finds no path)
#   T4 the rollback commit's only parent is the deploy commit      (rolling back is also a fast-forward)
#   T5 the candidate is a fast-forward of the base branch           (merging it keeps its tree)
#   T6 the deploy and rollback commits change nothing else: each has exactly one parent
set -u
CAND=${1:?candidate ref}; DEPLOY=${2:?deploy ref}; ROLLBACK=${3:?rollback ref}; LIVE=${4:-staging-web}; BASE=${5:-int/pilot-26nov-staging}
git fetch -q origin "$CAND" "$DEPLOY" "$ROLLBACK" "$LIVE" "$BASE" 2>/dev/null || { echo "could not fetch the refs"; exit 2; }
c() { git rev-parse --verify -q "origin/$1^{commit}"; }
t() { git rev-parse --verify -q "origin/$1^{tree}"; }
fail=0; ok() { echo "ok    $1"; }; bad() { echo "FAIL  $1"; fail=1; }
for r in "$CAND" "$DEPLOY" "$ROLLBACK" "$LIVE" "$BASE"; do c "$r" >/dev/null || { echo "missing ref: origin/$r"; exit 2; }; done
echo "candidate $CAND  $(c "$CAND")  tree $(t "$CAND")"
echo "deploy    $DEPLOY  $(c "$DEPLOY")  tree $(t "$DEPLOY")"
echo "rollback  $ROLLBACK  $(c "$ROLLBACK")  tree $(t "$ROLLBACK")"
echo "live      $LIVE  $(c "$LIVE")  tree $(t "$LIVE")"
echo "base      $BASE  $(c "$BASE")"
parents() { git rev-list --parents -n 1 "$1" | cut -d' ' -f2-; }

[ "$(t "$DEPLOY")" = "$(t "$CAND")" ] && git diff --quiet "origin/$CAND" "origin/$DEPLOY" \
  && ok "T1 deploy files = candidate files (0 paths differ)" || bad "T1 deploy differs from the candidate: $(git diff --name-only "origin/$CAND" "origin/$DEPLOY" | head -5 | tr '\n' ' ')"
[ "$(parents "origin/$DEPLOY")" = "$(c "$LIVE")" ] && ok "T2 deploy's only parent is $LIVE (fast-forward)" || bad "T2 deploy's parents: $(parents "origin/$DEPLOY")"
[ "$(t "$ROLLBACK")" = "$(t "$LIVE")" ] && git diff --quiet "origin/$LIVE" "origin/$ROLLBACK" \
  && ok "T3 rollback files = $LIVE files today (0 paths differ)" || bad "T3 rollback differs from $LIVE: $(git diff --name-only "origin/$LIVE" "origin/$ROLLBACK" | head -5 | tr '\n' ' ')"
[ "$(parents "origin/$ROLLBACK")" = "$(c "$DEPLOY")" ] && ok "T4 rollback's only parent is the deploy commit (fast-forward)" || bad "T4 rollback's parents: $(parents "origin/$ROLLBACK")"
git merge-base --is-ancestor "origin/$BASE" "origin/$CAND" && ok "T5 candidate is a fast-forward of $BASE (a merge keeps its tree)" || bad "T5 $BASE is not an ancestor of the candidate"
[ "$(parents "origin/$DEPLOY" | wc -w)" = 1 ] && [ "$(parents "origin/$ROLLBACK" | wc -w)" = 1 ] && ok "T6 deploy and rollback are single-parent commits" || bad "T6 a merge commit among deploy/rollback"
[ $fail -eq 0 ] && echo "TREE EVIDENCE: PASS" || echo "TREE EVIDENCE: FAILED"
exit $fail
