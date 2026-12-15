#!/usr/bin/env bash
# Collect the evidence stage-attestation-check.mjs decides on (Aux, 15 Dec). Read only, GitHub's API only, with the
# build's own token (actions: read, contents: read). No database credential exists in this job.
#   GH_TOKEN=… REPO=owner/repo bash stage-evidence-fetch.sh <deployed-stages.txt> <evidence dir>
# Anything that cannot be fetched is simply left out: the check then answers "unverifiable" (never a pass).
set -uo pipefail
rec=${1:?deployed-stages.txt}; dir=${2:?evidence dir}; repo=${REPO:?owner/repo}
wf=.github/workflows/staging-db.yml
mkdir -p "$dir"
# this build's own facts, from the commit being built
python3 -I - "$repo" "$(git rev-parse "HEAD:$wf" 2>/dev/null)" > "$dir/build.json" <<'PY'
import json, re, subprocess, sys
names = [n.rsplit("/", 1)[-1] for n in subprocess.run(["git", "ls-tree", "--name-only", "HEAD", "supabase/migrations/"], capture_output=True, text=True).stdout.split()]
print(json.dumps({"repo": sys.argv[1], "workflowBlob": sys.argv[2], "migrations": [n for n in names if re.fullmatch(r"[0-9]{4}_.+\.sql", n)]}))
PY
gh api "repos/$repo/actions/workflows/staging-db.yml/runs?per_page=10" --jq '.workflow_runs' > "$dir/runs.json" 2>/dev/null || echo '[]' > "$dir/runs.json"
latest=$(python3 -I -c 'import json,sys; r=json.load(open(sys.argv[1])); print(r[0]["id"] if r else "")' "$dir/runs.json")
confirmed=$(sed -n 's/^staging_confirmed_run=\([0-9]\{6,\}\)$/\1/p' "$rec" | head -1)
for id in $(printf '%s\n' "$latest" "$confirmed" | grep -E '^[0-9]+$' | sort -u); do
  gh api "repos/$repo/actions/runs/$id" > "$dir/run-$id.json" 2>/dev/null || { rm -f "$dir/run-$id.json"; continue; }
  sha=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["head_sha"])' "$dir/run-$id.json")
  gh api "repos/$repo/contents/$wf?ref=$sha" --jq .sha > "$dir/workflow-blob-$id.txt" 2>/dev/null || rm -f "$dir/workflow-blob-$id.txt"
  tmp=$(mktemp -d)
  if gh run download "$id" -R "$repo" -n "stage-attestation-$id" -D "$tmp" >/dev/null 2>&1 && [ -f "$tmp/stage-attestation.json" ]; then
    cp "$tmp/stage-attestation.json" "$dir/attestation-$id.json"
  fi
  rm -rf "$tmp"
done
echo "evidence: latest staging-db run ${latest:-none}, confirming run ${confirmed:-none}; files: $(ls "$dir" | tr '\n' ' ')"
