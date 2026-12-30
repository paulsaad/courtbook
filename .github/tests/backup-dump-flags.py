#!/usr/bin/env python3
"""Staging backup #38 (18 Dec): the schema dump must keep every line of every function body.

`supabase db dump` (schema) deletes every line starting with "--" unless --keep-comments is given, also inside function
bodies (Supabase CLI pg-dump.env.ts, EXTRA_SED=/^--/d); the restored copy then differs from the source and the backup's
own comparison (db-snapshot.sql, "security function code") rightly fails. Checks, on db-backup.yml as committed:
  F1 every schema dump (not --data-only, not --role-only) passes --keep-comments
  F2 the CLI version the workflow pins is the one supabase/tests/ops/cli_dump_rehearsal.sh rehearses (its fixtures)
  F3 that fixture is the script with the deleting sed (so the rehearsal reproduces the failure it guards)
Controls: each mutation of the workflow text below must make the named check fail.
"""
import pathlib, re, sys
ROOT = pathlib.Path(__file__).resolve().parents[2]
WF = (ROOT / ".github/workflows/db-backup.yml").read_text()
FX = ROOT / "supabase/tests/ops/fixtures"

def checks(wf):
    out = {}
    dumps = [l for l in wf.splitlines() if re.search(r"\bsupabase db dump\b", l) and not l.strip().startswith("#")]
    schema = [l for l in dumps if "--data-only" not in l and "--role-only" not in l]
    out["F1"] = bool(schema) and all(re.search(r"(^|\s)--keep-comments(\s|$)", l) for l in schema)
    m = re.search(r"supabase/setup-cli@[0-9a-f]{40}[^\n]*\n(?:[^\n]*\n){0,3}?\s*version:\s*([0-9.]+)", wf) \
        or re.search(r"\bversion:\s*([0-9]+\.[0-9]+\.[0-9]+)", wf)
    ver = m.group(1) if m else None
    out["F2"] = bool(ver) and (FX / f"supabase-cli-{ver}" / "dump_schema.sh").is_file()
    fx = FX / f"supabase-cli-{ver}" / "dump_schema.sh" if ver else None
    out["F3"] = bool(fx) and fx.is_file() and 'sed -E "${EXTRA_SED:-}"' in fx.read_text()
    return out

fails = 0
def expect(name, cond):
    global fails
    print(("ok    " if cond else "FAIL  ") + name); fails += 0 if cond else 1

got = checks(WF)
for k, d in [("F1", "every schema dump keeps comments (--keep-comments)"), ("F2", "the pinned CLI version is the rehearsed one"),
             ("F3", "the rehearsed script deletes '--' lines without the flag")]:
    expect(f"{k} {d}", got[k])
expect("control: --keep-comments removed -> F1 fails", not checks(WF.replace(" --keep-comments", ""))["F1"])
expect("control: another CLI version pinned -> F2 fails", not checks(re.sub(r"(version:\s*)3\.2\.0", r"\g<1>3.2.1", WF))["F2"])
# 28 Dec (shared snapshot): the data is dumped by the CLI 3.2.0 data script run directly (with --snapshot). It must be
# that script byte for byte, and the env must be the one `supabase db dump --data-only --use-copy -x …` builds.
SNAP = (ROOT / ".github/scripts/backup-snapshot-dump.sh").read_text()
expect("F4 the data script the workflow runs is the CLI 3.2.0 data script, byte for byte",
       (ROOT / ".github/scripts/supabase-cli-3.2.0-dump-data.sh").read_bytes() == (FX / "supabase-cli-3.2.0" / "dump_data.sh").read_bytes())
expect("F5 its env: INCLUDED_SCHEMAS='*', the CLI's data exclusions, the two -x tables, no --column-inserts (--use-copy), plus --snapshot",
       "INCLUDED_SCHEMAS='*'" in SNAP and "EXCL='information_schema|pg_*|graphql|graphql_public|pgsodium|pgsodium_masks|pgtle|repack|tiger|tiger_data|timescaledb_*|_timescaledb_*|topology|vault|etl|extensions|pgbouncer|realtime|supabase_migrations|_analytics|_realtime|_supavisor'" in SNAP
       and '--exclude-table \\"storage\\".\\"buckets_vectors\\" --exclude-table \\"storage\\".\\"vector_indexes\\" --snapshot=$snap' in SNAP
       and "column-inserts" not in SNAP.split("EXTRA_FLAGS=")[1].split("\n")[0])
expect("F6 the workflow no longer dumps data with `supabase db dump` (it would take its own snapshot)",
       not [l for l in WF.splitlines() if "supabase db dump" in l and "--data-only" in l and not l.strip().startswith("#")])
print(f"backup dump flags: {'PASS' if not fails else 'FAIL'} ({fails} failure(s))"); sys.exit(1 if fails else 0)
