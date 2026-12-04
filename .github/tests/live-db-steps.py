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
    check(f"{a}: the target refusal, the CA check and the read-only connect run first",
          n[1:4] == ["Refuse anything but live", "Reviewed Supabase CA certificate", "Connect (read only)"])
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
        if re.search(r'\bpsql "\$DB"', line) and not exported and "default_transaction_read_only=on" not in line:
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
check("apply checks the step's own phrase again before anything else touches the database",
      apply_run.index('[ "$AUTHORIZE" = "$phrase" ]') < apply_run.index('if [ "$req" != none ]'))
want = [f"{n:04d}" for n in list(range(78, 94)) + list(range(99, 113)) + [114]]
check("the steps apply 0078–0093, 0099–0112 and 0114, each exactly once, in number order (0113 does not exist)", applied == want)
PAY = ["0105", "0106", "0107", "0108", "0109", "0110", "0114"]
def plan(st):
    return sh("bash", ".github/scripts/live-steps.sh", st).stdout
check("the payment steps 0105–0110 come right after 0104, in number order",
      steps[steps.index("0104") + 1: steps.index("0104") + 7] == PAY[:6])
check("0114 is the last step, right after 0112", steps[-2:] == ["0112", "0114"])
for k, st in enumerate(PAY, 1):
    p = plan(st)
    check(f"payment step {st}: exactly one migration, the M12 part-{k} preflight (part 1) and postcheck (all)",
          re.search(rf"^migrations: supabase/migrations/{st}_\S+\.sql$", p, re.M) is not None
          and f"preflight: supabase/live/m12_{k}_{st}_preflight.sql part1" in p
          and f"postcheck: supabase/live/m12_{k}_{st}_postcheck.sql all" in p)
for st in PAY[:3] + ["0108"]:
    pre = pathlib.Path(re.search(r"^preflight: (\S+)", plan(st), re.M).group(1)).read_text()
    check(f"payment step {st}: its preflight (part 1) refuses a configured real provider (real payments stay off)",
          "app.payment_provider" in pre)
check("no payment step can run before its predecessor: 0105 needs 0104's postcheck, 0114 needs 0112's",
      "requires: supabase/live/rebrand_0104_postcheck.sql status" in plan("0105")
      and "requires: supabase/live/apple_0112_postcheck.sql status" in plan("0114")
      and "requires: supabase/live/m12_6_0110_postcheck.sql all" in plan("0111"))
check("0103 (table-privilege hardening) comes right before 0104, with its own read-only preflight and postcheck, and an exact rollback",
      steps[steps.index("0104") - 1] == "0103" and "preflight: supabase/live/privileges_0103_preflight.sql all" in sh("bash", ".github/scripts/live-steps.sh", "0103").stdout
      and "postcheck: supabase/live/privileges_0103_postcheck.sql all" in sh("bash", ".github/scripts/live-steps.sh", "0103").stdout
      and pathlib.Path("supabase/rollback/0103_down.sql").is_file())
check("0102 (chat notices without text) comes right before 0103, with its own read-only preflight and postcheck",
      steps[steps.index("0103") - 1] == "0102" and "preflight: supabase/live/chat_0102_preflight.sql status" in sh("bash", ".github/scripts/live-steps.sh", "0102").stdout
      and "postcheck: supabase/live/chat_0102_postcheck.sql status" in sh("bash", ".github/scripts/live-steps.sh", "0102").stdout)
check("0111 and 0112 come right after the payment steps 0105–0110, each with its own read-only preflight and postcheck",
      steps[steps.index("0110") + 1: steps.index("0110") + 3] == ["0111", "0112"]
      and "preflight: supabase/live/preapproval_0111_preflight.sql status" in sh("bash", ".github/scripts/live-steps.sh", "0111").stdout
      and "postcheck: supabase/live/preapproval_0111_postcheck.sql status" in sh("bash", ".github/scripts/live-steps.sh", "0111").stdout
      and "preflight: supabase/live/apple_0112_preflight.sql status" in sh("bash", ".github/scripts/live-steps.sh", "0112").stdout
      and "postcheck: supabase/live/apple_0112_postcheck.sql status" in sh("bash", ".github/scripts/live-steps.sh", "0112").stdout)
auth = {st: sh("bash", ".github/scripts/live-steps.sh", "--authorize", st).stdout.strip() for st in steps}
check("0105–0112 and 0114 need their own live phrase; every other step needs none",
      auth["0111"] == "apply 0111 photo pre-approval on live" and auth["0112"] == "apply 0112 apple token storage on live"
      and all(auth[p] == f"apply {p} payments on live" for p in PAY)
      and all(v == "none" for k, v in auth.items() if k not in ["0111", "0112"] + PAY))
