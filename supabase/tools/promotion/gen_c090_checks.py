#!/usr/bin/env python3
"""Generates the read-only preflight and postcheck of each 0.9.0 migration (0136-0149) for staging-db.yml's apply step:
supabase/live/c090_<n>_preflight.sql and supabase/live/c090_<n>_postcheck.sql. Rows: item|detail|OK or STOP (run-check.sh
mode 'status'). Nothing here writes to a database.

  python3 supabase/tools/promotion/gen_c090_checks.py          write the 28 files
  python3 supabase/tools/promotion/gen_c090_checks.py --check  exit 1 if a written file differs from what would be generated

Source of truth: docs/club/090/backend-manifest-090.json (draft -> migration, sha256). Every function a file defines is
read from the draft itself, so a postcheck can never list a function the file does not create.
"""
import json, os, re, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
MANIFEST = os.path.join(ROOT, "docs/club/090/backend-manifest-090.json")
OUT = os.path.join(ROOT, "supabase/live")

# The 0.8.0 device fixtures (dfx-080) and the reviewed 0.9.0 club fixture marks: a 0.9.0 migration never runs while an
# 0.8.0 fixture account or club exists (Paul, 12 Dec: no 0.9.0 work until the 0.8.0 fixtures are removed and verified).
FX080_USERS = r"^de00000[a-e]-0000-4000-8000-0000000000d[a-e]$"
FX080_CLUBS = r"^de0000c[12]-0000-4000-8000-0000000000c[12]$"


def q(s):
    return "'" + s.replace("'", "''") + "'"


def functions(path):
    names = set()
    for m in re.finditer(r"(?im)^create (?:or replace )?function\s+(?:public\.)?([a-z_0-9]+)\s*\(", open(path).read()):
        names.add(m.group(1))
    return sorted(names)


def tables(path):
    return [m.group(1) for m in re.finditer(r"(?im)^create table (?:if not exists )?(?:public\.)?([a-z_0-9]+)", open(path).read())]


def kept_count(path):
    body = open(path).read()
    m = re.search(r"kept text\[\] := array\[(.*?)\]::text\[\]", body, re.S)
    return len(re.findall(r"'[^']*'", m.group(1)))


def internal_list(path):
    body = open(path).read()
    m = re.search(r"internal text\[\] := array\[(.*?)\]::text\[\]", body, re.S)
    return re.findall(r"'([^']*)'", m.group(1))


def row(item, detail, cond):
    return f"select {q(item)}, ({detail})::text, case when {cond} then 'OK' else 'STOP' end"


def preflight(num, prev, slug, extra):
    rows = [
        row(f"{prev} applied first", f"coalesce((select string_agg(name, ', ') from staging_meta.applied where name like '{prev}\\_%'), 'not applied')",
            f"exists (select 1 from staging_meta.applied where name like '{prev}\\_%')"),
        row(f"{num} not applied yet", f"(select count(*) from staging_meta.applied where name like '{num}\\_%')",
            f"not exists (select 1 from staging_meta.applied where name like '{num}\\_%')"),
        row("nothing later recorded", f"coalesce((select string_agg(name, ', ') from staging_meta.applied where name > '{num}'), 'none')",
            f"not exists (select 1 from staging_meta.applied where name > '{num}')"),
        row("push is off (push_delivery)", "coalesce((select value from app_settings where key = 'push_delivery'), 'missing')",
            "coalesce((select value from app_settings where key = 'push_delivery'), 'off') = 'off'"),
        row("push is not active (nothing sent in the last day)", "(select count(*) from push_outbox where sent_at > now() - interval '1 day')",
            "not exists (select 1 from push_outbox where sent_at > now() - interval '1 day')"),
        row("no club outside the demo takes money online", "(select count(*) from clubs where payment_mode = 'fee_online' and not coalesce(is_demo, false))",
            "not exists (select 1 from clubs where payment_mode = 'fee_online' and not coalesce(is_demo, false))"),
        row("no real online payment in the last day", "(select count(*) from payments where provider <> 'simulated' and created_at > now() - interval '1 day')",
            "not exists (select 1 from payments where provider <> 'simulated' and created_at > now() - interval '1 day')"),
        row("legacy booking doors closed", "coalesce((select value from app_settings where key = 'legacy_booking'), 'missing')",
            "coalesce((select value from app_settings where key = 'legacy_booking'), 'refused') = 'refused'"),
        row("no 0.8.0 device fixture account (dfx-080 removed and verified first)", f"(select count(*) from auth.users where id::text ~ {q(FX080_USERS)})",
            f"not exists (select 1 from auth.users where id::text ~ {q(FX080_USERS)})"),
        row("no 0.8.0 device fixture club", f"(select count(*) from clubs where id::text ~ {q(FX080_CLUBS)})",
            f"not exists (select 1 from clubs where id::text ~ {q(FX080_CLUBS)})"),
        row("quiet: no other transaction open for over 60 s",
            "(select count(*) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend' and xact_start < now() - interval '60 seconds')",
            "not exists (select 1 from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend' and xact_start < now() - interval '60 seconds')"),
        row("quiet: no session waiting for a lock", "(select count(*) from pg_locks where not granted)", "not exists (select 1 from pg_locks where not granted)"),
    ]
    rows += extra
    return f"-- {num} {slug}: preflight, read only (GENERATED by supabase/tools/promotion/gen_c090_checks.py; prepared, never run).\n-- Rows: item|detail|OK or STOP. A STOP means nothing is applied.\n" + "\nunion all ".join(rows) + ";\n"


