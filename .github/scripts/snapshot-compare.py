#!/usr/bin/env python3
"""Compare a backup's source snapshot with its restored copy (db-snapshot.sql output, `key|value` per line).

  python3 -I .github/scripts/snapshot-compare.py <source.txt> <restored.txt> [<summary.md>]
  env BACKUP_SNAPSHOT: the exported snapshot id the source must have been read at (F-BK1); unset = not checked

Exit 0 only when the restored copy is proved equal to the source AND both snapshots are proved complete:

1. Well formed: every line `key|value`, one `|`, no empty key, no key twice. Counts (`rows`, `objects`,
   `inventory` numbers, the server version) are whole numbers; hashes are 32 lower-case hex digits (or `none` where
   the snapshot writes it for an empty set).
2. Complete, on EACH side, against the snapshot's own inventory (computed from the catalogue in the same statement):
   the number of `rows` lines = the tables counted; the number of `data public.` lines = the public tables; the
   number of lines and the hash of every key = what the inventory says. A cut-short, edited or partial file fails here
   even if the other side was cut short the same way.
3. Every fixed line present on both sides: the account, storage, schema, security and other lines the snapshot always
   writes (a missing schema or security object family can never pass as "equal").
4. Identity: both sides say which database and how they were read; they must be DIFFERENT databases (never a file
   compared with itself or the same database twice); the source must have been read in a read-only, repeatable-read
   transaction, at the backup's own exported snapshot when BACKUP_SNAPSHOT is given.
5. Equal: every other line has the same value on both sides. Tolerated, and only these: a newer server major version
   on the restored side; a table that exists only on the restored side, is empty, and is in a platform schema (auth,
   storage), never public. Sign-in data (auth.sessions, refresh tokens, …) is NOT tolerated any more: since F-BK1 the
   dump and the source counts come from one exported snapshot, so they are equal by construction (review 10 Dec).
"""
import hashlib
import os
import re
import sys

HEX = re.compile(r"^[0-9a-f]{32}$")
NUM = re.compile(r"^(0|[1-9][0-9]*)$")
FIXED = [
    "data auth.users (account columns)", "data auth.identities (account columns)", "data storage.buckets",
    "data storage.objects (records)", "objects public tables", "objects public functions", "objects public constraints",
    "security row-level security (public tables)", "security policies (public, storage)",
    "security table grants (anon, authenticated, service_role)", "security column grants (anon, authenticated, service_role)",
    "security function grants (anon, authenticated, service_role)", "security function code, definer, search_path",
    "security triggers (public)", "schema constraints (public)", "schema columns (public)", "other sequences (public)",
    "other server major version",
    # the core tables (also covered by the inventory; named so their absence says what is missing)
    "rows public.bookings", "data public.bookings", "rows public.payments", "data public.payments", "rows auth.users",
]
INVENTORY = ["inventory tables (public, auth, storage)", "inventory public tables hashed", "inventory lines", "inventory keys"]
IDENTITY = ["identity database", "identity read", "identity snapshot"]
NONE_OK = {"security column grants (anon, authenticated, service_role)", "other sequences (public)"}


def parse(path, side, errors):
    try:
        text = open(path, encoding="utf-8").read()
    except OSError as e:
        errors.append(f"{side}: cannot read the snapshot ({e.strerror})")
        return {}
    d = {}
    for n, line in enumerate(text.splitlines(), 1):
        if line == "":
            continue
        if line.count("|") != 1:
            errors.append(f"{side} line {n}: not one key|value pair")
            continue
        k, v = line.split("|")
        if not k:
            errors.append(f"{side} line {n}: empty key")
            continue
        if k in d:
            errors.append(f"{side}: key twice: {k}")
            continue
        d[k] = v
    return d


def well_formed(d, side, errors):
    for k, v in d.items():
        if k.startswith(("rows ", "objects ")) or k in ("other server major version", "inventory tables (public, auth, storage)",
                                                        "inventory public tables hashed", "inventory lines"):
            if not NUM.match(v):
                errors.append(f"{side}: not a count: {k}={v!r}")
        elif k.startswith(("data ", "security ", "schema ", "other ")) or k == "inventory keys":
            if not (HEX.match(v) or (v == "none" and k in NONE_OK)):
                errors.append(f"{side}: not a hash: {k}={v!r}")
        elif k.startswith("identity "):
            if not v:
                errors.append(f"{side}: empty identity line {k}")
        else:
            errors.append(f"{side}: unknown line {k}")


