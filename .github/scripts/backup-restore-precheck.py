#!/usr/bin/env python3
"""Before restoring a backup: every table and column the data dump writes must exist once roles.sql and schema.sql
are loaded into the local restore database.

  python3 -I .github/scripts/backup-restore-precheck.py <backup dir> <local database URL> [<source versions file>]

The data dump (Supabase CLI, --use-copy) writes each table as a `COPY "schema"."table" ("col", …) FROM stdin;` line
followed by its rows up to a `\\.` line. Only those COPY lines are read: they hold identifiers (schema, table and column
names), never values. Row lines are skipped by state, so a value that happens to look like a COPY line is never read
as one. A COPY line in an unexpected form, or a dump with no COPY line, stops the check (it never skips).

roles.sql and schema.sql are loaded in one transaction that is rolled back, the local columns are read from
information_schema in that same transaction (identifiers only), and the database is left as it was for the restore.

It fails, before any restore, when a table or a column the dump writes is missing. For a Supabase-managed schema
(auth, storage, …) that means the source runs a newer platform version than the local stack; the message names the
schema, table and columns, and the platform migration versions on both sides when given, so the local service version
can be pinned to match. Nothing is skipped or loosened: the restore and its comparison stay exact.
Exit 0 with a one-line summary, 1 with the list of what is missing, 2 if the dump or the database cannot be read.
"""
import os
import re
import subprocess
import sys

IDENT = r'(?:"(?:[^"]|"")+"|[a-z_][a-z0-9_$]*)'
COPY = re.compile(rf'^COPY ({IDENT})\.({IDENT}) (?:\((.*)\) )?FROM stdin;$')
COL = re.compile(IDENT)
MARK = "precheck-column"
# schemas whose tables the Supabase services create (not schema.sql); a gap there is a platform version difference
MANAGED = {"auth", "storage", "realtime", "supabase_functions", "_realtime", "net", "pgsodium", "vault", "graphql",
           "supabase_migrations", "extensions", "cron", "pgbouncer"}


def unquote(q: str) -> str:
    return q[1:-1].replace('""', '"') if q.startswith('"') else q


def copy_targets(path: str):
    """[(schema, table, [columns])] from the COPY lines only; row lines are skipped by state."""
    out, in_rows = [], False
    with open(path, encoding="utf-8", errors="replace") as f:
        for n, raw in enumerate(f, 1):
            line = raw.rstrip("\n")
            if in_rows:
                if line == "\\.":
                    in_rows = False
                continue
            if not line.startswith("COPY "):
                continue
            m = COPY.match(line)
            if not m:
                print(f"::error::data.sql line {n}: a COPY line in an unexpected form. Nothing was restored or kept.")
                sys.exit(2)
            cols = [unquote(c) for c in COL.findall(m.group(3))] if m.group(3) else []
            out.append((unquote(m.group(1)), unquote(m.group(2)), cols))
            in_rows = True
    if in_rows:
        print("::error::data.sql ends inside a COPY block (truncated dump). Nothing was restored or kept.")
        sys.exit(2)
    return out


def hide(text: str) -> str:
    """the restore step's redaction: quoted text and key values hidden"""
    text = re.sub(r'"[^"]*"', '"…"', text)
    text = re.sub(r"'[^']*'", "'…'", text)
    return re.sub(r"=\([^)]*\)", "=(…)", text)[:160]


def local_columns(backup: str, url: str):
    """columns that exist once roles.sql and schema.sql are loaded; the transaction is rolled back"""
    q = (f"select '{MARK}' || chr(9) || table_schema || chr(9) || table_name || chr(9) || column_name "
         "from information_schema.columns where table_schema not in ('pg_catalog', 'information_schema')")
    r = subprocess.run(["psql", url, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1",
                        "-c", "BEGIN", "-f", os.path.join(backup, "roles.sql"), "-f", os.path.join(backup, "schema.sql"),
                        "-c", q, "-c", "ROLLBACK"], capture_output=True, text=True)
    if r.returncode != 0:
        err = next((l for l in r.stderr.splitlines() if "ERROR" in l or "FATAL" in l), "no error line")
        print("::error::roles.sql and schema.sql could not be loaded locally (quoted text hidden):")
        print(f"  {hide(err)}")
        sys.exit(2)
    cols = {}
    for line in r.stdout.splitlines():
        p = line.split("\t")
        if len(p) == 4 and p[0] == MARK:
            cols.setdefault((p[1], p[2]), set()).add(p[3])
    if not cols:
        print("::error::No local columns could be read.")
        sys.exit(2)
    return cols


