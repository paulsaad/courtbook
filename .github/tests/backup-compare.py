#!/usr/bin/env python3
"""Executes the backup workflow's own "Compare the restored copy with the source" step (read from db-backup.yml) on
crafted snapshots: a restored copy that differs from its source, or a snapshot that is incomplete, malformed or read
from the wrong place, must never be reported as verified; the few tolerated differences stay exactly the documented
ones. No database: the step's two psql reads are replaced by the prepared files, and /tmp by a temporary folder.
The snapshots start from a REAL db-snapshot.sql output (fixtures/snapshot-sample.txt: a local 0.9.0 database; table
names, counts and hashes only), so every case runs against the real set of lines and the real self-inventory.
  python3 .github/tests/backup-compare.py
"""
import hashlib
import os
import pathlib
import subprocess
import sys
import tempfile

import yaml

# COMPARE_WORKFLOW=<file>: run the same cases against another version of the workflow (a control: the step before a fix)
W = yaml.safe_load(open(os.environ.get("COMPARE_WORKFLOW", ".github/workflows/db-backup.yml")))
STEPS = [s for j in W["jobs"].values() for s in j["steps"]]
RUN = [s["run"] for s in STEPS if s.get("name") == "Compare the restored copy with the source"]
assert len(RUN) == 1
SNAP = 'psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -X -v ON_ERROR_STOP=1 -f .github/scripts/db-snapshot.sql'
SEC = 'psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -X -v ON_ERROR_STOP=1 -f .github/scripts/db-security-detail.sql'
assert SNAP in RUN[0] and SEC in RUN[0], "the compare step changed: update this test"

SNAPSHOT_ID = "0000000A-0000001B-1"
BASE = [tuple(l.split("|", 1)) for l in open(".github/tests/fixtures/snapshot-sample.txt").read().splitlines() if l]
SOURCE = dict(BASE)
SOURCE.update({"identity database": "7000000000000000001:postgres:5", "identity read": "repeatable read:on",
               "identity snapshot": SNAPSHOT_ID})
RESTORED = {**SOURCE, "identity database": "7000000000000000002:postgres:5", "identity read": "read committed:off",
            "identity snapshot": "none"}
fails = 0


def inventory(d):
    """what db-snapshot.sql would write as its inventory for exactly these keys (a self-consistent snapshot)"""
    keys = sorted((k for k in d if not k.startswith(("inventory ", "identity "))), key=lambda k: k.encode())
    d = dict(d)
    d["inventory tables (public, auth, storage)"] = str(sum(1 for k in keys if k.startswith("rows ")))
    d["inventory public tables hashed"] = str(sum(1 for k in keys if k.startswith("data public.")))
    d["inventory lines"] = str(len(keys))
    d["inventory keys"] = hashlib.md5(",".join(keys).encode()).hexdigest()
    return d


def text(d, extra=""):
    return "".join(f"{k}|{v}\n" for k, v in d.items()) + extra


def compare(source_text, restored_text, snapshot=SNAPSHOT_ID):
    with tempfile.TemporaryDirectory() as d:
        p = pathlib.Path(d)
        (p / "source.txt").write_text(source_text)
        (p / "restored-in.txt").write_text(restored_text)
        (p / "source-security.txt").write_text("grant x\n")
        (p / "restored-security-in.txt").write_text("grant x\n")
        script = RUN[0].replace(SNAP, "@SNAP@").replace(SEC, "@SEC@").replace("/tmp", d)
        script = script.replace("@SNAP@", f"cat {d}/restored-in.txt").replace("@SEC@", f"cat {d}/restored-security-in.txt")
        r = subprocess.run(["bash", "-e", "-c", script], capture_output=True, text=True,
                           env={"PATH": "/usr/bin:/bin", "GITHUB_STEP_SUMMARY": str(p / "summary.md"), "BACKUP_SNAPSHOT": snapshot})
        return r.returncode, r.stdout + r.stderr


def case(label, verified, source=None, restored=None, src_text=None, dst_text=None, want=None, snapshot=SNAPSHOT_ID):
    """source/restored: dicts (written as they are: call inventory() to make one self-consistent);
    src_text/dst_text: raw file contents (for malformed files); want: a phrase the refusal must contain"""
    global fails
    s = src_text if src_text is not None else text(source if source is not None else SOURCE)
    r = dst_text if dst_text is not None else text(restored if restored is not None else RESTORED)
    rc, out = compare(s, r, snapshot)
    if verified:
        good = rc == 0 and "RESTORE VERIFIED" in out
    else:
        good = rc != 0 and "NOT kept" in out and "RESTORE VERIFIED" not in out and (want is None or want in out)
    print(("ok    " if good else "FAIL  ") + label)
    if not good:
        fails += 1
        print(out[-900:])


