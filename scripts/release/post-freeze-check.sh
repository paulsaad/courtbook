#!/usr/bin/env bash
# Post-freeze check (Aux; 15 Dec rewrite, WS2/WS3). Read-only towards both refs (a scratch worktree is used and removed).
#   bash scripts/release/post-freeze-check.sh <frozen-ref> <build-ref>
# The build ref must be EXACTLY the frozen ref after the promotion, recomputed here from the frozen ref alone:
#   1. promotion: the frozen tree's own supabase/tools/promotion/promote_090.sh promote when present (Main's step: the 14
#      drafts git-mv'd to 0136–0149 per docs/club/090/backend-manifest-090.json, release_set.sh updated); otherwise the
#      same 14 git mv's from the reviewed table;
#   2. node mobile/scripts/release/number-stage.mjs (stage.drafts := the numbered names, numbered := true);
#   3. stage record 4 (optional: it may follow in its own commit): deployed-stages.txt's line staging=0135 replaced by
#      exactly staging=<the highest migration>, staging_attested_run_id=<run ID>, staging_applied_sha256=<64 hex>, in
#      that order (scripts/release/stage-record.py; docs/release/STAGE-ATTESTATION-090.md §2). The run ID and the
#      digest, read from the build ref, are the only free values and must be well formed (a decimal run ID; 64
#      lower-case hex); every other byte is recomputed here. Whether they are true is the build gate's decision.
# PASS only when the build ref's root tree is byte-identical to one of the (at most two) recomputed trees. Any other byte
# anywhere fails; the explanation lists every path that differs. Two uses (Main's proposed order, agreed 15 Dec):
#   post-freeze-check.sh <reviewed, drafts> <promoted>   before the freeze: the promotion commit is exactly the promotion
#   post-freeze-check.sh <frozen, promoted> <build>      after the freeze: identical, or only staging=0149 recorded
set -u
F=$(git rev-parse --verify "${1:?frozen ref}^{commit}") || exit 2
B=$(git rev-parse --verify "${2:?build ref}^{commit}") || exit 2
cd "$(git rev-parse --show-toplevel)"; TOP=$PWD; Z64=$(printf '0%.0s' $(seq 64))
W=$(mktemp -d); trap 'git worktree remove --force "$W" >/dev/null 2>&1; rm -rf "$W"' EXIT
git worktree add -q --detach "$W" "$F" || exit 2
echo "== post-freeze $(git rev-parse --short "$F") -> $(git rev-parse --short "$B")"
# 15 Dec (WS14, agreed order with Main): a frozen ref that is ALREADY promoted (no drafts) admits exactly one later
# change: deployed-stages.txt staging=0135 -> staging=0149, recorded after the staging migration is applied. Anything
# else, including a byte anywhere, fails. (A frozen ref still in the drafts state is checked as before, below.)
if ! git ls-tree --name-only "$F" supabase/drafts/ | grep -q .; then
  TF=$(git rev-parse "$F^{tree}"); TB=$(git rev-parse "$B^{tree}")
  D=.github/tests/website-stage-compat/deployed-stages.txt
  VALS=$(git show "$B:$D" > "$W.rec" 2>/dev/null && python3 -I "$TOP/scripts/release/stage-record.py" values "$W.rec"); rm -f "$W.rec"
  git show "$F:$D" > "$W.frec"
  NB=$(git ls-tree --name-only "$F" supabase/migrations/ | python3 -I "$TOP/scripts/release/stage-record.py" expected "$W.frec" - ${VALS:-100000000 $Z64} | git hash-object -w --stdin); rm -f "$W.frec"
  export GIT_INDEX_FILE="$W.idx"; git read-tree "$F"; git update-index --cacheinfo 100644,"$NB","$D"; T2=$(git write-tree); unset GIT_INDEX_FILE; rm -f "$W.idx"
  echo "  frozen (promoted) tree $TF; allowed build trees: $TF (identical) or $T2 (stage record 4, run and digest ${VALS:-none given})"
  echo "  build tree $TB"
  if [ "$TB" = "$TF" ] || [ "$TB" = "$T2" ]; then echo "POST-FREEZE: PASS (promoted freeze; $(git diff --name-only "$F" "$B" | wc -l) changed path(s))"; exit 0; fi
  echo "REFUSED  differences from the allowed build tree:"; git diff --name-status --no-renames "$T2" "$TB" | sed 's/^/  /' | head -30
  echo "POST-FREEZE: FAIL"; exit 1
fi
VALS=$(git show "$B:.github/tests/website-stage-compat/deployed-stages.txt" > "$W.rec" 2>/dev/null && python3 -I "$TOP/scripts/release/stage-record.py" values "$W.rec"); rm -f "$W.rec"
(
  set -e; cd "$W"
  if [ -f supabase/tools/promotion/promote_090.sh ]; then
    bash supabase/tools/promotion/promote_090.sh promote | sed 's/^/  promote: /'
  else
    python3 -c "import json;[print(f['draft'],f['migration']) for f in json.load(open('mobile/release/requirements.json'))['backend']['stage']['reviewed']['files']]" \
      | while read -r d m; do git mv "$d" "$m"; done
    echo "  promote: 14 git mv per the reviewed table (no promote_090.sh in this tree)"
  fi
  node mobile/scripts/release/number-stage.mjs | sed 's/^/  number:  /'
  git add -A; git write-tree > "$W.t1"
  D=.github/tests/website-stage-compat/deployed-stages.txt; cp "$D" "$W.frec"
  ls supabase/migrations | python3 -I "$TOP/scripts/release/stage-record.py" expected "$W.frec" - ${VALS:-100000000 $Z64} > "$D"; rm -f "$W.frec"
  git add -A; git write-tree > "$W.t2"
) || exit 1
T1=$(cat "$W.t1"); T2=$(cat "$W.t2"); rm -f "$W.t1" "$W.t2"; TB=$(git rev-parse "$B^{tree}")
echo "  expected tree: $T1 (stage record unchanged) or $T2 (stage record 4, run and digest ${VALS:-none given})"
echo "  build tree:    $TB"
if [ "$TB" = "$T1" ] || [ "$TB" = "$T2" ]; then
  echo "  frozen tree $(git rev-parse --short=8 "$F^{tree}") -> build $(git rev-parse --short=8 "$TB"): $(git diff --name-only "$F" "$B" | wc -l) paths, all from the promotion"
  echo "POST-FREEZE: PASS (the build tree is exactly the frozen tree promoted)"; exit 0
fi
echo "REFUSED  the build tree is not the frozen tree promoted. Differences from the nearest expected tree:"
git diff --name-status --no-renames "$T2" "$TB" | sed 's/^/  /' | head -30
echo "POST-FREEZE: FAIL"; exit 1
