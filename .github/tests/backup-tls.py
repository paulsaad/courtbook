#!/usr/bin/env python3
"""Static checks of the database backup's source connection (db-backup.yml + backup-target.py). Connects to nothing.

  python3 .github/tests/backup-tls.py
"""
import re
import subprocess
import sys

import yaml

W = yaml.safe_load(open(".github/workflows/db-backup.yml"))
STEPS = W["jobs"]["backup"]["steps"]
BY = {s.get("name"): s for s in STEPS}
fails = 0


def check(label, ok):
    global fails
    print(("ok    " if ok else "FAIL  ") + label)
    fails += 0 if ok else 1


ROOT = "${{ github.workspace }}/.github/certs/supabase-ca.crt"
SOURCE_STEPS = ["Dump roles, schema and data (Supabase CLI)", "Counts and fingerprints on the source (read only)"]
PRECHECK = "Restore precheck (every table and column the data dump writes exists locally)"
LOCAL_STEPS = ["Start a throwaway local Supabase (Postgres 17)", PRECHECK, "Restore the dump into it (Supabase's restore steps)",
               "Compare the restored copy with the source"]
names = [s.get("name") for s in STEPS]

# --- where the source is reached, the server is verified; the local restore is left alone ------------------------
for n in SOURCE_STEPS:
    env = BY[n].get("env") or {}
    check(f"{n}: PGSSLMODE=verify-full and the reviewed CA as root", env.get("PGSSLMODE") == "verify-full" and env.get("PGSSLROOTCERT") == ROOT)
for n in LOCAL_STEPS:
    env = BY[n].get("env") or {}
    check(f"{n}: no TLS override (local throwaway database)", "PGSSLMODE" not in env and "PGSSLROOTCERT" not in env)
check("no job-level TLS setting (it would also hit the local restore)", not any(k.startswith("PGSSL") for k in (W["jobs"]["backup"].get("env") or {})))
reach = [s.get("name") for s in STEPS if re.search(r'supabase db dump|psql "\$DB_URL"', str(s.get("run", "")))]
check("every step that reaches the source (dump or psql on DB_URL) has the TLS settings", reach == SOURCE_STEPS)
check("the target check (backup-target.py) and the CA check run before the first dump",
      "backup-target.py" in str(BY["Which database (refuses a mismatch)"]["run"])
      and names.index("Reviewed Supabase CA certificate (the source's server is verified against it)") < names.index(SOURCE_STEPS[0]))
check("the CA check uses the pinned file and fingerprint (no override)",
      BY["Reviewed Supabase CA certificate (the source's server is verified against it)"].get("run") == "bash .github/scripts/live-ca-check.sh"
      and not BY["Reviewed Supabase CA certificate (the source's server is verified against it)"].get("env"))
check("the counts step stops unless psql reports an SSL connection", "not encrypted and verified" in str(BY[SOURCE_STEPS[1]]["run"]))
check("the old ref-only check is gone", "sed -nE 's#^postgres(ql)?://postgres" not in str(BY["Which database (refuses a mismatch)"]["run"]))
check("the live backup still runs only by hand on main", "[ \"$GITHUB_EVENT_NAME\" = workflow_dispatch ] && [ \"$GITHUB_REF_NAME\" = main ]"
      in str(BY["Which database (refuses a mismatch)"]["run"]))

# --- the live host is the one live-db.yml expects ------------------------------------------------------------------
lt = open(".github/scripts/live-target.py").read()
bt = open(".github/scripts/backup-target.py").read()
live_host = re.search(r'^LIVE_POOLER_HOST = "([^"]+)"', lt, re.M).group(1)
check("backup-target.py's live host equals live-target.py's LIVE_POOLER_HOST",
      re.search(r'"live": "([^"]+)", "staging"', bt.split("POOLER_HOSTS")[1]).group(1) == live_host)

