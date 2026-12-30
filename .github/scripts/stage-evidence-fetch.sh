#!/usr/bin/env bash
# Collect the evidence stage-attestation-check.mjs decides on (contract docs/release/STAGE-ATTESTATION-090.md §3). Read
# only, GitHub's API and git only, with the build's own token (actions: read, contents: read). No database credential
# exists in this job.
#   GH_TOKEN=… REPO=owner/repo bash stage-evidence-fetch.sh <deployed-stages.txt> <evidence dir>
# Run from the checkout of the build commit. Anything that cannot be fetched is left out: the check then answers
# "unverifiable" (never a pass).
#   runs.json, runs-meta.json  EVERY staging-db run (all pages) and GitHub's total_count, to prove nothing was missed
#   run-<id>.json            the named run (staging_attested_run_id), the newest run by ID, and the runs whose latest
#                            attempt started last and finished last (an old run re-run, however it overlapped)
#   revdiff-<id>.txt         paths that differ between that run's commit and the build commit (its commit is fetched
#                            without file contents; only trees are compared)
#   attestation-<id>.json    the LATEST attempt's artifact only: stage-attestation-<id>-<run_attempt>
#   build.json               the build's facts: migrations, producer blobs, whether its staging-db.yml wires the producer
set -uo pipefail
rec=${1:?deployed-stages.txt}; dir=${2:?evidence dir}; repo=${REPO:?owner/repo}
# which database (29 Dec): staging as always, or production with its own workflow, producer, artifact and record key
case "${STAGE_GATE_ENV:-staging}" in
  staging)    WF=staging-db.yml; PROD=.github/scripts/stage-attest.sh; ART=stage-attestation; KEY=staging ;;
  production) WF=live-db.yml; PROD=.github/scripts/production-attest.sh; ART=production-attestation; KEY=production ;;
  *) echo "::error::STAGE_GATE_ENV must be staging or production"; exit 2 ;;
esac
mkdir -p "$dir"
python3 -I - "$repo" "$WF" "$PROD" "$ART" > "$dir/build.json" <<'PY'
import json, re, subprocess, sys
git = lambda *a: subprocess.run(["git", *a], capture_output=True, text=True).stdout
names = [n.rsplit("/", 1)[-1] for n in git("ls-tree", "--name-only", "HEAD", "supabase/migrations/").split()]
WF, PROD, ART = sys.argv[2:5]
wf = git("show", f"HEAD:.github/workflows/{WF}")
print(json.dumps({"repo": sys.argv[1], "migrations": [n for n in names if re.fullmatch(r"[0-9]{4}_.+\.sql", n)],
                  "producer": {p: git("rev-parse", "-q", "--verify", f"HEAD:{p}").strip()
                               for p in (PROD, f".github/workflows/{WF}")},
                  "wiring": {"producer": f"bash {PROD} " in wf,
                             "artifact": "name: " + ART + "-${{ github.run_id }}-${{ github.run_attempt }}" in wf}}))
PY
if gh api --paginate "repos/$repo/actions/workflows/$WF/runs?per_page=100" > "$dir/runs.pages" 2>/dev/null; then
  python3 -I - "$dir" <<'PY' || rm -f "$dir/runs.json" "$dir/runs-meta.json"
import json, sys
d = sys.argv[1]; text = open(f"{d}/runs.pages").read(); dec = json.JSONDecoder(); i = 0; pages = []
while True:
    while i < len(text) and text[i].isspace(): i += 1
    if i >= len(text): break
    obj, i = dec.raw_decode(text, i); pages.append(obj)
counts = {p["total_count"] for p in pages}
if len(counts) != 1: raise SystemExit("the pages disagree on total_count")
json.dump([r for p in pages for r in p["workflow_runs"]], open(f"{d}/runs.json", "w"))
json.dump({"total_count": counts.pop(), "pages": len(pages)}, open(f"{d}/runs-meta.json", "w"))
PY
fi
rm -f "$dir/runs.pages"
ids=$(python3 -I - "$dir/runs.json" "$rec" "$KEY" <<'PY'
import json, re, sys
from datetime import datetime
try: r = json.load(open(sys.argv[1]))
except Exception: r = []
t = lambda x: datetime.fromisoformat((x.get("run_started_at") or x.get("created_at") or "1970-01-01T00:00:00Z").replace("Z", "+00:00")).timestamp()
out = set()
m = re.search(rf"^{sys.argv[3]}_attested_run_id=(\d{{6,}})$", open(sys.argv[2]).read(), re.M)
if m: out.add(m.group(1))
if r:
    out.add(str(max(r, key=lambda x: int(x["id"]))["id"]))
    out.add(str(max(r, key=lambda x: (t(x), int(x["id"])))["id"]))
    u = lambda x: datetime.fromisoformat((x.get("updated_at") or "1970-01-01T00:00:00Z").replace("Z", "+00:00")).timestamp()
    out.add(str(max(r, key=lambda x: (u(x), int(x["id"])))["id"]))
print(" ".join(sorted(out)))
PY
)
auth=()
[ -n "${GH_TOKEN:-}" ] && auth=(env GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader "GIT_CONFIG_VALUE_0=AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 -w0)")
for id in $ids; do
  gh api "repos/$repo/actions/runs/$id" > "$dir/run-$id.json" 2>/dev/null || { rm -f "$dir/run-$id.json"; continue; }
  read -r sha attempt < <(python3 -I -c 'import json,sys; r=json.load(open(sys.argv[1])); print(r.get("head_sha"), r.get("run_attempt"))' "$dir/run-$id.json")
  if [[ "$sha" =~ ^[0-9a-f]{40}$ ]]; then
    git cat-file -e "$sha^{commit}" 2>/dev/null || "${auth[@]}" git fetch -q --no-tags --depth=1 --filter=blob:none origin "$sha" 2>/dev/null
    git diff --no-renames --name-only "$sha" HEAD > "$dir/revdiff-$id.txt" 2>/dev/null || rm -f "$dir/revdiff-$id.txt"
    # closed test only (B'): is that run's commit contained in the build? GitHub's compare, no history needed
    head=$(git rev-parse HEAD)
    gh api "repos/$repo/compare/$sha...$head" --jq .status > "$dir/compare-$id.txt" 2>/dev/null || rm -f "$dir/compare-$id.txt"
  fi
  if [[ "$attempt" =~ ^[1-9][0-9]*$ ]]; then
    tmp=$(mktemp -d)
    if gh run download "$id" -R "$repo" -n "$ART-$id-$attempt" -D "$tmp" >/dev/null 2>&1 && [ -f "$tmp/$ART.json" ]; then
      cp "$tmp/$ART.json" "$dir/attestation-$id.json"
    fi
    rm -rf "$tmp"
  fi
done
echo "evidence: runs read $(python3 -I -c 'import json,sys; m=json.load(open(sys.argv[1])); print(m["total_count"], "in", m["pages"], "page(s)")' "$dir/runs-meta.json" 2>/dev/null || echo none); runs examined: ${ids:-none}; files: $(ls "$dir" | tr '\n' ' ')"
