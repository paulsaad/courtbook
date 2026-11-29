#!/usr/bin/env python3
"""Static checks of .github/workflows/live-db.yml, its step map and its backup proof. Never connects to anything.

  python3 .github/tests/live-db-steps.py
"""
import datetime
import json
import pathlib
import re
import subprocess
import sys
import tempfile

import yaml

W = yaml.safe_load(open(".github/workflows/live-db.yml"))
ON = W.get("on", W.get(True))
INPUTS = ON["workflow_dispatch"]["inputs"]
JOBS = W["jobs"]
fails = 0


def check(label, ok):
    global fails
    print(("ok    " if ok else "FAIL  ") + label)
    fails += 0 if ok else 1


def runs(step, action):
    cond = step.get("if")
    if cond is None:
        return True
    c = str(cond).replace("inputs.action", repr(action)).replace("always()", "True")
    c = c.replace("&&", " and ").replace("||", " or ")
    return eval(c, {"__builtins__": {}}, {"True": True})


def names(job, action):
    return [s.get("name") or s.get("uses") for s in JOBS[job]["steps"] if runs(s, action)]


def sh(*args):
    return subprocess.run(args, capture_output=True, text=True)


# --- shape -------------------------------------------------------------------------------------------------------
check("manual only (workflow_dispatch), no other trigger", set(ON) == {"workflow_dispatch"})
check("workflow permissions are {}", W.get("permissions") == {})
check("one run at a time, a waiting run is never cancelled",
      W.get("concurrency") == {"group": "live-db", "cancel-in-progress": False})
check("exactly two jobs: live-guard and live", set(JOBS) == {"live-guard", "live"})
check("live-guard names no environment", "environment" not in JOBS["live-guard"])
check("live waits for live-guard and runs in environment live-db",
      JOBS["live"].get("needs") == "live-guard" and JOBS["live"].get("environment") == "live-db")
check("live reads only LIVE_DB_URL; the guard only checks its presence",
      set(re.findall(r"secrets\.([A-Z0-9_]+)", yaml.safe_dump(JOBS["live"]))) == {"LIVE_DB_URL"}
      and re.findall(r"secrets\.([A-Z0-9_]+)(\s*!=\s*'')?", yaml.safe_dump(JOBS["live-guard"])) == [("LIVE_DB_URL", " != ''")])
check("the live job may only read the repository (contents: read)", JOBS["live"].get("permissions") == {"contents": "read"})

# --- what each action runs ---------------------------------------------------------------------------------------
ACTIONS = INPUTS["action"]["options"]
check("actions are exactly check, preflight, apply, postcheck, worker_check, demo_switch_check",
      ACTIONS == ["check", "preflight", "apply", "postcheck", "worker_check", "demo_switch_check"])
APPLY = "Apply one approved step (apply)"
for a in ACTIONS:
    n = names("live", a)
    check(f"{a}: the target refusal and the read-only connect run first",
          n[1:3] == ["Refuse anything but live", "Connect (read only)"])
    check(f"{a}: runs the apply step only for apply", (APPLY in n) == (a == "apply"))
check("the backup proof runs for apply only",
      [a for a in ACTIONS if "Verified live backup from the last 12 hours (apply only)" in names("live-guard", a)] == ["apply"])
# every psql call outside the apply step must open a read-only session (run-check.sh does so itself)
writable = []
for st in JOBS["live"]["steps"]:
    run = str(st.get("run", ""))
    if st.get("name") == APPLY:
        continue
    exported = 'export PGOPTIONS="-c default_transaction_read_only=on"' in run
    for line in run.split("\n"):
        if re.search(r"\bpsql\b", line) and not exported and "default_transaction_read_only=on" not in line:
            writable.append(f"{st.get('name')}: {line.strip()[:60]}")
check("every psql outside apply opens a read-only session" + (f" (not: {writable})" if writable else ""), not writable)
text = open(".github/workflows/live-db.yml").read()
forbidden = ["seed.sql", "staging_smoke", "staging_cancel", "staging_api", "staging-tester", "web_accept", "rollback/",
             "_down.sql", "insert into", "update public.", "delete from", "app_settings set", "staging_meta.applied (name"]
runs_only = "\n".join(str(s.get("run", "")) for j in JOBS.values() for s in j["steps"]).lower()
check("no demo seed, test suite, tester sign-in, undo, switch or data write in any step",
      not [w for w in forbidden if w in runs_only])

# --- the step map ------------------------------------------------------------------------------------------------
steps = sh("bash", ".github/scripts/live-steps.sh", "--list").stdout.split()
check("step choices are the map's steps, in the same order", INPUTS["step"]["options"] == steps)
applied = []
for st in steps:
    out = sh("bash", ".github/scripts/live-steps.sh", st)
    m = re.search(r"^migrations: (.*)$", out.stdout, re.M)
    if out.returncode or not m:
        check(f"step {st}: resolves", False)
        continue
    applied += [pathlib.Path(f).name[:4] for f in m.group(1).split()]
    for kind in ("preflight", "postcheck"):
        f = re.search(rf"^{kind}: (\S+) (part1|all|status)$", out.stdout, re.M)
        check(f"step {st}: {kind} file exists with a known mode", bool(f) and pathlib.Path(f.group(1)).is_file())