# --- the target rules, both sources --------------------------------------------------------------------------------
PW = "Sup3r-Secret_pw"
HOSTS = {"live": "aws-1-eu-central-1.pooler.supabase.com", "staging": "aws-0-eu-central-1.pooler.supabase.com"}
REF = {"live": "lgujfbwunokobjxlvpuf", "staging": "pwznauyioqykdwodwpvx"}
check("the pooler hosts are the dashboards' (live aws-1, staging aws-0; confirmed 30 Nov 2026)",
      'POOLER_HOSTS = {"live": "aws-1-eu-central-1.pooler.supabase.com", "staging": "aws-0-eu-central-1.pooler.supabase.com"}' in bt)


def base(src):
    return f"postgresql://postgres.{REF[src]}:{PW}@{HOSTS[src]}:5432/postgres"


def target(src, url):
    r = subprocess.run(["python3", "-I", ".github/scripts/backup-target.py"], capture_output=True, text=True,
                       env={"SOURCE": src, "URL": url, "PATH": "/usr/bin:/bin"})
    return r.returncode, r.stdout + r.stderr


for src in ("live", "staging"):
    b = base(src)
    other = "staging" if src == "live" else "live"
    HOST = HOSTS[src]
    cases = [
        ("its Session pooler string", b, 0, "certificate and host name verified"),
        ("with sslmode=verify-full", b + "?sslmode=verify-full", 0, "verified"),
        ("right ref, the other project's pooler host", b.replace(HOST, HOSTS[other]), 1, "Session pooler host"),
        ("right ref, same pooler in another region", b.replace(HOST, HOST.replace("eu-central-1", "us-east-1")), 1, "Session pooler host"),
        ("right ref, attacker host", b.replace(HOST, "pooler.supabase.com.evil.example"), 1, "Session pooler host"),
        ("right ref, IP address", b.replace(HOST, "203.0.113.7"), 1, "Session pooler host"),
        ("direct host", f"postgresql://postgres:{PW}@db.{REF[src]}.supabase.co:5432/postgres", 1, "Direct connection"),
        ("two hosts", b.replace(HOST, HOST + ",evil.example"), 1, "more than one host"),
        ("host= override", b + "?host=evil.example", 1, "parameters other than sslmode"),
        ("sslrootcert= override", b + "?sslmode=verify-full&sslrootcert=/tmp/x.crt", 1, "parameters other than sslmode"),
        ("sslmode=require", b + "?sslmode=require", 1, "must be verify-full"),
        ("sslmode=verify-ca", b + "?sslmode=verify-ca", 1, "must be verify-full"),
        ("sslmode=disable", b + "?sslmode=disable", 1, "must be verify-full"),
        ("transaction pooler port", b.replace(":5432", ":6543"), 1, "port 5432"),
        ("the other project's string", base(other), 1, "other project's ref"),
        ("another database", b[: -len("/postgres")] + "/other", 1, "database name is not postgres"),
        ("placeholder password", b.replace(PW, "[YOUR-PASSWORD]"), 1, "placeholder"),
        ("an encoded line break in the password", b.replace(PW, PW + "%0A"), 1, "control character"),
        ("not set", "", 1, "is not set"),
    ]
    for label, url, rc, text in cases:
        got_rc, out = target(src, url)
        check(f"{src}: {label}", got_rc == rc and text in out and PW not in out)
check("an unknown source is refused", target("prod", base("live"))[0] != 0)

# --- a staging rehearsal never keeps a backup, whatever secrets exist ----------------------------------------------
import os, pathlib, tempfile
enc = BY["Encrypt and keep (only after a verified restore)"]
up = next(s for s in STEPS if str(s.get("uses", "")).startswith("actions/upload-artifact"))
check("the passphrase reaches the encrypt step only for a live run",
      enc["env"]["PASS"] == "${{ (github.event_name == 'workflow_dispatch' && inputs.source == 'live') && secrets.BACKUP_PASSPHRASE || '' }}")
check("the upload runs only for a kept live backup or a kept staging backup (keep_staging)",
      str(up.get("if")) == "env.KEEP == 'yes' && (env.SOURCE == 'live' || env.KEEP_STAGING == 'yes')")