def postcheck(num, name, slug, draft, extra):
    fns = functions(draft)
    tbl = tables(draft)
    arr = "array[" + ", ".join(q(f) for f in fns) + "]::text[]"
    rows = [
        row(f"{name} recorded", f"(select count(*) from staging_meta.applied where name = {q(name)})",
            f"exists (select 1 from staging_meta.applied where name = {q(name)})"),
        row("nothing later recorded", f"coalesce((select string_agg(name, ', ') from staging_meta.applied where name > {q(name)}), 'none')",
            f"not exists (select 1 from staging_meta.applied where name > {q(name)})"),
    ]
    if fns:
        rows.append(row(f"every function the file defines exists ({len(fns)})",
                        f"coalesce((select string_agg(f, ', ') from unnest({arr}) f where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f)), 'all present')",
                        f"not exists (select 1 from unnest({arr}) f where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = f))"))
    for t in tbl:
        rows.append(row(f"table {t} exists, row security on, no client grant",
                        f"coalesce((select relrowsecurity::text from pg_class where oid = to_regclass('public.{t}')), 'missing')",
                        f"to_regclass('public.{t}') is not null and (select relrowsecurity from pg_class where oid = to_regclass('public.{t}')) "
                        f"and not has_table_privilege('anon', 'public.{t}', 'insert,update,delete,truncate') "
                        f"and not has_table_privilege('authenticated', 'public.{t}', 'insert,update,delete,truncate')"))
    rows += [
        row("0.8.0 booking still callable by players (reserve_quoted)",
            "(select count(*) from pg_proc where proname = 'reserve_quoted')",
            "exists (select 1 from pg_proc p where p.proname = 'reserve_quoted' and has_function_privilege('authenticated', p.oid, 'execute'))"),
        row("legacy booking doors still closed", "coalesce((select value from app_settings where key = 'legacy_booking'), 'missing')",
            "coalesce((select value from app_settings where key = 'legacy_booking'), 'refused') = 'refused' and not legacy_booking_allowed()"),
        row("push still off", "coalesce((select value from app_settings where key = 'push_delivery'), 'missing')",
            "coalesce((select value from app_settings where key = 'push_delivery'), 'off') = 'off'"),
    ]
    rows += extra
    return f"-- {num} {slug}: postcheck, read only (GENERATED by supabase/tools/promotion/gen_c090_checks.py; prepared, never run).\n-- Rows: item|detail|OK or STOP. A STOP after the apply means: the file IS applied; stop and report.\n" + "\nunion all ".join(rows) + ";\n"


