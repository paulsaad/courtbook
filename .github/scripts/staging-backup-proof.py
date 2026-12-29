#!/usr/bin/env python3
"""Before the 0.8.0 staging migrations: proof that a verified STAGING backup was kept recently. Reads GitHub only.

The staging twin of live-backup-proof.py (which is unchanged and still the only proof accepted for live).
The run named by BACKUP_RUN_ID must be, in this repository:
  - the "Database backup (verified)" workflow (.github/workflows/db-backup.yml), started by hand (workflow_dispatch)
    from a branch that carries the reviewed keep_staging step (KEEP_BRANCHES), completed with success, created at most
    MAX_AGE_HOURS (default 12) ago;
  - its log must hold exactly one "Kept: courtbook-staging-<date>.tar.gpg  sha256 <64 hex>" line (printed only after
    the dump was restored into a throwaway Supabase, compared row by row and encrypted with STAGING_BACKUP_PASSPHRASE),
    whose sha256 equals BACKUP_SHA256: the value Paul checked against his downloaded copy;
  - the run must still hold that artifact, not expired (GitHub deletes it after keep_days).
Prints what it checked and the run's start time (BACKUP_CREATED=<ISO> on the last line, for the database check that no
migration was applied after it), never a secret. Exit 1 with one reason otherwise.

BACKUP_PURPOSE=c090 (the 0136 apply, 14 Dec) does not use the branch allow-list: the run's own commit must hold exactly the
reviewed backup implementation (IMPLEMENTATION_DIGEST, 15 Dec). It additionally requires, in the same run's log:
  - exactly one "Backing up: staging (project pwznauyioqykdwodwpvx, …" line (backup-target.py: the staging project's
    Session pooler, certificate and host name verified) and no "Backing up: live";
  - exactly one "RESTORE VERIFIED: …" line, before the Kept line (the copy was restored and compared);
  - exactly one "encrypted file opens with the passphrase and holds: …" line naming roles.sql, schema.sql, data.sql,
    security.sql and counts.txt, before the Kept line;
  - exactly one "source stage: <n> applied, last <NNNN_name.sql>" line (db-backup.yml), printed as BACKUP_STAGE=<n>|<name>
    for the apply step to compare with staging's stage at that moment.
Workflow use: GH_TOKEN, REPO, BACKUP_RUN_ID, BACKUP_SHA256 from the environment (GITHUB_API_URL, set by the runner,
              defaults to https://api.github.com). The token is sent to the GitHub API only (see get()).
Test use:     --run-json <file> --log <file> --artifacts-json <file> [--now <ISO time>] [--tree-json <file>]   (no network)
              (--tree-json: the git trees API answer for the run's commit; needed with BACKUP_PURPOSE=c090)
"""
import datetime
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

KEPT = re.compile(r"Kept: (courtbook-staging-\d{8}-\d{4})\.tar\.gpg\s+sha256 ([0-9a-f]{64})\s*$", re.M)
STAGING_REF = "pwznauyioqykdwodwpvx"
TARGET = re.compile(r"^Backing up: (\w+) \(project ([a-z]{20}),", re.M)
VERIFIED = re.compile(r"^RESTORE VERIFIED: ", re.M)
ENCRYPTED = re.compile(r"^encrypted file opens with the passphrase and holds: (.*)$", re.M)
STAGE = re.compile(r"^source stage: (.*)$", re.M)
STAGE_OK = re.compile(r"(\d+) applied, last (\d{4}_[a-z0-9_]+\.sql)")
# 15 Dec (independent review of #491, finding 1): for the 0136 gate (BACKUP_PURPOSE=c090) the backup run is bound to the
# reviewed IMPLEMENTATION, not to a branch name: the git blobs of the backup workflow and every file it runs, read from
# the run's own commit (head_sha, immutable) through the git trees API, must give exactly this digest
# (sha256 of the "<blob> <path>" lines, sorted by path). A branch can be renamed, recreated or pushed to; a commit's
# blobs cannot. .github/tests/staging-backup-proof-090.py recomputes the digest from the tree under test, so any change to
# these files fails CI until this constant is changed in the same reviewed change. 19 Dec: f289c54f (storage-api pin
# v1.112.1 after backup #41; before, d487e80c). 28 Dec (fix/backup-shared-snapshot, NOT yet approved): 2178b12e, 29 Dec 412f5878
# (the data dump and the source's checks read one snapshot; two new files). Until approved and on int, int keeps f289c54f.
IMPLEMENTATION_FILES = ['.github/certs/supabase-ca.crt', '.github/scripts/backup-restore-precheck.py', '.github/scripts/backup-snapshot-dump.sh', '.github/scripts/backup-target.py', '.github/scripts/db-security-detail.sql', '.github/scripts/db-security-restore.sql', '.github/scripts/db-snapshot.sql', '.github/scripts/live-ca-check.sh', '.github/scripts/supabase-cli-3.2.0-dump-data.sh', '.github/workflows/db-backup.yml']
IMPLEMENTATION_DIGEST = "412f58786f9f52794a01186358b1c1ff1b50969527446342d6f5c4c09286e2a0"
KEEP_BRANCHES = {"int/pilot-26nov-staging", "ops/080-staging-preflight", "ops/staging-backup-keep", "main"}


