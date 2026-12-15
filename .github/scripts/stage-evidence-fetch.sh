#!/usr/bin/env bash
# Collect the evidence stage-attestation-check.mjs decides on (Aux, 15 Dec; review F1–F3). Read only, GitHub's API and
# git only, with the build's own token (actions: read, contents: read). No database credential exists in this job.
#   GH_TOKEN=… REPO=owner/repo bash stage-evidence-fetch.sh <deployed-stages.txt> <evidence dir>
# Run from the checkout of the build commit. Anything that cannot be fetched is simply left out: the check then answers
# "unverifiable" (never a pass).
#   runs.json            ALL staging-db runs (every page), each with its current attempt (F3: an old run re-run today counts)
#   run-<id>.json        the latest activity and the record's confirming run
#   revdiff-<id>.txt     paths that differ between that run's commit and the build commit (F1: git diff of the two trees;
#                        the run's commit is fetched without file contents, so only trees are compared)
#   attestation-<id>.json  the CURRENT attempt's artifact only: stage-attestation-<id>-<run_attempt> (F3)
#   build.json           the build's facts: migrations, producer blob, whether its staging-db.yml wires the producer
set -uo pipefail
rec=${1:?deployed-stages.txt}; dir=${2:?evidence dir}; repo=${REPO:?owner/repo}
mkdir -p "$dir"
python3 -I - "$repo" > "$dir/build.json" <<'PY'
import json, re, subprocess, sys
git = lambda *a: subprocess.run(["git", *a], capture_output=True, text=True).stdout
names = [n.rsplit("/", 1)[-1] for n in git("ls-tree", "--name-only", "HEAD", "supabase/migrations/").split()]
wf = git("show", "HEAD:.github/workflows/staging-db.yml")
print(json.dumps({"repo": sys.argv[1], "migrations": [n for n in names if re.fullmatch(r"[0-9]{4}_.+\.sql", n)],
                  "producerBlob": git("rev-parse", "-q", "--verify", "HEAD:.github/scripts/stage-attest.sh").strip(),
                  "wiring": {"producer": "bash .github/scripts/stage-attest.sh " in wf,
                             "artifact": "name: stage-attestation-${{ github.run_id }}-${{ github.run_attempt }}" in wf}}))
PY
if gh api --paginate "repos/$repo/actions/workflows/staging-db.yml/runs?per_page=100" --jq '.workflow_runs[]' > "$dir/runs.ndjson" 2>/dev/null; then
  python3 -I -c 'import json,sys; print(json.dumps([json.loads(l) for l in open(sys.argv[1]) if l.strip()]))' "$dir/runs.ndjson" > "$dir/runs.json"
else echo '[]' > "$dir/runs.json"; fi
rm -f "$dir/runs.ndjson"
# the same rule as latestRun() in the check: the run whose current attempt started last
latest=$(python3 -I -c '
import json, sys
from datetime import datetime
r = json.load(open(sys.argv[1]))
t = lambda x: datetime.fromisoformat((x.get("run_started_at") or x.get("created_at") or "1970-01-01T00:00:00Z").replace("Z", "+00:00")).timestamp()
print(max(r, key=lambda x: (t(x), int(x["id"])))["id"] if r else "")' "$dir/runs.json")
confirmed=$(sed -n 's/^staging_confirmed_run=\([0-9]\{6,\}\)$/\1/p' "$rec" | head -1)
auth=()
[ -n "${GH_TOKEN:-}" ] && auth=(env GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader "GIT_CONFIG_VALUE_0=AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)")
for id in $(printf '%s\n' "$latest" "$confirmed" | grep -E '^[0-9]+$' | sort -u); do
  gh api "repos/$repo/actions/runs/$id" > "$dir/run-$id.json" 2>/dev/null || { rm -f "$dir/run-$id.json"; continue; }
  read -r sha attempt < <(python3 -I -c 'import json,sys; r=json.load(open(sys.argv[1])); print(r["head_sha"], r["run_attempt"])' "$dir/run-$id.json")
  if [[ "$sha" =~ ^[0-9a-f]{40}$ ]]; then
    git cat-file -e "$sha^{commit}" 2>/dev/null || "${auth[@]}" git fetch -q --no-tags --depth=1 --filter=blob:none origin "$sha" 2>/dev/null
    git diff --no-renames --name-only "$sha" HEAD > "$dir/revdiff-$id.txt" 2>/dev/null || rm -f "$dir/revdiff-$id.txt"
  fi
  if [[ "$attempt" =~ ^[1-9][0-9]*$ ]]; then
    tmp=$(mktemp -d)
    if gh run download "$id" -R "$repo" -n "stage-attestation-$id-$attempt" -D "$tmp" >/dev/null 2>&1 && [ -f "$tmp/stage-attestation.json" ]; then
      cp "$tmp/stage-attestation.json" "$dir/attestation-$id.json"
    fi
    rm -rf "$tmp"
  fi
done
echo "evidence: latest staging-db activity ${latest:-none}, confirming run ${confirmed:-none}; files: $(ls "$dir" | tr '\n' ' ')"
