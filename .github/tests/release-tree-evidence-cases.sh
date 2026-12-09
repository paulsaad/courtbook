#!/usr/bin/env bash
# release-tree-evidence.sh, case by case, on a throwaway local repository (no network). For each shape of deploy and
# rollback commit it checks PASS or the exact FAIL lines. The 9 Dec case: a deploy commit with the candidate's files but
# only the live branch as parent lacks the candidate's history (T7 with the switch commit refuses it); the corrected
# deploy has the live branch first and the candidate second.
#   bash .github/tests/release-tree-evidence-cases.sh
set -u
here=$(cd "$(dirname "$0")" && pwd); SCRIPT=$here/release-tree-evidence.sh
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
git init -q --bare "$work/origin.git"; git init -q "$work/w"; cd "$work/w"; git remote add origin "$work/origin.git"
commit() { local tree=$1; shift; local args=(); for p in "$@"; do args+=(-p "$p"); done; git commit-tree "$tree" "${args[@]}" -m c; }
tree_with() { local base=$1 name=$2 text=$3 idx; idx=$(mktemp); GIT_INDEX_FILE=$idx git read-tree "$base"
  local blob; blob=$(printf '%s\n' "$text" | git hash-object -w --stdin)
  GIT_INDEX_FILE=$idx git update-index --add --cacheinfo 100644 "$blob" "$name"; GIT_INDEX_FILE=$idx git write-tree; rm -f "$idx"; }
empty=$(git hash-object -t tree -w /dev/null)
# the base (int), the switch commit on it, the candidate after it; the live branch on its own line
B=$(commit "$(tree_with "$empty" app.txt base)")
S=$(commit "$(tree_with "$B^{tree}" app.txt switched)" "$B")
C=$(commit "$(tree_with "$S^{tree}" more.txt candidate)" "$S")
L0=$(commit "$(tree_with "$empty" app.txt old-website)")
L=$(commit "$(tree_with "$L0^{tree}" app.txt old-website-2)" "$L0")
X=$(commit "$(tree_with "$empty" x.txt other)")
CT=$(git rev-parse "$C^{tree}"); LT=$(git rev-parse "$L^{tree}")
push() { git push -q -f origin "$1:refs/heads/$2"; }
push "$B" base; push "$C" cand; push "$L" live
fails=0; n=0
expect() {   # <name> <deploy> <rollback> <PASS|FAIL> <expected FAIL tags, space separated> [contains]
  local name=$1 d=$2 r=$3 want=$4 tags=$5 contains=${6:-} out got
  push "$d" deploy; push "$r" rollback
  out=$(bash "$SCRIPT" cand deploy rollback live base $contains 2>&1)
  got=$(echo "$out" | sed -n 's/^FAIL  \(T[0-9]\).*/\1/p' | tr '\n' ' ' | sed 's/ $//')
  n=$((n+1))
  if { [ "$want" = PASS ] && echo "$out" | grep -q "^TREE EVIDENCE: PASS"; } \
     || { [ "$want" = FAIL ] && echo "$out" | grep -q "^TREE EVIDENCE: FAILED" && [ "$got" = "$tags" ]; }; then
    echo "ok    $name ($want${got:+: $got})"
  else echo "FAIL  $name: wanted $want ${tags}, got ${got:-none}"; echo "$out" | sed 's/^/        | /'; fails=$((fails+1)); fi
}
D1=$(commit "$CT" "$L"); R1=$(commit "$LT" "$D1")
expect "single-parent deploy (the earlier shape)" "$D1" "$R1" PASS ""
expect "single-parent deploy, switch required: refused (the 9 Dec defect)" "$D1" "$R1" FAIL "T7" "$S"
D2=$(commit "$CT" "$L" "$C"); R2=$(commit "$LT" "$D2")
expect "live first, candidate second" "$D2" "$R2" PASS ""
expect "live first, candidate second, switch required" "$D2" "$R2" PASS "" "$S"
D3=$(commit "$CT" "$L" "$X"); R3=$(commit "$LT" "$D3")
expect "second parent not the candidate" "$D3" "$R3" FAIL "T2 T6 T7" "$S"
D4=$(commit "$CT" "$C" "$L"); R4=$(commit "$LT" "$D4")
expect "candidate first (not a fast-forward of live)" "$D4" "$R4" FAIL "T2"
D5=$(commit "$CT" "$L" "$C" "$X"); R5=$(commit "$LT" "$D5")
expect "a third parent" "$D5" "$R5" FAIL "T2 T6"
D6=$(commit "$(tree_with "$CT" extra.txt sneaked)" "$L" "$C"); R6=$(commit "$LT" "$D6")
expect "deploy files differ from the candidate" "$D6" "$R6" FAIL "T1"
R7=$(commit "$LT" "$D2" "$X")
expect "rollback with two parents" "$D2" "$R7" FAIL "T4 T6"
R8=$(commit "$CT" "$D2")
expect "rollback files are not the live files" "$D2" "$R8" FAIL "T3"
expect "an unknown commit to contain" "$D2" "$R2" FAIL "T7" "0000000000000000000000000000000000000001"
echo "$((n-fails)) passed, $fails failed"
[ $fails -eq 0 ]