def fail(msg: str) -> None:
    print(f"::error::Verified staging backup: {msg} Nothing was applied.")
    sys.exit(1)


def decide_c090(logs: str, run_id) -> str:
    """The 0.9.0 additions (BACKUP_PURPOSE=c090): which database, restored and compared, encrypted whole, at which stage."""
    targets = TARGET.findall(logs)
    if len(targets) != 1:
        fail(f"run {run_id} has {len(targets)} 'Backing up: …' lines; exactly one, for the staging project, is required.")
    source, ref = targets[0]
    if source != "staging" or ref != STAGING_REF:
        fail(f"run {run_id} backed up {source} (project {ref}), not staging (project {STAGING_REF}).")
    kept_at = KEPT.search(logs).start()
    verified = [m.start() for m in VERIFIED.finditer(logs)]
    if len(verified) != 1 or verified[0] > kept_at:
        fail(f"run {run_id} does not show exactly one 'RESTORE VERIFIED' line before its Kept line: the copy was not proved restorable.")
    enc = list(ENCRYPTED.finditer(logs))
    if len(enc) != 1 or enc[0].start() > kept_at:
        fail(f"run {run_id} does not show exactly one encryption check before its Kept line.")
    missing = [f for f in ("roles.sql", "schema.sql", "data.sql", "security.sql", "counts.txt") if f"backup/{f}" not in enc[0].group(1)]
    if missing:
        fail(f"run {run_id}'s encrypted file is not shown to hold {', '.join(missing)}.")
    stages = STAGE.findall(logs)
    if len(stages) != 1:
        fail(f"run {run_id} has {len(stages)} 'source stage:' lines; exactly one is required (a backup taken with the reviewed db-backup.yml of 14 Dec or later).")
    m = STAGE_OK.fullmatch(stages[0].strip())
    if not m:
        fail(f"run {run_id} recorded no readable migration stage ({stages[0].strip()[:60]}).")
    return f"BACKUP_STAGE={m.group(1)}|{m.group(2)}"


def decide_implementation(run: dict, tree: dict) -> str:
    """0136 gate: the run's commit holds exactly the reviewed backup implementation (IMPLEMENTATION_DIGEST)."""
    head = str(run.get("head_sha") or "")
    if not re.fullmatch(r"[0-9a-f]{40}", head):
        fail(f"run {run.get('id')} names no commit (head_sha).")
    if tree.get("sha") != head or tree.get("truncated") is not False:
        fail(f"the file list of run {run.get('id')}'s commit {head[:12]} could not be read whole.")
    blobs = {e.get("path"): e.get("sha") for e in tree.get("tree", []) if e.get("type") == "blob"}
    missing = [p for p in IMPLEMENTATION_FILES if not re.fullmatch(r"[0-9a-f]{40}", str(blobs.get(p) or ""))]
    if missing:
        fail(f"run {run.get('id')}'s commit {head[:12]} lacks {', '.join(missing)}.")
    got = hashlib.sha256("".join(f"{blobs[p]} {p}\n" for p in sorted(IMPLEMENTATION_FILES)).encode()).hexdigest()
    if got != IMPLEMENTATION_DIGEST:
        fail(f"run {run.get('id')} ran a backup implementation that is not the reviewed one (commit {head[:12]}, "
             f"implementation {got[:12]}, reviewed {IMPLEMENTATION_DIGEST[:12]}).")
    return f"BACKUP_IMPLEMENTATION={head} {got}"