def drop(d, *keys):
    return {k: v for k, v in d.items() if k not in keys}


def with_(d, **kv):
    return {**d, **{k.replace("__", " "): v for k, v in kv.items()}}


def changed(d, k, v):
    return {**d, k: v}


src_keys = [k for k in SOURCE if not k.startswith(("inventory ", "identity "))]
assert len(src_keys) > 150 and "rows public.bookings" in SOURCE and "inventory keys" in SOURCE, "fixture is not a full snapshot"

# ---- the restored copy against the source (each restored file is self-consistent: inventory() recomputed)
case("an identical copy is verified", True)
case("one row fewer in a public table is refused", False, restored=changed(RESTORED, "rows public.bookings", str(int(SOURCE["rows public.bookings"]) - 1)), want="DIFFERENT")
case("same row counts but different contents (data hash) is refused", False, restored=changed(RESTORED, "data public.payments", "f" * 32), want="DIFFERENT")
case("different account data in auth.users is refused", False, restored=changed(RESTORED, "data auth.users (account columns)", "0" * 32))
case("a different security policy set is refused", False, restored=changed(RESTORED, "security policies (public, storage)", "1" * 32))
case("a different column set is refused", False, restored=changed(RESTORED, "schema columns (public)", "2" * 32))
case("a table missing from the restored copy (consistent restored inventory) is refused", False,
     restored=inventory(drop(RESTORED, "rows public.reports", "data public.reports")), want="DIFFERENT")
case("a table missing from the restored copy (inventory left as the catalogue said) is refused", False,
     restored=drop(RESTORED, "rows public.reports", "data public.reports"), want="INCOMPLETE SNAPSHOT")
case("an extra non-empty table on the restored side is refused", False, restored=inventory(changed(RESTORED, "rows auth.extra_platform", "3")))
case("an extra EMPTY platform table on the restored side (newer local platform) is tolerated", True,
     restored=inventory(changed(RESTORED, "rows auth.new_platform_table", "0")))
case("an extra EMPTY PUBLIC table on the restored side is refused (public is never tolerated)", False,
     restored=inventory({**RESTORED, "rows public.extra": "0", "data public.extra": "d41d8cd98f00b204e9800998ecf8427e"}))
case("a newer Postgres on the restore side is tolerated", True, restored=changed(RESTORED, "other server major version", str(int(SOURCE["other server major version"]) + 1)))
case("an older Postgres on the restore side is refused", False, restored=changed(RESTORED, "other server major version", str(int(SOURCE["other server major version"]) - 1)))
case("rehearsal #16: one platform migration fewer in the restored Storage ledger is refused", False,
     source=inventory(changed(SOURCE, "rows storage.migrations", "82")), restored=inventory(changed(RESTORED, "rows storage.migrations", "81")))
case("#411 review: sign-in sessions that differ are REFUSED (no tolerance: one snapshot since F-BK1)", False,
     source=inventory(changed(SOURCE, "rows auth.sessions", "4")), restored=inventory(changed(RESTORED, "rows auth.sessions", "7")), want="DIFFERENT")
case("an empty restored output is refused", False, dst_text="", want="REQUIRED LINE MISSING")

# ---- WS9 (first round): never vacuous
case("WS9 both snapshots empty is refused", False, src_text="", dst_text="", want="REQUIRED LINE MISSING")
core12 = ["rows public.bookings", "data public.bookings", "rows public.payments", "data public.payments", "rows auth.users",
          "data auth.users (account columns)", "schema columns (public)", "schema constraints (public)",
          "security policies (public, storage)", "security function code, definer, search_path",
          "security table grants (anon, authenticated, service_role)", "other server major version"]
case("WS9 both snapshots without the public data hashes is refused", False,
     source={k: v for k, v in SOURCE.items() if not k.startswith("data public.")},
     restored={k: v for k, v in RESTORED.items() if not k.startswith("data public.")})
case("WS9 the sign-in sessions table missing on the restored side is refused", False,
     source=inventory(changed(SOURCE, "rows auth.sessions", "4")), restored=inventory(RESTORED))
case("WS9 the sign-in sessions table missing on the source side is refused", False,
     source=inventory(SOURCE), restored=inventory(changed(RESTORED, "rows auth.sessions", "4")))

# ---- #411 review (10 Dec night): completeness, well-formedness, identity. Each is a deliberately broken condition.
keep = set(core12) | {k for k in SOURCE if k.startswith(("inventory ", "identity "))}
case("R1 two IDENTICALLY truncated snapshots that still hold the twelve mandatory lines are refused (inventory)", False,
     source={k: v for k, v in SOURCE.items() if k in keep}, restored={k: v for k, v in RESTORED.items() if k in keep},
     want="INCOMPLETE SNAPSHOT")
