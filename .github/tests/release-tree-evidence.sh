#!/usr/bin/env bash
# Independently reproducible tree-equivalence evidence for a staging website release (review of #288, finding 5).
# READ ONLY: fetches and compares; never pushes, merges or deploys. Anyone can run it on a fresh clone.
#
#   bash .github/tests/release-tree-evidence.sh <candidate-ref> <deploy-ref> <rollback-ref> [<live-ref>=staging-web] [<base-ref>=int/pilot-26nov-staging] [<must-contain>]
#   e.g. bash .github/tests/release-tree-evidence.sh cand/070-staging-6 deploy/d8-staging-candidate deploy/d8-staging-rollback
#
# PASS only if every one holds (each is printed with the exact commits and trees):
#   T1 the deploy commit has exactly the candidate's files        (tree equal, and git diff finds no path)
#   T2 the deploy commit's first parent is the live branch's commit (so moving the live branch to it is a fast-forward),
#      and its only other parent, if any, is the candidate commit itself (it then carries the candidate's history)
#   T3 the rollback commit has exactly the live branch's files     (tree equal, and git diff finds no path)
#   T4 the rollback commit's only parent is the deploy commit      (rolling back is also a fast-forward)
#   T5 the candidate is a fast-forward of the base branch           (merging it keeps its tree)
#   T6 the deploy and rollback commits change nothing else: the rollback has one parent; the deploy has no parent other
#      than the live commit and the candidate
#   T7 (only with <must-contain>) the deploy commit contains that commit in its history, e.g. the M1 switch commit that
#      0126's served-website check (m1-served-website.mjs, W3) requires of the commit being served (9 Dec: a deploy
#      commit whose only parent was the live branch had the switch's files but not its history, and W3 would refuse it)
set -u
CAND=${1:?candidate ref}; DEPLOY=${2:?deploy ref}; ROLLBACK=${3:?rollback ref}; LIVE=${4:-staging-web}; BASE=${5:-int/pilot-26nov-staging}; CONTAINS=${6:-}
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
dp=$(parents "origin/$DEPLOY")
if [ "$dp" = "$(c "$LIVE")" ]; then ok "T2 deploy's only parent is $LIVE (fast-forward)"
elif [ "$dp" = "$(c "$LIVE") $(c "$CAND")" ]; then ok "T2 deploy's first parent is $LIVE (fast-forward), its second the candidate $CAND (its history)"
else bad "T2 deploy's parents: $dp (expected $LIVE, optionally then $CAND)"; fi
[ "$(t "$ROLLBACK")" = "$(t "$LIVE")" ] && git diff --quiet "origin/$LIVE" "origin/$ROLLBACK" \
  && ok "T3 rollback files = $LIVE files today (0 paths differ)" || bad "T3 rollback differs from $LIVE: $(git diff --name-only "origin/$LIVE" "origin/$ROLLBACK" | head -5 | tr '\n' ' ')"
[ "$(parents "origin/$ROLLBACK")" = "$(c "$DEPLOY")" ] && ok "T4 rollback's only parent is the deploy commit (fast-forward)" || bad "T4 rollback's parents: $(parents "origin/$ROLLBACK")"
git merge-base --is-ancestor "origin/$BASE" "origin/$CAND" && ok "T5 candidate is a fast-forward of $BASE (a merge keeps its tree)" || bad "T5 $BASE is not an ancestor of the candidate"
extra=$(for p in $dp; do [ "$p" = "$(c "$LIVE")" ] || [ "$p" = "$(c "$CAND")" ] || echo "$p"; done)
[ -z "$extra" ] && [ "$(parents "origin/$ROLLBACK" | wc -w)" = 1 ] \
  && ok "T6 nothing else: the rollback has one parent; the deploy no parent besides $LIVE and the candidate" \
  || bad "T6 an unexpected parent: deploy ${extra:-none extra}; rollback parents $(parents "origin/$ROLLBACK")"
if [ -n "$CONTAINS" ]; then
  need=$(git rev-parse --verify -q "$CONTAINS^{commit}") || { git fetch -q origin "$CONTAINS" 2>/dev/null; need=$(git rev-parse --verify -q "$CONTAINS^{commit}"); }
  [ -n "$need" ] && git merge-base --is-ancestor "$need" "origin/$DEPLOY" \
    && ok "T7 the deploy commit contains $need in its history" || bad "T7 the deploy commit does not contain ${need:-$CONTAINS} (unknown commit or not an ancestor)"
fi
[ $fail -eq 0 ] && echo "TREE EVIDENCE: PASS" || echo "TREE EVIDENCE: FAILED"
exit $fail
