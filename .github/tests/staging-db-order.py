#!/usr/bin/env python3
"""staging-db.yml, the WHOLE run in the YAML's order and under its own conditions (workflow-run.py), with no database:
every psql the job would start is a recorder that connects to nothing. Proves, for the review of #492/#493 (F1, F2):

  O1 the order: the endpoint gate and the CA gate are the staging job's first two steps; every later step that can
     connect runs only after both succeeded (the Report step, which runs after failures, requires both); the 0136 backup
     step comes before the first statement that changes the database; the job connects with verify-full and the
     reviewed CA
  O2 a wrong endpoint, project or sslmode in the secret: refused by the first step, no psql started at all
  O3 weaker TLS settings in the job, or a host address in the environment: refused, no psql started
  O4 the CA file missing or another CA in its place: refused by the CA step, no psql started
  O5 a valid endpoint reaches the first connection, with verify-full and the reviewed CA's path (so the recorder runs)

The rehearsal (.github/tests/staging-promotion-090.sh, W0–W8) repeats these against a real database with real TLS and
adds the zero-write cases for a refused 0136 backup proof and a full 0136 apply.
  python3 .github/tests/staging-db-order.py
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

import yaml

ROOT = os.getcwd()
WF = ".github/workflows/staging-db.yml"
REMOTE = "postgresql://postgres.pwznauyioqykdwodwpvx:test-pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"
CA = ".github/certs/supabase-ca.crt"
fails = 0


def check(label, ok, detail=""):
    global fails
    print(("ok    " if ok else "FAIL  ") + label + ("" if ok else f"\n      {detail}"))
    fails += 0 if ok else 1


T = tempfile.mkdtemp(prefix="sdborder.")
os.makedirs(f"{T}/bin")
open(f"{T}/bin/psql", "w").write('#!/usr/bin/env bash\necho "${PGSSLMODE:-unset}|${PGSSLROOTCERT:-unset}" >> "$REC"\nexit 1\n')
os.chmod(f"{T}/bin/psql", 0o755)


def run(url=REMOTE, wf=WF, extra=()):
    rec = f"{T}/rec.txt"
    open(rec, "w").close()
    shutil.rmtree(f"{T}/artifacts", ignore_errors=True)
    p = subprocess.run([sys.executable, ".github/tests/workflow-run.py", wf, "--report", f"{T}/r.json",
                        "--input", "action=apply", "--input", "migrations=0136", "--input", "confirm_ref=pwznauyioqykdwodwpvx",
                        "--env", f"PATH={T}/bin:/usr/local/bin:/usr/bin:/bin", "--env", f"REC={rec}",
                        "--env", "GITHUB_API_URL=http://127.0.0.1:9", "--env-secret", f"staging-db:STAGING_DB_URL={url}",
                        "--artifacts", f"{T}/artifacts", "--github", "run_id=49999999999", *extra],
                       capture_output=True, text=True, env={"HOME": T, "PATH": os.environ["PATH"], "LANG": "C.UTF-8"})
    r = json.load(open(f"{T}/r.json"))
    failed = [s["name"] for s in r["jobs"]["staging"]["steps"] if s["outcome"] == "failure"]
    global LAST
    LAST = r
    return p.returncode, failed[0] if failed else None, open(rec).read().splitlines(), p.stdout


def attested():  # did the attestation step run, and which artifacts were kept
    st = {s["name"]: s for s in LAST["jobs"]["staging"]["steps"]}
    a = st.get("Stage attestation (read only, every run that connected)", {})
    arts = sorted(os.listdir(f"{T}/artifacts")) if os.path.isdir(f"{T}/artifacts") else []
    return a.get("ran", False), arts


def mutate(fn):
    w = yaml.safe_load(open(WF))
    fn(w)
    path = f"{T}/wf-{len(os.listdir(T))}.yml"
    yaml.safe_dump(w, open(path, "w"), sort_keys=False)
    return path


# O1 the order, read from the YAML
w = yaml.safe_load(open(WF))
job = w["jobs"]["staging"]
st = job["steps"]
names = [s.get("name") for s in st]
t, c = names.index("Refuse anything but staging"), names.index("Reviewed Supabase CA certificate")
b, init = names.index("0136: verified staging backup before anything is written"), names.index("Refuse a database that is not ours to initialise")
check("O1a the endpoint gate and the CA gate are the staging job's first steps (after the checkout)", (t, c) == (1, 2), (t, c))
check("O1b no step before them starts psql", all("psql" not in (s.get("run") or "") for s in st[:c + 1]))
late = [s.get("name") for s in st[c + 1:] if re.search(r"always\(\)|failure\(\)", str(s.get("if") or ""))
        and re.search(r"psql|\.sh\b|\.mjs\b", s.get("run") or "")
        and not ("steps.target.outputs.ok == 'true'" in str(s.get("if")) and "steps.ca.outputs.ok == 'true'" in str(s.get("if")))]
check("O1c every step that runs after a failure and can connect requires both gates' ok", not late, late)
writes = [i for i, s in enumerate(st) if re.search(r"create schema|create table|revoke |insert into", s.get("run") or "", re.I)]
check("O1d the 0136 backup step comes before the first statement that changes the database", writes and b < min(writes) == init, (b, writes, init))
check("O1e the job connects with verify-full and the reviewed CA", job["env"].get("PGSSLMODE") == "verify-full"
      and job["env"].get("PGSSLROOTCERT") == "${{ github.workspace }}/" + CA)

# O2/O3/O4: refusals before any psql
cases = [
    ("O2a another host, the project's ref still in the string", REMOTE.replace("aws-0-eu-central-1.pooler.supabase.com", "db.example.test")),
    ("O2b the direct host", REMOTE.replace("aws-0-eu-central-1.pooler.supabase.com", "db.pwznauyioqykdwodwpvx.supabase.co")),
    ("O2c the live project", "postgresql://postgres.lgujfbwunokobjxlvpuf:pw@aws-1-eu-central-1.pooler.supabase.com:5432/postgres"),
    ("O2d the transaction pooler port", REMOTE.replace(":5432/", ":6543/")),
    ("O2e a host= parameter", REMOTE + "?host=127.0.0.1"),
    ("O2f two hosts", REMOTE.replace(":5432/", ":5432,127.0.0.1:5432/")),
    ("O2g another database", REMOTE[: -len("postgres")] + "other"),
    ("O2h sslmode=require in the string", REMOTE + "?sslmode=require"),
    ("O2i sslmode=disable in the string", REMOTE + "?sslmode=disable"),
    ("O2j sslrootcert= in the string", REMOTE + "?sslrootcert=/tmp/x.crt"),
    ("O2k no secret", ""),
]
for label, url in cases:
    rc, at, rec, out = run(url=url)
    check(f"{label}: refused by the first step, no psql started", rc != 0 and at == "Refuse anything but staging" and rec == [], (rc, at, rec))
    if label.startswith("O2a"):
        check("O6a a refused endpoint: the stage attestation does not run and keeps nothing (it cannot connect)", attested() == (False, []), attested())
for label, fn, extra in [
    ("O3a the job's TLS mode weakened to require", lambda w: w["jobs"]["staging"]["env"].__setitem__("PGSSLMODE", "require"), ()),
    ("O3b the job's trust root another file", lambda w: w["jobs"]["staging"]["env"].__setitem__("PGSSLROOTCERT", "/etc/ssl/certs/ca-certificates.crt"), ()),
    ("O3c the job's STAGING_REF another project", lambda w: w["jobs"]["staging"]["env"].__setitem__("STAGING_REF", "abcdefghijklmnopqrst"), ()),
    ("O3d a host address in the environment (PGHOSTADDR)", None, ("--env", "PGHOSTADDR=127.0.0.1")),
    ("O3e a connection service in the environment (PGSERVICE)", None, ("--env", "PGSERVICE=other")),
]:
    rc, at, rec, out = run(wf=mutate(fn) if fn else WF, extra=extra)
    check(f"{label}: refused by the first step, no psql started", rc != 0 and at == "Refuse anything but staging" and rec == [], (rc, at, rec))
keep = f"{T}/keep.crt"
shutil.copy(CA, keep)
try:
    os.remove(CA)
    rc, at, rec, out = run()
    check("O4a the CA file missing: refused by the CA step, no psql started", rc != 0 and at == "Reviewed Supabase CA certificate" and rec == [], (rc, at, rec))
    check("O6b a refused CA: the stage attestation does not run and keeps nothing", attested() == (False, []), attested())
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", f"{T}/k", "-out", CA, "-days", "2",
                    "-subj", "/CN=other CA", "-addext", "basicConstraints=critical,CA:TRUE"], capture_output=True, check=True)
    rc, at, rec, out = run()
    check("O4b another CA in its place: refused by the CA step, no psql started", rc != 0 and at == "Reviewed Supabase CA certificate" and rec == [], (rc, at, rec))
finally:
    shutil.copy(keep, CA)
# O5 the valid endpoint reaches the first connection, with the job's TLS settings
rc, at, rec, out = run()
check("O5 a valid endpoint: both gates pass; the first psql (Connect) runs with verify-full and the reviewed CA's path",
      at == "Connect (read only)" and rec and all(r == f"verify-full|{ROOT}/{CA}" for r in rec), (at, rec))
ran, arts = attested()
art = f"{T}/artifacts/stage-attestation-49999999999-1/stage-attestation.json"
a = json.load(open(art)) if os.path.isfile(art) else {}
check("O6c both gates passed but the database could not be read: the attestation still runs after the failure, keeps its "
      "artifact named by the run ID, and records ok=false (a failed read is evidence, never a stage)",
      ran and arts == ["stage-attestation-49999999999-1"] and a.get("ok") is False and a.get("run_id") == "49999999999", (ran, arts, a))
shutil.rmtree(T, ignore_errors=True)
print(f"staging-db order: {'PASS' if fails == 0 else 'FAIL'} ({fails} failure(s))")
sys.exit(1 if fails else 0)
