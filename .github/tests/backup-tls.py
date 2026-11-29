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
LOCAL_STEPS = ["Start a throwaway local Supabase (Postgres 17)", "Restore the dump into it (Supabase's restore steps)",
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
HOST = "aws-0-eu-central-1.pooler.supabase.com"
REF = {"live": "lgujfbwunokobjxlvpuf", "staging": "pwznauyioqykdwodwpvx"}


def base(src):
    return f"postgresql://postgres.{REF[src]}:{PW}@{HOST}:5432/postgres"


def target(src, url):
    r = subprocess.run(["python3", "-I", ".github/scripts/backup-target.py"], capture_output=True, text=True,
                       env={"SOURCE": src, "URL": url, "PATH": "/usr/bin:/bin"})
    return r.returncode, r.stdout + r.stderr


for src in ("live", "staging"):
    b = base(src)
    other = "staging" if src == "live" else "live"
    cases = [
        ("its Session pooler string", b, 0, "certificate and host name verified"),
        ("with sslmode=verify-full", b + "?sslmode=verify-full", 0, "verified"),
        ("right ref, another pooler host", b.replace(HOST, "aws-1-eu-central-1.pooler.supabase.com"), 1, "Session pooler host"),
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
check("the upload runs only for a kept live backup", str(up.get("if")) == "env.KEEP == 'yes' && env.SOURCE == 'live'")
check("no other step reads BACKUP_PASSPHRASE except the live-only target check",
      [s.get("name") for s in STEPS if "BACKUP_PASSPHRASE" in yaml.safe_dump(s)] ==
      ["Which database (refuses a mismatch)", "Encrypt and keep (only after a verified restore)"])


def run_encrypt(source, passphrase):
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

print(f"{'PASS' if fails == 0 else 'FAILED'}: {fails} failure(s)")
sys.exit(1 if fails else 0)
