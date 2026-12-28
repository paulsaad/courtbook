#!/usr/bin/env python3
"""Executes the backup workflow's own "Compare the restored copy with the source" step (read from db-backup.yml) on
crafted snapshots: a restored copy that differs from its source must never be reported as verified, and the few
tolerated differences stay exactly the documented ones. No database: the step's two psql reads are replaced by the
prepared files, and /tmp by a temporary folder.
  python3 .github/tests/backup-compare.py
"""
import pathlib
import subprocess
import sys
import tempfile

import yaml

W = yaml.safe_load(open(".github/workflows/db-backup.yml"))
STEPS = [s for j in W["jobs"].values() for s in j["steps"]]
RUN = [s["run"] for s in STEPS if s.get("name") == "Compare the restored copy with the source"]
assert len(RUN) == 1
SNAP = 'psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -X -v ON_ERROR_STOP=1 -f .github/scripts/db-snapshot.sql'
SEC = 'psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -X -v ON_ERROR_STOP=1 -f .github/scripts/db-security-detail.sql'
assert SNAP in RUN[0] and SEC in RUN[0], "the compare step changed: update this test"

SOURCE = {
    "rows public.bookings": "55", "rows public.payments": "8", "rows auth.users": "9", "rows auth.sessions": "4",
    "data public.bookings": "a" * 32, "data public.payments": "b" * 32, "data auth.users (account columns)": "c" * 32,
    "security policies (public, storage)": "d" * 32, "schema columns (public)": "e" * 32,
    "other server major version": "17", "rows storage.migrations": "82",
}
fails = 0


def compare(restored, before=None):
    """before: the source's fingerprints from before the data dump (28 Dec); default = the same as after; "absent" = no file."""
    with tempfile.TemporaryDirectory() as d:
        p = pathlib.Path(d)
        (p / "source.txt").write_text("".join(f"{k}|{v}\n" for k, v in SOURCE.items()))
        if before != "absent":
            b = SOURCE if before is None else before
            (p / "source-before.txt").write_text("".join(f"{k}|{v}\n" for k, v in b.items()))
        (p / "restored-in.txt").write_text("".join(f"{k}|{v}\n" for k, v in restored.items()))
        (p / "source-security.txt").write_text("grant x\n")
        (p / "restored-security-in.txt").write_text("grant x\n")
        script = RUN[0].replace(SNAP, "@SNAP@").replace(SEC, "@SEC@").replace("/tmp", d)
        script = script.replace("@SNAP@", f"cat {d}/restored-in.txt").replace("@SEC@", f"cat {d}/restored-security-in.txt")
        r = subprocess.run(["bash", "-e", "-c", script], capture_output=True, text=True,
                           env={"PATH": "/usr/bin:/bin", "GITHUB_STEP_SUMMARY": str(p / "summary.md")})
        return r.returncode, r.stdout + r.stderr


def case(label, change, verified, before_change=None):
    global fails
    restored = {**SOURCE, **change}
    for k, v in change.items():
        if v is None:
            del restored[k]
    before = None
    if before_change == "absent":
        before = "absent"
    elif before_change is not None:
        before = {**SOURCE, **before_change}
        for k, v in before_change.items():
            if v is None:
                del before[k]
    rc, out = compare(restored, before)
    good = (rc == 0 and "RESTORE VERIFIED" in out) if verified else (rc != 0 and "NOT kept" in out and "RESTORE VERIFIED" not in out)
    print(("ok    " if good else "FAIL  ") + label)
    if not good:
        fails += 1
        print(out[-600:])


case("an identical copy is verified", {}, True)
case("one row fewer in a public table is refused", {"rows public.bookings": "54"}, False)
case("same row counts but different contents (data hash) is refused", {"data public.payments": "f" * 32}, False)
case("different account data in auth.users is refused", {"data auth.users (account columns)": "0" * 32}, False)
case("a different security policy set is refused", {"security policies (public, storage)": "1" * 32}, False)
case("a different column set is refused", {"schema columns (public)": "2" * 32}, False)
case("a table missing from the restored copy is refused", {"rows public.payments": None, "data public.payments": None}, False)
case("an extra non-empty table on the restored side is refused", {"rows public.extra": "3"}, False)
case("an extra EMPTY table on the restored side (newer local platform) is tolerated", {"rows auth.new_platform_table": "0"}, True)
case("an extra empty table's data hash is still compared", {"rows public.extra": "0", "data public.extra": "9" * 32}, False)
case("sign-in sessions that changed during the dump are tolerated", {"rows auth.sessions": "7"}, True)
case("a newer Postgres on the restore side is tolerated", {"other server major version": "18"}, True)
case("rehearsal #16: the restored Storage ledger has one migration fewer (82 vs 81) is refused", {"rows storage.migrations": "81"}, False)
case("an older Postgres on the restore side is refused", {"other server major version": "16"}, False)
case("a missing snapshot line (empty restored output) is refused", {k: None for k in SOURCE}, False)

# 28 Dec: fingerprints on both sides of the data dump (staging backups 52274494287 and 52288324609 refused a faithful copy)
case("a worker table changed during the dump; the copy equals the source BEFORE it: verified",
     {"rows public.payments": "7", "data public.payments": "7" * 32}, True,
     before_change={"rows public.payments": "7", "data public.payments": "7" * 32})
case("the copy equals the source AFTER the dump (changed during it): verified",
     {}, True, before_change={"rows public.bookings": "54", "data public.bookings": "4" * 32})
case("a worker table changed during the dump; the copy equals NEITHER moment: refused",
     {"data public.payments": "6" * 32}, False, before_change={"data public.payments": "7" * 32})
case("the copy's data equals the before-moment but its row count equals neither: refused",
     {"rows public.payments": "3", "data public.payments": "7" * 32}, False,
     before_change={"rows public.payments": "7", "data public.payments": "7" * 32})
case("a security policy changed during the dump (copy = after): refused (structure must be unchanged)",
     {}, False, before_change={"security policies (public, storage)": "5" * 32})
case("a column set changed during the dump and the copy has the OLD one: refused",
     {"schema columns (public)": "8" * 32}, False, before_change={"schema columns (public)": "8" * 32})
case("sequence positions moved during the dump; the copy has the earlier ones: verified",
     {"other sequences (public)": "1" * 32}, True, before_change={"other sequences (public)": "1" * 32})
case("rows from one moment and data from the other for the same table: refused (a table matches one moment as a whole)",
     {"rows public.payments": "8", "data public.payments": "7" * 32}, False,
     before_change={"rows public.payments": "7", "data public.payments": "7" * 32})
case("the before-the-dump fingerprints are missing: refused (fail closed)", {}, False, before_change="absent")
case("a table only in the before-file (dropped during the dump) with its object list changed: refused",
     {}, False, before_change={"rows public.gone": "2", "objects public tables": "9" * 32})

print()
print("all backup comparison tests passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