# 13 Dec (prepared, inactive): the daily scheduled STAGING backup is kept too (encrypted with the staging passphrase);
# a scheduled run is staging by construction (SOURCE is live only for a hand-started run with source live) and runs
# only when the repository variable DAILY_STAGING_BACKUP is 'on' (job gate, checked below)
STAGING_KEEP = "${{ ((github.event_name == 'workflow_dispatch' && inputs.source == 'staging' && inputs.keep_staging) || github.event_name == 'schedule') && secrets.STAGING_BACKUP_PASSPHRASE || '' }}"
check("KEEP_STAGING is yes only for a hand-started staging run with keep_staging ticked, or the gated daily staging run",
      W["jobs"]["backup"]["env"]["KEEP_STAGING"] == "${{ ((github.event_name == 'workflow_dispatch' && inputs.source == 'staging' && inputs.keep_staging) || github.event_name == 'schedule') && 'yes' || 'no' }}")
check("SOURCE is live only for a hand-started run with source live (a scheduled run is staging)",
      W["jobs"]["backup"]["env"]["SOURCE"] == "${{ (github.event_name == 'workflow_dispatch' && inputs.source == 'live') && 'live' || 'staging' }}")
check("a scheduled run passes the gate only with the repository variable DAILY_STAGING_BACKUP = 'on'",
      W["jobs"]["backup"].get("if") == "github.event_name != 'schedule' || vars.DAILY_STAGING_BACKUP == 'on'")
check("no schedule is active in this file (the daily backup is prepared, not active)",
      "schedule" not in (W.get(True) or W.get("on")))
check("the workflow token is read-only by default (permissions: contents: read at the top; only the alert job widens it, to issues: write)",
      W.get("permissions") == {"contents": "read"} and all(j.get("permissions") in (None, {"issues": "write"}) for j in W["jobs"].values())
      and W["jobs"]["backup"].get("permissions") is None)
check("the failure alert runs only for a failed scheduled run, with issues: write and no secret",
      W["jobs"].get("alert", {}).get("if") == "failure() && github.event_name == 'schedule'"
      and W["jobs"]["alert"].get("permissions") == {"issues": "write"} and "secrets." not in yaml.safe_dump(W["jobs"]["alert"]))
check("keep_staging is a boolean input, off by default",
      (W.get(True) or W.get("on"))["workflow_dispatch"]["inputs"]["keep_staging"] == {**(W.get(True) or W.get("on"))["workflow_dispatch"]["inputs"]["keep_staging"], "type": "boolean", "default": False})
check("STAGING_BACKUP_PASSPHRASE: read by exactly the target check and the encrypt step, both through the staging-keep expression",
      [s.get("name") for s in STEPS if "STAGING_BACKUP_PASSPHRASE" in yaml.safe_dump(s)] ==
      ["Which database (refuses a mismatch)", "Encrypt and keep (only after a verified restore)"]
      and BY["Which database (refuses a mismatch)"]["env"]["SPASS"] == STAGING_KEEP and enc["env"]["SPASS"] == STAGING_KEEP
      and yaml.safe_dump(W).count("secrets.STAGING_BACKUP_PASSPHRASE") == 2)
check("the job's environment is still staging-backup for every staging run (the staging passphrase lives there only)",
      W["jobs"]["backup"]["environment"] == "${{ (github.event_name == 'workflow_dispatch' && inputs.source == 'live') && 'live-backup' || 'staging-backup' }}")
LIVE_ONLY = "${{ (github.event_name == 'workflow_dispatch' && inputs.source == 'live') && secrets.BACKUP_PASSPHRASE || '' }}"
check("the passphrase reaches the target check only for a live run (a staging run never receives it)",
      BY["Which database (refuses a mismatch)"]["env"]["PASS"] == LIVE_ONLY)
check("only those two steps read BACKUP_PASSPHRASE, both through the live-only expression",
      [s.get("name") for s in STEPS if "BACKUP_PASSPHRASE" in yaml.safe_dump(s)] ==
      ["Which database (refuses a mismatch)", "Encrypt and keep (only after a verified restore)"]
      and yaml.safe_dump(W).count("secrets.BACKUP_PASSPHRASE") == 2)

