#!/usr/bin/env python3
"""staging-backup-proof.py for the 0.9.0 apply gate (BACKUP_PURPOSE=c090), offline: every condition the 0136 apply
relies on, each shown accepted when right and refused when wrong, from a realistic db-backup.yml log.

What the gate must establish about the backup named in 'evidence' (Paul, 14 Dec):
  correct database   - the run backed up the staging project pwznauyioqykdwodwpvx (not live, not another project)
  completed          - the "Database backup (verified)" workflow, started by hand from a reviewed branch, succeeded,
                       and still holds its kept artifact
  integrity          - restored into a throwaway database and compared (RESTORE VERIFIED) and the encrypted file shown
                       to hold every part, both before the Kept line; sha256 = the value Paul checked on his copy
  database stage     - exactly one 'source stage:' line, handed to the apply step (which compares it with staging now)
  age                - at most 12 h
Run: python3 .github/tests/staging-backup-proof-090.py   (no network, no secret)
"""
import datetime
import json
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SCRIPT = os.path.join(ROOT, ".github", "scripts", "staging-backup-proof.py")
SHA = "4f1c2d3e4b5a69788796a5b4c3d2e1f00112233445566778899aabbccddeeff0"
NAME = "courtbook-staging-20261214-0900"
NOW = datetime.datetime(2026, 12, 14, 12, 0, tzinfo=datetime.timezone.utc)

TARGET = "Backing up: staging (project pwznauyioqykdwodwpvx, aws-0-eu-central-1.pooler.supabase.com:5432, certificate and host name verified)"
STAGE = "source stage: 135 applied, last 0135_push_token_possession.sql"
VERIFIED = "RESTORE VERIFIED: every row count, data hash (public tables, accounts, storage records), security setting and schema fingerprint matches"
ENC = "encrypted file opens with the passphrase and holds: backup/ backup/counts.txt backup/data.sql backup/roles.sql backup/schema.sql backup/security.sql "
KEPT = f"Kept: {NAME}.tar.gpg  sha256 {SHA}"
HEAD = "7" * 40   # the backup run's commit


def _proof_module():
    import importlib.util
    spec = importlib.util.spec_from_file_location("proof", SCRIPT); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    return m


PROOF = _proof_module()
# the blobs of the reviewed implementation in THIS tree (git hash-object of the checked-out files)
BLOBS = {p: subprocess.check_output(["git", "-C", ROOT, "hash-object", p], text=True).strip() for p in PROOF.IMPLEMENTATION_FILES}


def tree_json(blobs=None, sha=HEAD, truncated=False, other="1" * 40):
    b = dict(BLOBS if blobs is None else blobs)
    entries = [{"path": p, "type": "blob", "sha": v} for p, v in b.items()]
    entries.append({"path": "src/app/page.tsx", "type": "blob", "sha": other})   # any other file
    return {"sha": sha, "truncated": truncated, "tree": entries}


def log(**change):
    parts = {"target": TARGET, "tls": "source TLS (verify-full): SSL connection (protocol: TLSv1.3", "stage": STAGE,
             "verified": VERIFIED, "enc": ENC, "kept": KEPT}
    parts.update(change)
    order = change.pop("_order", None) or ["target", "tls", "stage", "verified", "enc", "kept"]
    return "\n".join(parts[k] for k in order if parts.get(k) is not None) + "\n"