check("no two steps share a phrase", len({v for v in auth.values() if v != "none"}) == 2 + len(PAY))
check("each step's plan states the same phrase (authorize: line)",
      all(f"authorize: {auth[st]}" in sh("bash", ".github/scripts/live-steps.sh", st).stdout for st in steps))
staging_text = open(".github/workflows/staging-db.yml").read()
check("the staging phrases differ from the live ones (a staging approval never applies anything on live)",
      "apply 0111 photo pre-approval on staging" in staging_text and "apply 0112 apple token storage on staging" in staging_text
      and auth["0111"] not in staging_text and auth["0112"] not in staging_text
      and 'phrase="apply $migm12 payments on staging"' in staging_text
      and not [p for p in PAY if auth[p] in staging_text])
guard_run = "\n".join(str(s.get("run", "")) for s in JOBS["live-guard"]["steps"])
check("the guard (no secret, before Paul's approval) refuses a wrong or missing phrase, and a phrase on any other step",
      "live-steps.sh --authorize" in guard_run and '[ "$AUTHORIZE" = "$phrase" ]' in guard_run and '[ -z "$AUTHORIZE" ]' in guard_run)
check("0105–0112 and 0114: no undo or recovery script is ever run by this workflow",
      "0111_down" not in text and "0112_down" not in text and "recovery/" not in text
      and not [p for p in PAY if f"{p}_down" in text])
check("0102 has no down migration (its undo would restore the chat-text trigger); only a recovery file",
      not pathlib.Path("supabase/rollback/0102_down.sql").exists() and pathlib.Path("supabase/rollback/0102_recovery.sql").is_file()
      and "left(new.body" not in pathlib.Path("supabase/rollback/0102_recovery.sql").read_text())
check("0104 (MatchSlot player texts) comes right before 0105, with its own read-only preflight and postcheck and a text-only undo",
      steps[steps.index("0105") - 1] == "0104" and "preflight: supabase/live/rebrand_0104_preflight.sql status" in sh("bash", ".github/scripts/live-steps.sh", "0104").stdout
      and "postcheck: supabase/live/rebrand_0104_postcheck.sql status" in sh("bash", ".github/scripts/live-steps.sh", "0104").stdout
      and pathlib.Path("supabase/rollback/0104_down.sql").is_file())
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

# --- the live target check (live-target.py): exact host, port, user, database; TLS; no overrides -------------
PW = "Sup3r-Secret_pw"
HOST = "aws-1-eu-central-1.pooler.supabase.com"
BASE = f"postgresql://postgres.lgujfbwunokobjxlvpuf:{PW}@{HOST}:5432/postgres"


def target(url):
    r = subprocess.run(["python3", "-I", ".github/scripts/live-target.py"], capture_output=True, text=True,
                       env={"DB": url, "PATH": "/usr/bin:/bin"})
    return r.returncode, r.stdout + r.stderr


tcases = [
    ("the live Session pooler string", BASE, 0, "verify-full"),
    ("the same with sslmode=verify-full", BASE + "?sslmode=verify-full", 0, "verify-full"),
    ("sslmode=require (encrypts, verifies nothing)", BASE + "?sslmode=require", 1, "must be verify-full"),
    ("sslmode=verify-ca (no host name check)", BASE + "?sslmode=verify-ca", 1, "must be verify-full"),
    ("sslrootcert= in the string (another trust anchor)", BASE + "?sslmode=verify-full&sslrootcert=/tmp/x.crt", 1, "parameters other than sslmode"),
    ("sslrootcert=system", BASE + "?sslrootcert=system", 1, "parameters other than sslmode"),
    ("right project ref, staging's pooler host aws-0", BASE.replace(HOST, "aws-0-eu-central-1.pooler.supabase.com"), 1, "not the live project's Session pooler host"),
    ("right project ref, wrong host (another region)", BASE.replace(HOST, "aws-1-us-east-1.pooler.supabase.com"), 1, "not the live project's Session pooler host"),
    ("right project ref, attacker host", BASE.replace(HOST, "pooler.supabase.com.evil.example"), 1, "not the live project's Session pooler host"),
    ("right project ref, look-alike host", BASE.replace(HOST, "aws-1-eu-central-1.pooler.supabase.co"), 1, "Direct connection"),
    ("right project ref, IP address", BASE.replace(HOST, "203.0.113.7"), 1, "not the live project's Session pooler host"),
    ("direct host", f"postgresql://postgres:{PW}@db.lgujfbwunokobjxlvpuf.supabase.co:5432/postgres", 1, "Direct connection"),
    ("two hosts", BASE.replace(HOST, HOST + ",evil.example"), 1, "more than one host"),
    ("host= override in the parameters", BASE + "?host=evil.example", 1, "parameters other than sslmode"),
    ("hostaddr= override", BASE + "?hostaddr=203.0.113.7", 1, "parameters other than sslmode"),
    ("port= override", BASE + "?port=6543", 1, "parameters other than sslmode"),
    ("sslmode=disable", BASE + "?sslmode=disable", 1, "must be verify-full"),
    ("sslmode=prefer", BASE + "?sslmode=prefer", 1, "must be verify-full"),
    ("sslmode=allow", BASE + "?sslmode=allow", 1, "must be verify-full"),
    ("two sslmode values", BASE + "?sslmode=verify-full&sslmode=disable", 1, "must be verify-full"),
    ("transaction pooler port", BASE.replace(":5432", ":6543"), 1, "Transaction pooler"),
    ("another port", BASE.replace(":5432", ":5433"), 1, "Session pooler port 5432"),
    ("staging project user", BASE.replace("lgujfbwunokobjxlvpuf", "pwznauyioqykdwodwpvx"), 1, "STAGING project ref"),
    ("another project's user", BASE.replace("lgujfbwunokobjxlvpuf", "abcdefghijklmnopqrst"), 1, "user name is not"),
    ("another database", BASE[: -len("/postgres")] + "/other", 1, "database name is not postgres"),
    ("no password", BASE.replace(f":{PW}@", "@"), 1, "no password"),
    ("placeholder password", BASE.replace(PW, "[YOUR-PASSWORD]"), 1, "placeholder"),
    ("a line break", BASE + "\n", 1, "control character"),
    ("an encoded line break in the password", BASE.replace(PW, PW + "%0A"), 1, "control character"),
    ("not set", "", 1, "not set"),
]
for label, url, rc, text in tcases:
    got_rc, out = target(url)
    check(f"live target: {label}", got_rc == rc and text in out and (PW not in out))