def complete(d, side, errors):
    for k in INVENTORY + IDENTITY:
        if k not in d:
            errors.append(f"{side}: REQUIRED LINE MISSING: {k}")
    for k in FIXED:
        if k not in d:
            errors.append(f"{side}: REQUIRED LINE MISSING: {k}")
    if any(k not in d for k in INVENTORY):
        return
    keys = sorted((k for k in d if not k.startswith(("inventory ", "identity "))), key=lambda k: k.encode())
    rows = sum(1 for k in keys if k.startswith("rows "))
    pub = sum(1 for k in keys if k.startswith("data public."))
    checks = [("tables counted", rows, d["inventory tables (public, auth, storage)"]),
              ("public tables hashed", pub, d["inventory public tables hashed"]),
              ("lines", len(keys), d["inventory lines"]),
              ("key hash", hashlib.md5(",".join(keys).encode()).hexdigest(), d["inventory keys"])]
    for what, got, said in checks:
        if str(got) != said:
            errors.append(f"{side}: INCOMPLETE SNAPSHOT: {what} {got}, its inventory says {said}")
    for k in keys:   # every public table both counted and hashed
        if k.startswith("rows public.") and "data public." + k[len("rows public."):] not in d:
            errors.append(f"{side}: INCOMPLETE SNAPSHOT: {k} has no data hash")


def identity(src, dst, errors):
    if any(k not in src or k not in dst for k in IDENTITY):
        return
    if src["identity database"] == dst["identity database"]:
        errors.append("WRONG SNAPSHOT IDENTITY: source and restored copy were read from the same database")
    if src["identity read"] != "repeatable read:on":
        errors.append(f"WRONG SNAPSHOT IDENTITY: the source was not read in one read-only repeatable-read transaction ({src['identity read']})")
    want = os.environ.get("BACKUP_SNAPSHOT", "")
    if want and src["identity snapshot"] != want:
        errors.append(f"WRONG SNAPSHOT IDENTITY: the source was read at snapshot {src['identity snapshot']}, not the backup's {want}")


def compare(src, dst, errors, rows_out):
    different = 0
    for k in sorted(set(src) | set(dst), key=lambda k: k.encode()):
        if k.startswith(("inventory ", "identity ")):
            continue
        a, b = src.get(k, "MISSING"), dst.get(k, "MISSING")
        mark = "ok"
        if a != b:
            if k == "other server major version" and NUM.match(a) and NUM.match(b) and int(b) >= int(a):
                mark = f"newer Postgres on the restore side ({b} >= {a})"
            elif a == "MISSING" and b == "0" and re.match(r"^rows (auth|storage)\.", k):
                mark = "empty table that only the newer local platform has"
            else:
                mark = "DIFFERENT"
                different += 1
        rows_out.append((k, a, b))
        if mark != "ok":
            print(f"{mark}: {k} source={a} restored={b}")
    return different


def main():
    if len(sys.argv) < 3:
        print("usage: snapshot-compare.py <source.txt> <restored.txt> [<summary.md>]", file=sys.stderr)
        return 2
    errors = []
    src = parse(sys.argv[1], "source", errors)
    dst = parse(sys.argv[2], "restored", errors)
    for d, side in ((src, "source"), (dst, "restored")):
        well_formed(d, side, errors)
        complete(d, side, errors)
    identity(src, dst, errors)
    rows_out = []
    different = compare(src, dst, errors, rows_out)
    if len(sys.argv) > 3:
        with open(sys.argv[3], "a", encoding="utf-8") as f:
            f.write("| check | source | restored |\n| --- | --- | --- |\n")
            for k, a, b in rows_out:
                f.write(f"| {k} | {a} | {b} |\n")
    for e in errors:
        print(e)
    print(f"{len(rows_out)} checks compared, {different} different, {len(errors)} completeness or identity problems")
    if different or errors:
        return 1
    print("RESTORE VERIFIED: both snapshots complete by their own inventory; every row count, data hash (public tables, "
          "accounts, storage records), security setting and schema fingerprint matches")
    return 0


sys.exit(main())
