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
_byp = [s for s in JOBS["live"]["steps"] if "VERCEL_BYPASS_LIVE" in yaml.safe_dump(s)]
check("the website lock's bypass reaches exactly one step: group F's website check, as BYPASS, next to no database address",
      len(_byp) == 1 and _byp[0].get("name") == "The website serving traffic is the new one (apply F only)"
      and _byp[0]["env"].get("BYPASS") == "${{ secrets.VERCEL_BYPASS_LIVE }}" and "LIVE_DB_URL" not in yaml.safe_dump(_byp[0])
      and "VERCEL_BYPASS_LIVE" not in yaml.safe_dump(JOBS["live"].get("env", {})))
check("live reads only LIVE_DB_URL and that bypass; the guard only checks its presence",
      set(re.findall(r"secrets\.([A-Z0-9_]+)", yaml.safe_dump(JOBS["live"]))) == {"LIVE_DB_URL", "VERCEL_BYPASS_LIVE"}
      and re.findall(r"secrets\.([A-Z0-9_]+)(\s*!=\s*'')?", yaml.safe_dump(JOBS["live-guard"])) == [("LIVE_DB_URL", " != ''")])
check("the live job may only read the repository (contents: read)", JOBS["live"].get("permissions") == {"contents": "read"})

# --- what each action runs ---------------------------------------------------------------------------------------
ACTIONS = INPUTS["action"]["options"]
check("actions are exactly identify, ledger, preflight, apply, stage_attest, worker_check, demo_switch_check",
      ACTIONS == ["identify", "ledger", "preflight", "apply", "stage_attest", "worker_check", "demo_switch_check"])
check("the default action is read only (identify)", INPUTS["action"]["default"] == "identify")
APPLY, LEDGER = "Apply one approved group (apply)", "Start production's list of applied files (ledger)"
PROOF = "Verified live backup from the last 12 hours (ledger, apply)"
def runs_g(step, action, group):
    c = str(step.get("if", "True")).replace("inputs.action", repr(action)).replace("inputs.group", repr(group)).replace("always()", "True")
    c = re.sub(r"steps\.\w+\.\w+(\.\w+)? (==|!=) '[^']*'", "True", c).replace("&&", " and ").replace("||", " or ")
    return eval(c, {"__builtins__": {}}, {"True": True})
runs = lambda step, action: runs_g(step, action, "A-0078-0093")
for a in ACTIONS:
    n = names("live", a)
    check(f"{a}: the target refusal, the CA check and the read-only connect run first",
          n[1:4] == ["Refuse anything but live", "Reviewed Supabase CA certificate", "Connect (read only)"])
    check(f"{a}: writes only in its own step", (APPLY in n) == (a == "apply") and (LEDGER in n) == (a == "ledger"))
    check(f"{a}: ends with production's attestation, kept as this run's artifact", n[-2:] == ["Production attestation (release_meta.applied, read only, whatever happened above)", "Keep the attestation"])
check("the backup proof runs for exactly the two actions that write",
      [a for a in ACTIONS if PROOF in names("live-guard", a)] == ["ledger", "apply"])
att_if = [str(s.get("if")) for s in JOBS["live"]["steps"] if s.get("name", "").startswith("Production attestation")][0]
check("nothing reads an address the first step refused, or before the reviewed CA", "steps.target.outcome == 'success'" in att_if and "steps.ca.outcome == 'success'" in att_if)
groups = sh("bash", ".github/scripts/live-steps.sh", "--list").stdout.split()
SERVED = "The website serving traffic is the new one (apply F only)"
served = [g for g in groups for s in JOBS["live"]["steps"] if s.get("name") == SERVED and runs_g(s, "apply", g)]
order = [s.get("name") for s in JOBS["live"]["steps"]]
check("group F, and only F, first proves that the new website is serving", served == ["F-0126-0135"] and order.index(SERVED) < order.index(APPLY))
# every psql call outside the two writing steps must open a read-only session (the scripts called there do so themselves)
writable = []
for st in JOBS["live"]["steps"]:
    run = str(st.get("run", ""))
    if st.get("name") in (APPLY, LEDGER):
        continue
    exported = 'export PGOPTIONS="-c default_transaction_read_only=on"' in run
    for line in run.split("\n"):
        if re.search(r'\bpsql "\$DB"', line) and not exported and "default_transaction_read_only=on" not in line:
            writable.append(f"{st.get('name')}: {line.strip()[:60]}")
check("every psql outside ledger and apply opens a read-only session" + (f" (not: {writable})" if writable else ""), not writable)
text = open(".github/workflows/live-db.yml").read()
forbidden = ["seed.sql", "staging_smoke", "staging_cancel", "staging_api", "staging-tester", "web_accept", "rollback/", "_down.sql",
             "insert into", "update public.", "delete from", "app_settings set", "staging_meta.applied (name", "secrets.staging", "stage-attest.sh"]
runs_only = "\n".join(str(s.get("run", "")) for j in JOBS.values() for s in j["steps"]).lower()
check("no demo seed, test suite, tester sign-in, undo, direct data write or staging name in any step", not [w for w in forbidden if w in runs_only])