# --- the restore precheck and the local Auth version -----------------------------------------------------------------
pre = BY[PRECHECK]
check("the precheck runs after the local start and before the restore",
      names.index(LOCAL_STEPS[0]) < names.index(PRECHECK) < names.index("Restore the dump into it (Supabase's restore steps)"))
check("the precheck reads only the local database and the backup folder (no env, no secret)",
      not pre.get("env") and "secrets." not in yaml.safe_dump(pre) and "DB_URL" not in pre["run"]
      and pre["run"] == 'python3 -I .github/scripts/backup-restore-precheck.py /tmp/backup '
                        '"postgresql://postgres:postgres@127.0.0.1:54322/postgres" /tmp/source-versions.txt')
start = str(BY[LOCAL_STEPS[0]]["run"])
check("the local Storage is pinned to the version whose ledger matches the hosted one (rehearsal #16)",
      'echo "v1.97.2" > supabase/.temp/storage-version' in str(BY[LOCAL_STEPS[0]]["run"])
      and str(BY[LOCAL_STEPS[0]]["run"]).index("storage-version") < str(BY[LOCAL_STEPS[0]]["run"]).index("supabase start"))
check("the source's ledger sizes are recorded too (rows of auth.schema_migrations and storage.migrations)",
      "storage.migrations rows|" in str(BY[SOURCE_STEPS[1]]["run"]) and "auth.schema_migrations rows|" in str(BY[SOURCE_STEPS[1]]["run"]))
check("the local Auth is pinned to the hosted version before the local start",
      'echo "v2.199.0" > supabase/.temp/gotrue-version' in start
      and start.index("gotrue-version") < start.index("supabase start") and start.index("supabase init") < start.index("gotrue-version"))
counts = str(BY[SOURCE_STEPS[1]]["run"])
check("the source versions are read in the counts step (verified TLS, read only) and never fail the backup",
      "/tmp/source-versions.txt" in counts and "default_transaction_read_only=on" in counts.split("ver()")[1].split("\n")[0]
      and "|| echo unreadable" in counts)
check("the source versions file is removed at the end",
      "/tmp/source-versions.txt" in str(BY["Remove everything unencrypted from the runner"]["run"]))


def run_encrypt(source, passphrase, keep_staging="no", spass=""):
    """The encrypt step's own script, with /tmp moved to a scratch folder; returns (rc, output, KEEP, files left)."""
    with tempfile.TemporaryDirectory() as d:
        script = str(enc["run"]).replace("/tmp", d)   # every /tmp path, including "tar -C /tmp"
        os.makedirs(d + "/backup")
        for f in ("roles.sql", "schema.sql", "data.sql", "security.sql"):
            pathlib.Path(d, "backup", f).write_text("-- rehearsal\n")
        pathlib.Path(d, "source.txt").write_text("rows x|1\n")
        envf = pathlib.Path(d, "env"); envf.write_text(""); summ = pathlib.Path(d, "summary"); summ.write_text("")
        r = subprocess.run(["bash", "-e", "-c", script], capture_output=True, text=True, cwd=d,
                           env={"PATH": "/usr/bin:/bin", "SOURCE": source, "PASS": passphrase, "HOME": d,
                                "KEEP_STAGING": keep_staging, "SPASS": spass,
                                "GITHUB_ENV": str(envf), "GITHUB_STEP_SUMMARY": str(summ)})
        keep = re.search(r"^KEEP=(\w+)$", envf.read_text(), re.M)
        left = sorted(p.name for p in pathlib.Path(d).glob("*.tar.gpg"))
        return r.returncode, r.stdout + r.stderr, keep.group(1) if keep else None, left


rc, out, keep, left = run_encrypt("staging", "a-passphrase-that-must-be-ignored")
check("staging with a passphrase present: encrypted and checked with a throwaway key, KEEP=no, no file, no Kept line",
      rc == 0 and keep == "no" and not left and "Kept:" not in out and "nothing kept" in out)