def run_json(**change):
    r = {"id": 4242, "path": ".github/workflows/db-backup.yml", "event": "workflow_dispatch", "head_sha": HEAD,
         "head_branch": "int/pilot-26nov-staging", "status": "completed", "conclusion": "success",
         "created_at": (NOW - datetime.timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ")}
    r.update(change)
    return r


ARTS = [{"name": NAME, "expired": False, "expires_at": "2027-01-13T09:00:00Z"}]
results = []


def case(name, want_ok, expect, run=None, logs=None, arts=None, sha=SHA, purpose="c090", tree=None):
    d = tempfile.mkdtemp()
    for f, v in (("run.json", json.dumps(run or run_json())), ("log.txt", logs if logs is not None else log()),
                 ("arts.json", json.dumps(ARTS if arts is None else arts)), ("tree.json", json.dumps(tree or tree_json()))):
        open(os.path.join(d, f), "w").write(v)
    env = dict(os.environ, BACKUP_SHA256=sha, BACKUP_PURPOSE=purpose)
    p = subprocess.run([sys.executable, "-I", SCRIPT, "--run-json", f"{d}/run.json", "--log", f"{d}/log.txt",
                        "--artifacts-json", f"{d}/arts.json", "--now", NOW.isoformat(), "--tree-json", f"{d}/tree.json"],
                       env=env, capture_output=True, text=True)
    out = p.stdout + p.stderr
    good = (p.returncode == 0) == want_ok and expect in out
    results.append(good)
    print(("ok  " if good else "FAIL") + f"  {name}" + ("" if good else f"\n      exit {p.returncode}: {out.strip()[:300]}"))


# the reviewed implementation (15 Dec, review of #491 finding 1)
import hashlib
tree_digest = hashlib.sha256("".join(f"{BLOBS[p]} {p}\n" for p in sorted(PROOF.IMPLEMENTATION_FILES)).encode()).hexdigest()
ok0 = tree_digest == PROOF.IMPLEMENTATION_DIGEST
results.append(ok0)
print(("ok  " if ok0 else "FAIL") + "  P0 IMPLEMENTATION_DIGEST is the digest of this tree's backup implementation (change the files, change the constant)"
      + ("" if ok0 else f"\n      tree {tree_digest} vs constant {PROOF.IMPLEMENTATION_DIGEST}"))
one = sorted(BLOBS)[0]
case("P1 any branch, the reviewed implementation at the run's commit: accepted (no reliance on the branch name)", True,
     f"BACKUP_IMPLEMENTATION={HEAD} {PROOF.IMPLEMENTATION_DIGEST}", run=run_json(head_branch="any/new-branch"))
case("P2 an allow-listed branch, but one implementation file changed at that commit: refused", False,
     "not the reviewed one", tree=tree_json({**BLOBS, one: "0" * 40}))
case("P3 the backup workflow itself changed at that commit: refused", False,
     "not the reviewed one", tree=tree_json({**BLOBS, ".github/workflows/db-backup.yml": "e" * 40}))
case("P4 an implementation file missing at that commit: refused", False,
     "lacks", tree=tree_json({k: v for k, v in BLOBS.items() if k != one}))
case("P5 a file outside the implementation changed: accepted (the binding is narrow)", True,
     "BACKUP_IMPLEMENTATION=", tree=tree_json(other="2" * 40))
case("P6 the file list was truncated: refused", False, "could not be read whole", tree=tree_json(truncated=True))
case("P7 the file list is another commit's: refused", False, "could not be read whole", tree=tree_json(sha="8" * 40))
case("P8 the run names no commit: refused", False, "names no commit", run=run_json(head_sha=None))

# accepted
case("A1 complete staging backup at stage 0135, 2 h old: accepted, stage handed on", True,
     "BACKUP_STAGE=135|0135_push_token_possession.sql")
case("A2 11.9 h old: accepted", True, "BACKUP_CREATED=",
     run=run_json(created_at=(NOW - datetime.timedelta(hours=11.9)).strftime("%Y-%m-%dT%H:%M:%SZ")))
case("A3 rel080 use (no purpose) on an old log without the new lines: unchanged, accepted", True, "verified staging backup",
     logs=log(target=None, stage=None, verified=None, enc=None), purpose="")
# correct database
case("D1 a live backup (project lguj…): refused", False, "backed up live (project lgujfbwunokobjxlvpuf)",
     logs=log(target=TARGET.replace("staging (project pwznauyioqykdwodwpvx", "live (project lgujfbwunokobjxlvpuf")))
case("D2 'staging' but another project: refused", False, "not staging (project pwznauyioqykdwodwpvx)",
     logs=log(target=TARGET.replace("pwznauyioqykdwodwpvx", "abcdefghijklmnopqrst")))
case("D3 no 'Backing up' line: refused", False, "has 0 'Backing up", logs=log(target=None))
case("D4 two 'Backing up' lines: refused", False, "has 2 'Backing up",
     logs=log(tls=TARGET.replace("pwznauyioqykdwodwpvx", "abcdefghijklmnopqrst")))
# completed
case("C1 run failed: refused", False, "did not succeed", run=run_json(conclusion="failure"))
case("C2 run still in progress: refused", False, "did not succeed", run=run_json(status="in_progress", conclusion=None))
case("C3 started by a push, not by hand: refused", False, "not started by hand", run=run_json(event="push"))
case("C4 from any branch, rel080 use (branch allow-list unchanged): refused", False, "not started by hand from a reviewed branch", run=run_json(head_branch="feature/x"), purpose="")
case("C5 another workflow: refused", False, "is not the 'Database backup (verified)' workflow", run=run_json(path=".github/workflows/x.yml"))
case("C6 artifact expired: refused", False, "no longer holds the artifact", arts=[dict(ARTS[0], expired=True)])
case("C7 no Kept line (keep_staging not ticked): refused", False, "has 0 'Kept: courtbook-staging-", logs=log(kept=None))
# integrity
case("I1 no RESTORE VERIFIED line: refused", False, "not proved restorable", logs=log(verified=None))
case("I2 RESTORE VERIFIED after the Kept line: refused", False, "not proved restorable",
     logs=log(_order=["target", "tls", "stage", "enc", "kept", "verified"]))
case("I3 encrypted file not shown to hold data.sql: refused", False, "not shown to hold data.sql",
     logs=log(enc=ENC.replace("backup/data.sql ", "")))
case("I4 no encryption check: refused", False, "exactly one encryption check", logs=log(enc=None))
case("I5 sha256 typed is not the kept one: refused", False, "is not the one run 4242 kept", sha="0" * 64)
case("I6 sha256 not 64 hex: refused", False, "must be the 64-character sha256", sha="abc")
# database stage
case("S1 no stage line (backup workflow before 14 Dec): refused", False, "has 0 'source stage:' lines", logs=log(stage=None))
case("S2 stage unreadable: refused", False, "no readable migration stage", logs=log(stage="source stage: unreadable"))
case("S3 two stage lines: refused", False, "has 2 'source stage:' lines",
     logs=log(tls="source stage: 134 applied, last 0134_lock_order_fixes.sql"))
case("S4 another stage is handed on as recorded (the apply step compares it)", True,
     "BACKUP_STAGE=134|0134_lock_order_fixes.sql", logs=log(stage="source stage: 134 applied, last 0134_lock_order_fixes.sql"))
# age
case("G1 12.5 h old: refused", False, "at most 12 h is accepted",
     run=run_json(created_at=(NOW - datetime.timedelta(hours=12.5)).strftime("%Y-%m-%dT%H:%M:%SZ")))
case("G2 dated in the future: refused", False, "at most 12 h is accepted",
     run=run_json(created_at=(NOW + datetime.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")))

n = sum(results)
print(f"staging-backup-proof (0.9.0 gate): {n} of {len(results)} ok")
sys.exit(0 if n == len(results) else 1)