def decide(run: dict, logs: str, artifacts: list, want_sha: str, now: datetime.datetime, max_age_h: float, tree: dict | None = None) -> str:
    if not re.fullmatch(r"[0-9a-f]{64}", want_sha or ""):
        fail("backup_sha256 must be the 64-character sha256 from the backup run's Kept line (lower case).")
    if run.get("path") != ".github/workflows/db-backup.yml":
        fail(f"run {run.get('id')} is not the 'Database backup (verified)' workflow.")
    if os.environ.get("BACKUP_PURPOSE") == "c090":
        # bound to the reviewed implementation at the run's own commit (decide_implementation), not to the branch name
        if run.get("event") != "workflow_dispatch":
            fail(f"run {run.get('id')} was not started by hand (event {run.get('event')}).")
    elif run.get("event") != "workflow_dispatch" or run.get("head_branch") not in KEEP_BRANCHES:
        fail(f"run {run.get('id')} was not started by hand from a reviewed branch (event {run.get('event')}, branch {run.get('head_branch')}).")
    if run.get("status") != "completed" or run.get("conclusion") != "success":
        fail(f"run {run.get('id')} did not succeed ({run.get('status')}/{run.get('conclusion')}).")
    created = datetime.datetime.fromisoformat(str(run.get("created_at", "")).replace("Z", "+00:00"))
    age_h = (now - created).total_seconds() / 3600
    if age_h < 0 or age_h > max_age_h:
        fail(f"run {run.get('id')} is {age_h:.1f} h old; at most {max_age_h:g} h is accepted. Take a new backup.")
    if "courtbook-live-" in logs:
        fail(f"run {run.get('id')} mentions a live backup: a live run is never a staging backup.")
    kept = KEPT.findall(logs)
    if len(kept) != 1:
        fail(f"run {run.get('id')} has {len(kept)} 'Kept: courtbook-staging-…' lines; exactly one is required (keep_staging ticked).")
    name, sha = kept[0]
    if sha != want_sha:
        fail(f"the sha256 typed ({want_sha[:12]}…) is not the one run {run.get('id')} kept ({sha[:12]}…).")
    art = [a for a in artifacts if a.get("name") == name]
    if len(art) != 1 or art[0].get("expired"):
        fail(f"run {run.get('id')} no longer holds the artifact {name} (expired or missing).")
    extra = ""
    if os.environ.get("BACKUP_PURPOSE") == "c090":
        extra = "\n" + decide_implementation(run, tree or {}) + "\n" + decide_c090(logs, run.get("id"))
    return (f"verified staging backup: run {run.get('id')} ({age_h:.1f} h ago, branch {run.get('head_branch')}), {name}.tar.gpg, "
            f"sha256 {sha}, artifact kept until {art[0].get('expires_at')}\nBACKUP_CREATED={created.isoformat()}{extra}")


# GitHub answers a job-log request with a redirect to a signed storage address (a different host, which carries its own
# authorization in its query). urllib's redirect handling copies every request header, the GitHub token included, onto
# the redirected request (Python issue 33661); the storage host then rejects that Authorization header with HTTP 401
# (preflight #324, R8). So redirects are never followed by urllib: get() follows them itself, sends the token only to
# the GitHub API, never to the address it is redirected to, never over plain http, and never prints a signed query.
API = (os.environ.get("GITHUB_API_URL") or "https://api.github.com").rstrip("/")
UA = "courtbook-staging-db/1.0"
MAX_REDIRECTS = 3


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # the 3xx reaches get() as an HTTPError, which decides what to send to the new address


_OPENER = urllib.request.build_opener(_NoRedirect)
_LOOPBACK = {"127.0.0.1", "::1", "localhost"}


def _where(url: str) -> str:
    u = urllib.parse.urlsplit(url)
    return f"{u.scheme}://{u.hostname}{u.path}"  # never the query: a signed address's query is a credential


def _redirect_ok(src: str, dst: str) -> bool:
    s, d = urllib.parse.urlsplit(src), urllib.parse.urlsplit(dst)
    if d.username or d.password or not d.hostname:
        return False
    if d.scheme == "https":
        return True
    # plain http only between two loopback addresses (the offline test servers); never from or to the internet
    return d.scheme == "http" and s.scheme == "http" and s.hostname in _LOOPBACK and d.hostname in _LOOPBACK