live_steps = {st.get("name"): st for st in JOBS["live"]["steps"]}
check("the live job verifies certificate and host name for every psql (PGSSLMODE=verify-full)",
      JOBS["live"]["env"].get("PGSSLMODE") == "verify-full")
check("the trusted root is the committed reviewed CA file, set for the whole job",
      JOBS["live"]["env"].get("PGSSLROOTCERT") == "${{ github.workspace }}/.github/certs/supabase-ca.crt")
names_live = [st.get("name") for st in JOBS["live"]["steps"]]
check("the CA check runs right after the target check and before any connection",
      names_live.index("Reviewed Supabase CA certificate") == names_live.index("Refuse anything but live") + 1
      and names_live.index("Reviewed Supabase CA certificate") < names_live.index("Connect (read only)"))
ca_step = live_steps["Reviewed Supabase CA certificate"]
check("the CA check uses the pinned fingerprint and committed file (no override in the workflow)",
      ca_step.get("run") == "bash .github/scripts/live-ca-check.sh" and not ca_step.get("env"))
check("no step overrides the TLS settings", not [st.get("name") for st in JOBS["live"]["steps"]
      if any(k in (st.get("env") or {}) for k in ("PGSSLMODE", "PGSSLROOTCERT", "PGSSLCERT", "PGHOST", "PGHOSTADDR"))])
r = sh("bash", ".github/scripts/live-ca-check.sh")
check("the live pooler host is the one on the live dashboard (aws-1-eu-central-1, confirmed 30 Nov 2026)",
      'LIVE_POOLER_HOST = "aws-1-eu-central-1.pooler.supabase.com"' in open(".github/scripts/live-target.py").read())
check("the pinned CA is the reviewed Supabase Root 2021 CA (807025ad…6cafa)",
      'PINNED_SHA256="807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa"' in open(".github/scripts/live-ca-check.sh").read()
      and re.search(r"CN ?= ?Supabase Root 2021 CA\b", r.stdout) is not None)   # OpenSSL versions print "CN = " or "CN="
pinned = re.search(r'^PINNED_SHA256="([0-9a-f]*)"', open(".github/scripts/live-ca-check.sh").read(), re.M).group(1)
if pathlib.Path(".github/certs/supabase-ca.crt").exists() or pinned:
    check("the committed CA file matches the pinned fingerprint", r.returncode == 0)
else:
    check("no reviewed CA yet: every live-db run is refused at the CA check (fail closed)",
          r.returncode != 0 and "no reviewed CA fingerprint is pinned yet" in r.stdout)
check("the target check runs first and is live-target.py",
      "python3 -I .github/scripts/live-target.py" in str(live_steps["Refuse anything but live"]["run"])
      and [st.get("name") for st in JOBS["live"]["steps"]][1] == "Refuse anything but live")
check("connect refuses a session psql does not report as SSL", "not encrypted" in str(live_steps["Connect (read only)"]["run"]))

print(f"{'PASS' if fails == 0 else 'FAILED'}: {fails} failure(s)")
sys.exit(1 if fails else 0)
