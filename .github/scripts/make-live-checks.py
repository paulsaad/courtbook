#!/usr/bin/env python3
"""Writes the live versions of the two launch-1 checks that were written for staging only.

launch1_preflight.sql and launch1_postcheck.sql require the staging marker table (staging_meta.applied) and the
postcheck reads which migrations staging recorded there. Live has no such table, by design. Everything else in both
files is a fingerprint of the schema and is the same on live. The live versions differ in exactly these lines:
  - the header line says LIVE;
  - the marker row is inverted: the staging marker table must NOT exist (a refusal to run on staging);
  - postcheck only: the "all seven migrations recorded" row is removed (the function, table, trigger and policy rows
    that follow it check the seven migrations' result directly).
.github/tests/live-db-steps.py fails if the committed live files differ from what this writes.

  python3 .github/scripts/make-live-checks.py           # writes supabase/live/launch1_{preflight,postcheck}_live.sql
  python3 .github/scripts/make-live-checks.py --check   # exit 1 if the committed files are not up to date
"""
import pathlib
import sys

LIVE = pathlib.Path("supabase/live")
MARKER_OLD = "'staging marker table exists (never run this on live)', to_regclass('staging_meta.applied') is not null"
MARKER_NEW = "'no staging marker table (this is not the staging database)', to_regclass('staging_meta.applied') is null"
RECORDED = "union all select 'all seven migrations recorded',"


def live_version(name: str) -> str:
    lines = (LIVE / f"{name}.sql").read_text().split("\n")
    assert "STAGING" in lines[0], f"{name}: header changed"
    out = [lines[0].replace("STAGING", "LIVE") + f" [generated from {name}.sql by .github/scripts/make-live-checks.py]"]
    marker = recorded = 0
    for line in lines[1:]:
        if MARKER_OLD in line:
            line = line.replace(MARKER_OLD, MARKER_NEW)
            marker += 1
        if line.strip().startswith(RECORDED):
            recorded += 1
            continue
        out.append(line)
    assert marker == 1, f"{name}: expected one marker row, found {marker}"
    assert recorded == (1 if name.endswith("postcheck") else 0), f"{name}: unexpected recorded rows {recorded}"
    text = "\n".join(out)
    assert "staging_meta" not in text.replace("to_regclass('staging_meta.applied') is null", ""), f"{name}: staging_meta still read"
    return text


def main() -> int:
    check = "--check" in sys.argv
    stale = []
    for name in ("launch1_preflight", "launch1_postcheck"):
        want = live_version(name)
        path = LIVE / f"{name}_live.sql"
        if check:
            if not path.exists() or path.read_text() != want:
                stale.append(str(path))
        else:
            path.write_text(want)
    if stale:
        print("not up to date (run python3 .github/scripts/make-live-checks.py):", ", ".join(stale))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