def extras(num, draft):
    pre, post = [], []
    if num == "0136":
        pre.append(row("information: club members with the old role 'staff' (they become managers)", "(select count(*) from club_staff where role = 'staff')", "true"))
        post += [row("admin club changes refused (D-A1)", "coalesce((select value from app_settings where key = 'club090.admin_club_changes'), 'missing')",
                     "(select value from app_settings where key = 'club090.admin_club_changes') = 'refused'"),
                 row("no member left with the old role 'staff'", "(select count(*) from club_staff where role = 'staff')",
                     "not exists (select 1 from club_staff where role = 'staff')"),
                 row("no owner chosen by the migration", "(select count(*) from club_staff where role = 'owner')",
                     "not exists (select 1 from club_staff where role = 'owner')")]
    if num == "0137":
        post += [row("club_money_day_visible is server only", "(select count(*) from pg_proc where proname = 'club_money_day_visible')",
                     "not exists (select 1 from pg_proc p where p.proname = 'club_money_day_visible' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))"),
                 row("no client can read the ledger or drawers directly", "''",
                     "not has_table_privilege('authenticated', 'public.club_ledger', 'select') and not has_table_privilege('authenticated', 'public.cash_sessions', 'select') "
                     "and not has_table_privilege('anon', 'public.club_ledger', 'select') and not has_table_privilege('anon', 'public.cash_sessions', 'select')")]
    if num == "0139":
        post.append(row("no-show undo window set", "coalesce((select value from app_settings where key = 'club090.no_show_undo_hours'), 'missing')",
                        "exists (select 1 from app_settings where key = 'club090.no_show_undo_hours')"))
    if num == "0141":
        post += [row("column bookings.customer_removed_at exists", "''", "exists (select 1 from pg_attribute where attrelid = 'public.bookings'::regclass and attname = 'customer_removed_at' and not attisdropped)"),
                 row("every former-player booking marked removed", "(select count(*) from bookings where player_id is null and guest_name = 'Former player' and customer_removed_at is null)",
                     "not exists (select 1 from bookings where player_id is null and guest_name = 'Former player' and customer_removed_at is null)")]
    if num == "0144":
        post.append(row("shortening an overpaid booking is refused (D-SH1)", "coalesce((select value from app_settings where key = 'club090.shorten_overpaid'), 'missing')",
                        "(select value from app_settings where key = 'club090.shorten_overpaid') = 'refuse'"))
    if num == "0148":
        pre.append(row("information: clubs that will be marked approved (in service before 0.9.0)", "(select count(*) from clubs where true)", "true"))
        post += [row("every club approved (none left unapproved by the transition)", "(select count(*) from clubs where approved_at is null)",
                     "not exists (select 1 from clubs where approved_at is null)"),
                 row("transition mark only on the clubs approved by the transition", "(select count(*) from clubs where in_service_before_090)",
                     "not exists (select 1 from clubs where in_service_before_090 is distinct from coalesce(approval_reason = 'in service before 0.9.0 onboarding (0153)', false))")]
    if num == "0149":
        n = kept_count(draft)
        internal = internal_list(draft)
        iarr = "array[" + ", ".join(q(x) for x in internal) + "]::text[]"
        pre.append(row("information: functions a client role can execute now (the file refuses unless they become exactly the reviewed list)",
                       "(select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))", "true"))
        post += [row(f"functions a client role can execute: exactly the reviewed {n}",
                     "(select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))",
                     f"(select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) = {n}"),
                 row(f"no internal helper executable by a client role ({len(internal)})",
                     f"coalesce((select string_agg(x, ', ') from unnest({iarr}) x where to_regprocedure(x) is null or has_function_privilege('anon', to_regprocedure(x), 'execute') or has_function_privilege('authenticated', to_regprocedure(x), 'execute')), 'none')",
                     f"not exists (select 1 from unnest({iarr}) x where to_regprocedure(x) is null or has_function_privilege('anon', to_regprocedure(x), 'execute') or has_function_privilege('authenticated', to_regprocedure(x), 'execute'))")]
    return pre, post


def plan():
    m = json.load(open(MANIFEST))
    out, prev = [], m["base"]
    for f in m["files"]:
        name = os.path.basename(f["migration"])
        num, slug = name[:4], name[5:-4].replace("_", " ")
        src = os.path.join(ROOT, f["draft"])
        if not os.path.exists(src):   # a promoted tree: the same bytes under the migration name
            src = os.path.join(ROOT, f["migration"])
        out.append((num, prev, name, slug, src))
        prev = num
    return out


def render():
    files = {}
    for num, prev, name, slug, draft in plan():
        pre, post = extras(num, draft)
        files[f"c090_{num}_preflight.sql"] = preflight(num, prev, slug, pre)
        files[f"c090_{num}_postcheck.sql"] = postcheck(num, name, slug, draft, post)
    return files


if __name__ == "__main__":
    files = render()
    if "--check" in sys.argv:
        bad = [n for n, body in files.items() if not os.path.exists(os.path.join(OUT, n)) or open(os.path.join(OUT, n)).read() != body]
        print("c090 checks: " + ("up to date" if not bad else "DIFFER: " + ", ".join(bad)))
        sys.exit(1 if bad else 0)
    for n, body in files.items():
        open(os.path.join(OUT, n), "w").write(body)
    print(f"wrote {len(files)} files")