case("R1b ...the same with the inventory lines cut off too is refused", False,
     source={k: v for k, v in SOURCE.items() if k in core12}, restored={k: v for k, v in RESTORED.items() if k in core12},
     want="REQUIRED LINE MISSING: inventory")
case("R2 complete expected inventory: one table's count missing on BOTH sides identically is refused", False,
     source=drop(SOURCE, "rows public.club_favourites"), restored=drop(RESTORED, "rows public.club_favourites"), want="INCOMPLETE SNAPSHOT")
case("R3 a non-core table and its hash missing on BOTH sides identically is refused", False,
     source=drop(SOURCE, "rows public.reports", "data public.reports"), restored=drop(RESTORED, "rows public.reports", "data public.reports"),
     want="INCOMPLETE SNAPSHOT")
case("R3b a public table counted but not hashed (both sides, inventory recomputed by hand) is refused", False,
     source=inventory(drop(SOURCE, "data public.reports")), restored=inventory(drop(RESTORED, "data public.reports")), want="has no data hash")
case("R4 a duplicate key on the restored side is refused", False, dst_text=text(RESTORED, "rows public.bookings|" + RESTORED["rows public.bookings"] + "\n"),
     want="key twice")
case("R4b a duplicate key on the source side is refused", False, src_text=text(SOURCE, "data public.payments|" + SOURCE["data public.payments"] + "\n"),
     want="key twice")
case("R5 a malformed count (identical on both sides) is refused", False,
     source=changed(SOURCE, "rows public.bookings", "12a"), restored=changed(RESTORED, "rows public.bookings", "12a"), want="not a count")
case("R5b a negative or signed count is refused", False,
     source=changed(SOURCE, "rows public.bookings", "-1"), restored=changed(RESTORED, "rows public.bookings", "-1"), want="not a count")
case("R5c a malformed hash (identical on both sides) is refused", False,
     source=changed(SOURCE, "data public.payments", "xyz"), restored=changed(RESTORED, "data public.payments", "xyz"), want="not a hash")
case("R5d an empty value is refused", False,
     source=changed(SOURCE, "schema columns (public)", ""), restored=changed(RESTORED, "schema columns (public)", ""), want="not a hash")
case("R5e a line that is not key|value is refused", False, src_text=text(SOURCE, "psql: WARNING something\n"), dst_text=text(RESTORED, "psql: WARNING something\n"),
     want="not one key|value")
case("R5f a value holding a second | is refused", False, src_text=text(SOURCE, "rows public.x|1|2\n"), dst_text=text(RESTORED, "rows public.x|1|2\n"),
     want="not one key|value")
case("R5g an unknown kind of line is refused", False, source=inventory({**SOURCE, "weird thing": "1"}), restored=inventory({**RESTORED, "weird thing": "1"}),
     want="unknown line")
case("R6 a missing schema object family (constraints) on both sides is refused", False,
     source=drop(SOURCE, "schema constraints (public)"), restored=drop(RESTORED, "schema constraints (public)"), want="REQUIRED LINE MISSING: schema constraints")
case("R6b a missing security object family (triggers) on both sides, inventory recomputed, is refused", False,
     source=inventory(drop(SOURCE, "security triggers (public)")), restored=inventory(drop(RESTORED, "security triggers (public)")),
     want="REQUIRED LINE MISSING: security triggers")
case("R6c a missing storage records hash on both sides, inventory recomputed, is refused", False,
     source=inventory(drop(SOURCE, "data storage.objects (records)")), restored=inventory(drop(RESTORED, "data storage.objects (records)")),
     want="REQUIRED LINE MISSING: data storage.objects")
case("R6d a key-hash that does not match the keys present is refused", False, restored=changed(RESTORED, "inventory keys", "0" * 32),
     want="key hash")
case("R7 both files from the SAME database (the source compared with itself) is refused", False,
     restored=changed(RESTORED, "identity database", SOURCE["identity database"]), want="WRONG SNAPSHOT IDENTITY")
case("R7b the source not read in a read-only repeatable-read transaction is refused", False,
     source=changed(SOURCE, "identity read", "read committed:on"), want="WRONG SNAPSHOT IDENTITY")
case("R7c the source read at another snapshot than the backup's is refused", False,
     source=changed(SOURCE, "identity snapshot", "0000000A-0000001B-2"), want="WRONG SNAPSHOT IDENTITY")
case("R7d the source read at no snapshot while the backup exported one is refused", False,
     source=changed(SOURCE, "identity snapshot", "none"), want="WRONG SNAPSHOT IDENTITY")
case("R7e identity lines missing are refused", False, source=drop(SOURCE, "identity database"), want="REQUIRED LINE MISSING: identity database")

print()
print("all backup comparison tests passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
