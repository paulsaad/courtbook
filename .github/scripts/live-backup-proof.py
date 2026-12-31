#!/usr/bin/env python3
"""Before any live migration: proof that a verified live backup was kept recently. Reads GitHub only (no database).

The run named by BACKUP_RUN_ID must be, in this repository:
  - the "Database backup (verified)" workflow (.github/workflows/db-backup.yml), started by hand (workflow_dispatch)
    on main, completed with success, created at most MAX_AGE_HOURS (default 12) ago;
  - and its log must hold exactly one "Kept: courtbook-live-<date>.tar.gpg  sha256 <64 hex>" line (printed only for a
    live backup that was restored, compared and encrypted), whose sha256 equals BACKUP_SHA256 — the value Paul
    checked against his two downloaded copies (docs/m3/16-live-backup.md, B9 rule).
Prints what it checked, never a secret. Exit 1 with one reason otherwise.

Workflow use: GH_TOKEN, REPO, BACKUP_RUN_ID, BACKUP_SHA256 from the environment.
Test use:     --run-json <file> --log <file> [--now <ISO time>]   (no network)
"""
import datetime
import json
import os
import re
import sys
import urllib.request

KEPT = re.compile(r"Kept: (courtbook-live-\d{8}-\d{4}\.tar\.gpg)\s+sha256 ([0-9a-f]{64})\s*$", re.M)


def fail(msg: str) -> None:
    print(f"::error::Verified live backup: {msg} Nothing was applied.")
    sys.exit(1)


def decide(run: dict, logs: str, want_sha: str, now: datetime.datetime, max_age_h: float) -> str:
    if not re.fullmatch(r"[0-9a-f]{64}", want_sha or ""):
        fail("backup_sha256 must be the 64-character sha256 from the backup run's Kept line (lower case).")
    if run.get("path") != ".github/workflows/db-backup.yml":
        fail(f"run {run.get('id')} is not the 'Database backup (verified)' workflow.")
    if run.get("event") != "workflow_dispatch" or run.get("head_branch") != "main":
        fail(f"run {run.get('id')} was not started by hand on main (event {run.get('event')}, branch {run.get('head_branch')}).")
    if run.get("status") != "completed" or run.get("conclusion") != "success":
        fail(f"run {run.get('id')} did not succeed ({run.get('status')}/{run.get('conclusion')}).")
    created = datetime.datetime.fromisoformat(str(run.get("created_at", "")).replace("Z", "+00:00"))
    age_h = (now - created).total_seconds() / 3600
    if age_h < 0 or age_h > max_age_h:
        fail(f"run {run.get('id')} is {age_h:.1f} h old; at most {max_age_h:g} h is accepted. Take a new backup.")
    kept = KEPT.findall(logs)
    if len(kept) != 1:
        fail(f"run {run.get('id')} has {len(kept)} 'Kept: courtbook-live-…' lines; exactly one is required (a live backup that was kept).")
    name, sha = kept[0]
    if sha != want_sha:
        fail(f"the sha256 typed ({want_sha[:12]}…) is not the one run {run.get('id')} kept ({sha[:12]}…).")
    return f"verified live backup: run {run.get('id')} ({age_h:.1f} h ago), {name}, sha256 {sha}"


def get(url: str, token: str, raw: bool = False):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                                               "User-Agent": "courtbook-live-db/1.0", "X-GitHub-Api-Version": "2022-11-28"})
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read()
    return body.decode("utf-8", "replace") if raw else json.loads(body)


def main() -> None:
    args = sys.argv[1:]
    now = datetime.datetime.now(datetime.timezone.utc)
    max_age = float(os.environ.get("MAX_AGE_HOURS", "12"))
    if "--run-json" in args:
        run = json.load(open(args[args.index("--run-json") + 1]))
        logs = open(args[args.index("--log") + 1]).read()
        if "--now" in args:
            now = datetime.datetime.fromisoformat(args[args.index("--now") + 1].replace("Z", "+00:00"))
        want = os.environ.get("BACKUP_SHA256", "")
    else:
        token, repo = os.environ["GH_TOKEN"], os.environ["REPO"]
        run_id, want = os.environ.get("BACKUP_RUN_ID", ""), os.environ.get("BACKUP_SHA256", "")
        if not run_id.isdigit():
            fail("backup_run_id must be the number of the backup run (from its address).")
        api = f"https://api.github.com/repos/{repo}/actions/runs/{run_id}"
        run = get(api, token)
        logs = ""
        for job in get(api + "/jobs?per_page=100", token).get("jobs", []):
            logs += get(f"https://api.github.com/repos/{repo}/actions/jobs/{job['id']}/logs", token, raw=True)
        # the runner prefixes every log line with a timestamp
        logs = "\n".join(re.sub(r"^\S+Z ", "", line) for line in logs.split("\n"))
    print(decide(run, logs, want.strip().lower(), now, max_age))


if __name__ == "__main__":
    main()