rc, out, keep, left = run_encrypt("staging", "")
check("staging without a passphrase: the same", rc == 0 and keep == "no" and not left and "Kept:" not in out)
rc, out, keep, left = run_encrypt("live", "")
check("live without a passphrase: refused, nothing kept", rc != 0 and "never kept unencrypted" in out and not left)
rc, out, keep, left = run_encrypt("live", "test-passphrase-123")
check("live with a passphrase: KEEP=yes, one Kept courtbook-live line", rc == 0 and keep == "yes" and len(left) == 1
      and re.search(r"Kept: courtbook-live-\d{8}-\d{4}\.tar\.gpg  sha256 [0-9a-f]{64}", out) is not None)

# --- a kept staging backup (keep_staging, 4 Dec) ---------------------------------------------------------------------
GOOD = "s" * 40
rc, out, keep, left = run_encrypt("staging", "", "yes", GOOD)
check("staging, keep_staging, a 40-character staging passphrase: KEEP=yes, one Kept courtbook-staging line with sha256",
      rc == 0 and keep == "yes" and len(left) == 1 and left[0].startswith("courtbook-staging-")
      and re.search(r"Kept: courtbook-staging-\d{8}-\d{4}\.tar\.gpg  sha256 [0-9a-f]{64}", out) is not None)
rc, out, keep, left = run_encrypt("staging", "", "yes", "")
check("staging, keep_staging, no staging passphrase: refused, nothing kept (never a throwaway key, never unencrypted)",
      rc != 0 and "never kept with a weak or throwaway key" in out and not left and keep is None)
rc, out, keep, left = run_encrypt("staging", "", "yes", "s" * 31)
check("staging, keep_staging, a 31-character passphrase: refused, nothing kept", rc != 0 and not left and keep is None)
rc, out, keep, left = run_encrypt("staging", "live-passphrase-must-not-be-used-here-xx", "yes", "")
check("staging, keep_staging, only a (live) PASS present: refused; the live passphrase is never used for staging",
      rc != 0 and not left and keep is None)
rc, out, keep, left = run_encrypt("staging", "", "no", GOOD)
check("staging, keep_staging off, a staging passphrase present: rehearsal only, nothing kept",
      rc == 0 and keep == "no" and not left and "nothing kept" in out)
rc, out, keep, left = run_encrypt("live", "test-passphrase-123", "no", GOOD)
check("live with a staging passphrase also present: kept with the live path only (courtbook-live)",
      rc == 0 and keep == "yes" and len(left) == 1 and left[0].startswith("courtbook-live-"))
# the target check refuses a kept staging run without a strong passphrase BEFORE anything is dumped
tgt = str(BY["Which database (refuses a mismatch)"]["run"]).split("\n")
head = "\n".join(tgt[:tgt.index("fi") + 1])   # the guard block: from its first line to its closing fi
def run_target_head(keep_staging, spass, source="staging"):
    r = subprocess.run(["bash", "-e", "-c", head], capture_output=True, text=True,
                       env={"PATH": "/usr/bin:/bin", "SOURCE": source, "KEEP_STAGING": keep_staging, "SPASS": spass})
    return r.returncode, r.stdout + r.stderr
check("the target check opens with the keep_staging guard", head.lstrip().startswith('if [ "$KEEP_STAGING" = yes ]; then'))
rc, out = run_target_head("yes", "")
check("target check: keep_staging without a staging passphrase stops before any dump", rc != 0 and "Nothing done" in out)
rc, out = run_target_head("yes", GOOD)
check("target check: keep_staging with a strong staging passphrase passes the guard", rc == 0)
rc, out = run_target_head("yes", GOOD, "live")
check("target check: keep_staging on a live run is refused", rc != 0)
rc, out = run_target_head("no", "")
check("target check: no keep_staging, nothing required", rc == 0)

print(f"{'PASS' if fails == 0 else 'FAILED'}: {fails} failure(s)")
sys.exit(1 if fails else 0)