# --- the groups --------------------------------------------------------------------------------------------------
check("group choices are the map's groups, in the same order", INPUTS["group"]["options"] == groups)
applied, sets = [], {}
for g in groups:
    out = sh("bash", ".github/scripts/live-steps.sh", g)
    units = [l.split("|") for l in out.stdout.splitlines()]
    check(f"group {g}: resolves, every unit with a postcheck and every migration with a preflight, in files that exist",
          out.returncode == 0 and units and all(len(u) == 7 and u[0] == "unit" and pathlib.Path(u[5].split()[0]).is_file() and u[5].split()[1] in ("part1", "all", "status")
              and (u[4] == "-" and u[2] == "set" or pathlib.Path(u[4].split()[0]).is_file()) for u in units))
    for u in units:
        if u[2] == "migrate":
            applied += [pathlib.Path(f).name[:4] for f in u[3].split(",")]
        else:
            sets[u[1]] = (g, u[3], units.index(u))
on_disk = sorted(f.name[:4] for f in pathlib.Path("supabase/migrations").glob("[0-9][0-9][0-9][0-9]_*.sql") if f.name[:4] > "0077")
check("every migration after 0077 is applied exactly once, and nothing else", sorted(applied) == on_disk and len(set(applied)) == len(applied))
pos = {n: i for i, n in enumerate(applied)}
check("the payment tables come after 0112 and before 0115", all(pos["0112"] < pos[n] < pos["0115"] for n in ("0105", "0106", "0107", "0108", "0109", "0110", "0114")))
check("apart from that, the order is the numbers' order", [n for n in applied if n not in ("0111", "0112")] == sorted(n for n in applied if n not in ("0111", "0112")))
check("0125 ends group E, 0126 starts group F (the website is switched between them)", applied[pos["0125"] + 1] == "0126" and sh("bash", ".github/scripts/live-steps.sh", "F-0126-0135").stdout.split("|")[1] == "0126")
check("the only four settings: production made exactly 0077 first, demo clubs hidden, photo uploads paused before 0111, the legacy booking route closed before 0136",
      sets == {"set:exact-0077": ("A-0078-0093", "supabase/recovery/production_exact_0077.sql", 0), "set:demo-hidden": ("B-0099-0104", "supabase/recovery/production_demo_hidden.sql", 0), "set:photos-paused": ("C-0111-0112", "supabase/recovery/0111_pause_photo_uploads.sql", 0), "set:legacy-closed": ("G-0136-0149", "supabase/recovery/b080_legacy_switch_close.sql", 0)})
allow = [l.split("|")[1] for g in groups for l in sh("bash", ".github/scripts/live-steps.sh", g).stdout.splitlines() if l.split("|")[6] != "-"]
check("one unit only may leave one named row red (0157, the platform's grant), and 0158 follows it in the same group", allow == ["0157"] and applied[pos["0157"] + 1] == "0158")
auth = {g: sh("bash", ".github/scripts/live-steps.sh", "--authorize", g).stdout.strip() for g in groups}
check("every group has its own phrase, naming it; D names the payment tables, G the closed route",
      len(set(auth.values())) == len(groups) and all(g in p and p.startswith("apply production group ") for g, p in auth.items())
      and "inactive payment tables" in auth["D-0105-0114"] and "legacy booking route" in auth["G-0136-0149"])
staging_text = open(".github/workflows/staging-db.yml").read()
check("no production phrase means anything on staging", not [p for p in auth.values() if p in staging_text] and "start the production ledger" not in staging_text)
guard_run = "\n".join(str(s.get("run", "")) for s in JOBS["live-guard"]["steps"])
apply_run = str(next(s["run"] for s in JOBS["live"]["steps"] if s.get("name") == APPLY))
check("the phrase is checked before Paul is asked, and again right before applying",
      "live-steps.sh --authorize" in guard_run and '[ "$AUTHORIZE" = "$phrase" ]' in guard_run and apply_run.index('[ "$AUTHORIZE" = "$phrase" ]') < apply_run.index("live-apply.sh"))
check("an unknown group is refused", sh("bash", ".github/scripts/live-steps.sh", "K-0179").returncode != 0 and sh("bash", ".github/scripts/live-steps.sh", "--authorize", "K-0179").returncode != 0)
check("the live launch-1 checks are exactly the generated ones", sh("python3", ".github/scripts/make-live-checks.py", "--check").returncode == 0)
for f in ("launch1_preflight_live.sql", "launch1_postcheck_live.sql"):
    t = (pathlib.Path("supabase/live") / f).read_text()
    check(f"{f}: refuses the staging database and reads no staging record",
          "to_regclass('staging_meta.applied') is null" in t and "from staging_meta" not in t)
la = open(".github/scripts/live-apply.sh").read()
check("live-apply writes the list in the migration's own transaction, prepared whole before anything is sent, and never undoes",
      'psql "$db" -X -v ON_ERROR_STOP=1 -q -1 -f "$tx"' in la and "insert into release_meta.applied" in la and "rollback/" not in la and "_down" not in la)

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