prev_post = "none"
for st in steps:
    out = sh("bash", ".github/scripts/live-steps.sh", st).stdout
    req = re.search(r"^requires: (.*)$", out, re.M)
    check(f"step {st}: requires the previous step's postcheck ({prev_post.split('/')[-1]})", bool(req) and req.group(1) == prev_post)
    prev_post = re.search(r"^postcheck: (.*)$", out, re.M).group(1)
apply_run = str(next(s["run"] for s in JOBS["live"]["steps"] if s.get("name") == APPLY))
check("apply runs the previous step's postcheck, then the preflight, then the migrations",
      apply_run.index("$req") < apply_run.index('"$pre"') < apply_run.index("psql \"$DB\" -X -v ON_ERROR_STOP=1 -q -1"))
want = [f"{n:04d}" for n in list(range(78, 94)) + [99, 100, 101]]
check("the steps apply 0078–0093 and 0099–0101, each exactly once, in number order", applied == want)
check("no step applies a payment migration (0094–0098)", not [n for n in applied if "0094" <= n <= "0098"])
check("an unknown step (0094) is refused", sh("bash", ".github/scripts/live-steps.sh", "0094").returncode != 0)
check("the live launch-1 checks are exactly the generated ones", sh("python3", ".github/scripts/make-live-checks.py", "--check").returncode == 0)
for f in ("launch1_preflight_live.sql", "launch1_postcheck_live.sql"):
    t = (pathlib.Path("supabase/live") / f).read_text()
    check(f"{f}: refuses the staging database and reads no staging record",
          "to_regclass('staging_meta.applied') is null" in t and "from staging_meta" not in t)

# --- the backup proof --------------------------------------------------------------------------------------------
SHA = "a" * 64
NOW = "2026-12-01T12:00:00Z"
GOOD = {"id": 1, "path": ".github/workflows/db-backup.yml", "event": "workflow_dispatch", "head_branch": "main",
        "status": "completed", "conclusion": "success", "created_at": "2026-12-01T08:00:00Z"}
KEPT = f"Kept: courtbook-live-20261201-0805.tar.gpg  sha256 {SHA}\n"


def proof(run, log, sha=SHA, now=NOW):
    with tempfile.TemporaryDirectory() as d:
        rj, lg = pathlib.Path(d, "run.json"), pathlib.Path(d, "log.txt")
        rj.write_text(json.dumps(run)); lg.write_text(log)
        r = subprocess.run(["python3", "-I", ".github/scripts/live-backup-proof.py", "--run-json", str(rj), "--log", str(lg),
                            "--now", now], capture_output=True, text=True, env={"BACKUP_SHA256": sha, "PATH": "/usr/bin:/bin"})
        return r.returncode, r.stdout + r.stderr


cases = [
    ("a kept live backup, 4 h old, matching sha", GOOD, KEPT, SHA, NOW, 0, "verified live backup"),
    ("another workflow", {**GOOD, "path": ".github/workflows/staging-db.yml"}, KEPT, SHA, NOW, 1, "not the 'Database backup"),
    ("started from another branch", {**GOOD, "head_branch": "db-backup-staging"}, KEPT, SHA, NOW, 1, "on main"),
    ("started by a push", {**GOOD, "event": "push"}, KEPT, SHA, NOW, 1, "by hand"),
    ("failed run", {**GOOD, "conclusion": "failure"}, KEPT, SHA, NOW, 1, "did not succeed"),
    ("still running", {**GOOD, "status": "in_progress", "conclusion": None}, KEPT, SHA, NOW, 1, "did not succeed"),
    ("13 h old", GOOD, KEPT, SHA, "2026-12-01T21:00:01Z", 1, "at most 12 h"),
    ("created in the future", GOOD, KEPT, SHA, "2026-12-01T07:00:00Z", 1, "h old"),
    ("a staging rehearsal (nothing kept)", GOOD, "encrypted file opens\n", SHA, NOW, 1, "exactly one is required"),
    ("a staging backup's Kept line", GOOD, KEPT.replace("courtbook-live-", "courtbook-staging-"), SHA, NOW, 1, "exactly one"),
    ("two Kept lines", GOOD, KEPT + KEPT, SHA, NOW, 1, "exactly one"),
    ("sha typed does not match", GOOD, KEPT, "b" * 64, NOW, 1, "is not the one"),
    ("sha not 64 hex characters", GOOD, KEPT, SHA[:40], NOW, 1, "64-character"),
    ("empty sha", GOOD, KEPT, "", NOW, 1, "64-character"),
]
for label, run, log, sha, now, rc, text in cases:
    got_rc, out = proof(run, log, sha, now)
    check(f"backup proof: {label}", got_rc == rc and text in out)

print(f"{'PASS' if fails == 0 else 'FAILED'}: {fails} failure(s)")
sys.exit(1 if fails else 0)