def get(url: str, token: str, raw: bool = False, what: str = "the GitHub API"):
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json", "User-Agent": UA,
               "X-GitHub-Api-Version": "2022-11-28"}
    hop = 0
    while True:
        try:
            with _OPENER.open(urllib.request.Request(url, headers=headers), timeout=30) as r:
                body = r.read()
            break
        except urllib.error.HTTPError as e:
            code, location = e.code, e.headers.get("Location")
            e.close()
            if code in (301, 302, 303, 307, 308) and location:
                nxt = urllib.parse.urljoin(url, location)
                if hop >= MAX_REDIRECTS:
                    fail(f"{what}: more than {MAX_REDIRECTS} redirects from {_where(url)}.")
                if not _redirect_ok(url, nxt):
                    fail(f"{what}: refused a redirect from {_where(url)} to {_where(nxt)} (not https).")
                hop, url = hop + 1, nxt
                headers = {"User-Agent": UA}  # the signed address authorizes itself; the GitHub token stays with GitHub
                continue
            if hop:
                fail(f"{what}: the signed download address on {urllib.parse.urlsplit(url).hostname} answered HTTP {code}"
                     f" (after GitHub's redirect; the GitHub token was not sent there).")
            if code in (401, 403):
                fail(f"{what}: GitHub refused the workflow token for {_where(url)} (HTTP {code}); the job needs 'actions: read'.")
            fail(f"{what}: {_where(url)} answered HTTP {code}.")
        except (urllib.error.URLError, OSError) as e:
            reason = getattr(e, "reason", e)
            fail(f"{what}: could not reach {urllib.parse.urlsplit(url).hostname} ({type(reason).__name__}).")
    if raw:
        return body.decode("utf-8", "replace")
    try:
        return json.loads(body)
    except ValueError:
        fail(f"{what}: {_where(url)} did not answer with JSON.")


def main() -> None:
    args = sys.argv[1:]
    now = datetime.datetime.now(datetime.timezone.utc)
    max_age = float(os.environ.get("MAX_AGE_HOURS", "12"))
    want = os.environ.get("BACKUP_SHA256", "")
    if "--run-json" in args:
        run = json.load(open(args[args.index("--run-json") + 1]))
        logs = open(args[args.index("--log") + 1]).read()
        artifacts = json.load(open(args[args.index("--artifacts-json") + 1]))
        if "--now" in args:
            now = datetime.datetime.fromisoformat(args[args.index("--now") + 1].replace("Z", "+00:00"))
        tree = json.load(open(args[args.index("--tree-json") + 1])) if "--tree-json" in args else None
    else:
        token, repo = os.environ["GH_TOKEN"], os.environ["REPO"]
        run_id = os.environ.get("BACKUP_RUN_ID", "")
        if not run_id.isdigit():
            fail("backup_run_id must be the number of the staging backup run (from its address).")
        api = f"{API}/repos/{repo}/actions/runs/{run_id}"
        run = get(api, token, what=f"run {run_id}")
        logs = ""
        for job in get(api + "/jobs?per_page=100", token, what=f"run {run_id} jobs").get("jobs", []):
            logs += get(f"{API}/repos/{repo}/actions/jobs/{job['id']}/logs", token, raw=True, what=f"job {job['id']} log")
        logs = "\n".join(re.sub(r"^\S+Z ", "", line) for line in logs.split("\n"))
        artifacts = get(api + "/artifacts?per_page=100", token, what=f"run {run_id} artifacts").get("artifacts", [])
        tree = None
        if os.environ.get("BACKUP_PURPOSE") == "c090" and re.fullmatch(r"[0-9a-f]{40}", str(run.get("head_sha") or "")):
            tree = get(f"{API}/repos/{repo}/git/trees/{run['head_sha']}?recursive=1", token, what=f"run {run_id}'s commit tree")
    print(decide(run, logs, artifacts, want.strip().lower(), now, max_age, tree))


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:  # one line for row R8, never a traceback; no address query, no token (none is in these messages)
        detail = re.sub(r"[?]\S*", "?…", str(e))[:200]
        fail(f"could not be checked ({type(e).__name__}: {detail}).")
