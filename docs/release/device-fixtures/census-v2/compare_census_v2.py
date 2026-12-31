#!/usr/bin/env python3
"""Compare two fixture census v2 results (CSV downloads of fixture_census_v2_*.sql), BEFORE and AFTER an operation.

  python3 -I compare_census_v2.py before.csv after.csv [--expect-no-fixtures]

Verdict per table, then one line: PASS (every difference is explained) or FAIL (a real row changed or went without an
explanation). Explained differences, and only these:
  - fixture rows (direct or transitive) going away;
  - a heartbeat table (deletion_worker): its schedule columns are excluded from the hash already, so it must be equal;
  - a retention table: a real row may disappear only if its retention had run out by the AFTER census
    (its time + retention <= AFTER census time); rows that appear are reported as added (INFO), never as lost.
Anything else that differs in real rows is UNEXPLAINED. Reads only the two files; prints no row content (there is none).
"""
import csv
import re
import sys
from datetime import datetime, timedelta, timezone

INTERVAL = re.compile(r"^(\d+) days?$|^(\d\d):(\d\d):(\d\d)$")


def parse_ts(s):
    s = s.strip().replace(" ", "T")
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    m = re.match(r"^(.*[T]\d\d:\d\d:\d\d)(\.\d+)?([+-]\d\d(:?\d\d)?)?$", s)
    if not m:
        raise ValueError(f"not a time: {s!r}")
    frac = (m.group(2) or "")[:7].ljust(7, "0") if m.group(2) else ""
    tz = m.group(3) or "+00:00"
    if re.fullmatch(r"[+-]\d\d", tz):
        tz += ":00"
    return datetime.fromisoformat(m.group(1) + frac + tz)


def parse_keep(s):
    m = INTERVAL.match(s.strip())
    if not m:
        raise ValueError(f"not a retention interval: {s!r}")
    if m.group(1):
        return timedelta(days=int(m.group(1)))
    return timedelta(hours=int(m.group(2)), minutes=int(m.group(3)), seconds=int(m.group(4)))


def load(path):
    meta, tables, ret = {}, {}, {}
    with open(path, newline="") as f:
        for row in csv.DictReader(f):
            k, t = row["kind"], row["tbl"]
            if k == "M":
                meta[t] = row["at_or_keep"] or row["direct_fixture"]
            elif k == "T":
                tables[t] = (int(row["direct_fixture"]), int(row["transitive_fixture"]), int(row["other_rows"]), row["other_hash"])
            elif k == "R":
                ts, keep = row["at_or_keep"].rsplit("|", 1)
                ret.setdefault(t, []).append((row["other_hash"], parse_ts(ts), parse_keep(keep)))
            else:
                raise ValueError(f"unknown kind {k!r} in {path}")
    if "census_at" not in meta:
        raise ValueError(f"{path}: no census time (M census_at): not a census v2 result")
    return parse_ts(meta["census_at"]), meta, tables, ret


def main(argv):
    if len(argv) < 3:
        print(__doc__)
        return 2
    expect_none = "--expect-no-fixtures" in argv[3:]
    t0, m0, b, rb = load(argv[1])
    t1, m1, a, ra = load(argv[2])
    if t1 <= t0:
        print(f"FAIL  the AFTER census ({t1.isoformat()}) is not later than the BEFORE census ({t0.isoformat()})")
        return 1
    bad, notes = [], []
    if set(b) != set(a):
        bad.append(f"table set differs: only before {sorted(set(b) - set(a))}, only after {sorted(set(a) - set(b))}")
    for t in sorted(set(b) & set(a)):
        (bd, bt, bo, bh), (ad, at_, ao, ah) = b[t], a[t]
        if expect_none and (ad or at_):
            bad.append(f"{t}: fixture rows remain after ({ad} direct, {at_} transitive)")
        if t in rb or t in ra:
            before = {}
            for h, ts, keep in rb.get(t, []):
                before.setdefault(h, []).append((ts, keep))
            after = {}
            for h, ts, keep in ra.get(t, []):
                after[h] = after.get(h, 0) + 1
            expired, lost, added = 0, 0, 0
            for h, lst in before.items():
                gone = len(lst) - after.get(h, 0)
                for ts, keep in sorted(lst)[:max(gone, 0)]:
                    if ts + keep <= t1:
                        expired += 1
                    else:
                        lost += 1
            for h, n in after.items():
                added += max(n - len(before.get(h, [])), 0)
            if len(rb.get(t, [])) != bo or len(ra.get(t, [])) != ao:
                bad.append(f"{t}: retention lines do not match the table's real-row count (before {len(rb.get(t, []))}/{bo}, after {len(ra.get(t, []))}/{ao})")
            if lost:
                bad.append(f"{t}: {lost} real row(s) gone before their retention ran out (UNEXPLAINED)")
            if expired or added:
                notes.append(f"{t}: {expired} real row(s) expired by retention (time + retention <= after census), {added} added")
            continue
        if (bo, bh) != (ao, ah):
            bad.append(f"{t}: real rows changed (before {bo} {bh}, after {ao} {ah}) (UNEXPLAINED)")
        if bt or at_:
            notes.append(f"{t}: transitive fixture rows before {bt}, after {at_} (real-looking rows naming a fixture-owned row)")
    for n in notes:
        print(f"INFO  {n}")
    for x in bad:
        print(f"FAIL  {x}")
    print(("PASS" if not bad else "FAIL") + f"  before {t0.isoformat()}  after {t1.isoformat()}  tables {len(a)}")
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