LEDGER = (("auth.schema_migrations latest", "select max(version)::text from auth.schema_migrations"),
          ("auth.schema_migrations rows", "select count(*) from auth.schema_migrations"),
          ("storage.migrations latest", "select name from storage.migrations order by id desc limit 1"),
          ("storage.migrations rows", "select count(*) from storage.migrations"))
SERVICE = {"auth": "gotrue", "storage": "storage"}


def local_versions(url: str):
    out = {}
    for k, q in LEDGER:
        r = subprocess.run(["psql", url, "-X", "-At", "-c", q], capture_output=True, text=True)
        out[k] = r.stdout.strip() if r.returncode == 0 and r.stdout.strip() else "unreadable"
    return out


def main() -> None:
    if len(sys.argv) < 3:
        print("usage: backup-restore-precheck.py <backup dir> <local URL> [<source versions file>]")
        sys.exit(2)
    backup, url = sys.argv[1], sys.argv[2]
    try:
        targets = copy_targets(os.path.join(backup, "data.sql"))
    except OSError:
        print("::error::The data dump could not be read.")
        sys.exit(2)
    if not targets:
        print("::error::The data dump has no COPY line. Nothing was restored or kept.")
        sys.exit(2)
    local = local_columns(backup, url)
    problems, managed = [], True
    for s, t, cols in targets:
        have = local.get((s, t))
        if have is None:
            problems.append(f"{s}.{t}: table missing locally")
        elif [c for c in cols if c not in have]:
            problems.append(f"{s}.{t}: column(s) missing locally: {', '.join(c for c in cols if c not in have)}")
        else:
            continue
        managed = managed and s in MANAGED
    # The platform migration ledgers (auth.schema_migrations, storage.migrations) are not in the data dump: the local
    # services write their own. They must equal the source's, or the final comparison fails on their row counts.
    src, loc, ledger, unread = {}, {}, [], []
    if len(sys.argv) > 3:
        try:
            with open(sys.argv[3]) as f:
                src = dict(l.rstrip("\n").split("|", 1) for l in f if "|" in l)
        except OSError:
            src = {}
        loc = local_versions(url)
        for k, _ in LEDGER:
            a, b = src.get(k, "unreadable"), loc[k]
            if a == "unreadable" or b == "unreadable":
                unread.append(k)
            elif a != b:
                ledger.append(k.split(".")[0])
    else:
        unread = [k for k, _ in LEDGER]
    ledger = sorted(set(ledger))
    if not problems and not ledger:
        cols = (f"restore precheck: all {len(targets)} tables in the data dump, and every column they write, "
                "exist locally after roles and schema; ")
        if not unread:
            print(cols + "the platform migration ledgers match the source")
        else:
            # not a failure on its own (the final comparison still compares the ledger row counts), but never "match"
            print(cols + "the platform migration ledgers were NOT fully compared (could not read: "
                  + ", ".join(unread) + "); the final comparison still checks their row counts")
        return
    if problems:
        print(f"::error::The local restore database lacks what the data dump writes ({len(problems)} table(s)):")
        for p in problems:
            print(f"  {p}")
    if ledger:
        print("::error::The local platform services are not at the source's version (their migration ledgers differ): "
              + ", ".join(f"{x} (pin supabase/.temp/{SERVICE[x]}-version)" for x in ledger))
    for k, _ in LEDGER:
        if src or loc:
            print(f"  {k}: source {src.get(k, '?')}, local {loc.get(k, '?')}")
    if not problems or managed:
        print("Every gap is in a Supabase-managed schema: the source runs a newer platform version than the local stack. "
              "Pin the local service to the source's version (supabase/.temp/<service>-version in the start step).")
    else:
        print("A gap is outside the Supabase-managed schemas: schema.sql does not create what data.sql writes "
              "(a dump mismatch). Investigate before rerunning.")
    print("Nothing was restored or kept.")
    sys.exit(1)


if __name__ == "__main__":
    main()
