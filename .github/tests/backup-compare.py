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
    # the lines the compare step requires on both sides (WS9): always written by db-snapshot.sql on a working database
    "schema constraints (public)": "f" * 32, "security function code, definer, search_path": "1" * 32,
    "security table grants (anon, authenticated, service_role)": "2" * 32,
}
fails = 0


def compare(restored, source=None):
    source = SOURCE if source is None else source
    with tempfile.TemporaryDirectory() as d:
        p = pathlib.Path(d)
        (p / "source.txt").write_text("".join(f"{k}|{v}\n" for k, v in source.items()))
        (p / "restored-in.txt").write_text("".join(f"{k}|{v}\n" for k, v in restored.items()))
        (p / "source-security.txt").write_text("grant x\n")
        (p / "restored-security-in.txt").write_text("grant x\n")
        script = RUN[0].replace(SNAP, "@SNAP@").replace(SEC, "@SEC@").replace("/tmp", d)
        script = script.replace("@SNAP@", f"cat {d}/restored-in.txt").replace("@SEC@", f"cat {d}/restored-security-in.txt")
        r = subprocess.run(["bash", "-e", "-c", script], capture_output=True, text=True,
                           env={"PATH": "/usr/bin:/bin", "GITHUB_STEP_SUMMARY": str(p / "summary.md")})
        return r.returncode, r.stdout + r.stderr


def case(label, change, verified, source=None):
    global fails
    restored = {**(SOURCE if source is None else source), **change}
    for k, v in change.items():
        if v is None:
            del restored[k]
    rc, out = compare(restored, source)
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

# WS9 (10 Dec night): a verification must never pass vacuously. Both sides empty or cut short the same way (a broken
# snapshot read on both sides) compare "equal" line by line; the sign-in tolerance must not cover a table that is
# missing on one side.
case("WS9 both snapshots empty (nothing compared) is refused", {}, False, source={})
TRUNC = {"other server major version": "17"}
case("WS9 both snapshots cut short the same way (no table counted) is refused", {}, False, source=TRUNC)
case("WS9 both snapshots without the public data hashes is refused", {}, False,
     source={k: v for k, v in SOURCE.items() if not k.startswith("data public.")})
case("WS9 the sign-in sessions table MISSING on the restored side is refused (not 'changed during the dump')", {"rows auth.sessions": None}, False)
case("WS9 the sign-in sessions table missing on the SOURCE side is refused", {"rows auth.sessions": "4"}, False,
     source={k: v for k, v in SOURCE.items() if k != "rows auth.sessions"})

print()
print("all backup comparison tests passed" if not fails else f"{fails} failed")
sys.exit(1 if fails else 0)
