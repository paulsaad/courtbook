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

Workflow use: GH_TOKEN, REPO, BACKUP_RUN_ID, BACKUP_SHA256 from the environment.
Test use:     --run-json <file> --log <file> --artifacts-json <file> [--now <ISO time>]   (no network)
"""
import datetime
import json
import os
import re
import sys
import urllib.request

KEPT = re.compile(r"Kept: (courtbook-staging-\d{8}-\d{4})\.tar\.gpg\s+sha256 ([0-9a-f]{64})\s*$", re.M)
KEEP_BRANCHES = {"int/pilot-26nov-staging", "ops/080-staging-preflight", "ops/staging-backup-keep", "main"}


def fail(msg: str) -> None:
    print(f"::error::Verified staging backup: {msg} Nothing was applied.")
    sys.exit(1)


def decide(run: dict, logs: str, artifacts: list, want_sha: str, now: datetime.datetime, max_age_h: float) -> str:
    if not re.fullmatch(r"[0-9a-f]{64}", want_sha or ""):
        fail("backup_sha256 must be the 64-character sha256 from the backup run's Kept line (lower case).")
    if run.get("path") != ".github/workflows/db-backup.yml":
        fail(f"run {run.get('id')} is not the 'Database backup (verified)' workflow.")
    if run.get("event") != "workflow_dispatch" or run.get("head_branch") not in KEEP_BRANCHES:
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
    return (f"verified staging backup: run {run.get('id')} ({age_h:.1f} h ago, branch {run.get('head_branch')}), {name}.tar.gpg, "
            f"sha256 {sha}, artifact kept until {art[0].get('expires_at')}\nBACKUP_CREATED={created.isoformat()}")


def get(url: str, token: str, raw: bool = False):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                                               "User-Agent": "courtbook-staging-db/1.0", "X-GitHub-Api-Version": "2022-11-28"})
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read()
    return body.decode("utf-8", "replace") if raw else json.loads(body)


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
    else:
        token, repo = os.environ["GH_TOKEN"], os.environ["REPO"]
        run_id = os.environ.get("BACKUP_RUN_ID", "")
        if not run_id.isdigit():
            fail("backup_run_id must be the number of the staging backup run (from its address).")
        api = f"https://api.github.com/repos/{repo}/actions/runs/{run_id}"
        run = get(api, token)
        logs = ""
        for job in get(api + "/jobs?per_page=100", token).get("jobs", []):
            logs += get(f"https://api.github.com/repos/{repo}/actions/jobs/{job['id']}/logs", token, raw=True)
        logs = "\n".join(re.sub(r"^\S+Z ", "", line) for line in logs.split("\n"))
        artifacts = get(api + "/artifacts?per_page=100", token).get("artifacts", [])
    print(decide(run, logs, artifacts, want.strip().lower(), now, max_age))


if __name__ == "__main__":
    main()
