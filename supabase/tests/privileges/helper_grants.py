#!/usr/bin/env python3
"""Internal database helpers that callers outside the database should not be able to execute (Paul, 10 Dec night).

  python3 supabase/tests/privileges/helper_grants.py inventory   write docs/security/INTERNAL-HELPERS.md and the draft
                                                                supabase/drafts/0144_internal_helper_grants.sql
  python3 supabase/tests/privileges/helper_grants.py check       regenerate and compare with the committed files

Read from a built local database (HELPER_DB, default club090: migrations 0001-0135 + drafts 0140-0143) and from the
client code that calls the database: the website and the apps of every version still in use or coming. Every name a
client can send is a CLIENT name:
  - int/pilot-26nov-staging (the 0.8.0 website and app), the staging website 62c3fefb, frozen candidate 9 (installed),
  - club/090-portal (this website) and club/090-native (the 0.9.0 app),
  any quoted function name in src/ or mobile/ (dynamic calls included: over-inclusive on purpose; a test file's name
  counts too).

A function NEEDS the grant of the role that calls it when any of these holds (computed to a fixed point):
  C  a client may call it (a client name);
  P  a row-level security policy uses it (policies run with the querying role's rights);
  V  a view, a column default or a check constraint uses it (they run as the querying role);
  I  a SECURITY INVOKER function that NEEDS the grant calls it (it runs with the caller's rights), or a trigger function
     of a table that anon or authenticated may write directly (the trigger runs as the writing role);
  G  it is a top-level operation that checks its own caller (no function calls it, and its body reads auth.uid() or is_admin():
     admin and support operations such as admin_set_club_owner or resolve_reconciliation_issue, meant to be called
     directly by a signed-in admin even where no page calls them yet);
  A  it is an operation of the 0.9.0 native contract (docs/club/090/08-NATIVE-CONTRACT.md), meant for the apps even
     where no client calls it yet.
A function called only from SECURITY DEFINER functions (which run as their owner), or only from triggers, does not.
Trigger functions are never callable through the API, but their grant is removed too (nothing needs it).

The draft revokes EXECUTE from public, anon and authenticated on every function that is executable by anon or
authenticated today and needs neither grant, and grants service_role explicitly (server code keeps working whatever
the default privileges were). It is NOT applied anywhere: helper_grants.sh proves it on a scratch copy.
"""
import json
import os
import re
import subprocess
import sys

DB = os.environ.get("HELPER_DB", "club090")
ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "../../.."))
DOC = os.path.join(ROOT, "docs/security/INTERNAL-HELPERS.md")
SQL = os.path.join(ROOT, "supabase/drafts/0144_internal_helper_grants.sql")
TREES = {"int/pilot-26nov-staging": "origin/int/pilot-26nov-staging", "staging website": "62c3fefb",
         "candidate 9": "56e79127847d7f3d6504a0e668ee46352c349baa", "club/090-portal": "HEAD",
         "club/090-native": "origin/club/090-native"}


def psql(sql):
    return subprocess.run(["sudo", "-u", "postgres", "psql", "-X", "-At", "-d", DB, "-c", sql],
                          capture_output=True, text=True, check=True).stdout


def git(*a):
    return subprocess.run(["git", "-C", ROOT, *a], capture_output=True, text=True).stdout


def client_names(names):
    pats = "\n".join(f'{q}{n}{q}' for n in names for q in ('"', "'", "`"))
    found, per = set(), {}
    for label, ref in TREES.items():
        # this branch's own commit is not recorded (the document is part of that commit: it could never match itself)
        sha = "this branch (HEAD)" if ref == "HEAD" else git("rev-parse", "--short=8", ref).strip()
        out = subprocess.run(["git", "-C", ROOT, "grep", "-hoF", "-f", "/dev/stdin", ref, "--", "src", "mobile"],
                             input=pats, capture_output=True, text=True).stdout
        got = {x.strip("\"'`") for x in out.split()}
        per[label] = (sha, len(got))
        found |= got
    return found, per


def load():
    fns = json.loads(psql("""select json_agg(x) from (
      select p.oid, p.proname as name, p.oid::regprocedure::text as sig, p.prosecdef as definer, p.provolatile as vol,
             p.prorettype = 'trigger'::regtype as trig, p.prosrc as src,
             has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth,
             coalesce(array_to_string(p.proacl, ' '), '(default: PUBLIC)') as acl
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
       where p.prokind in ('f', 'p') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')) x"""))
    pol = psql("select coalesce(string_agg(coalesce(qual, '') || ' ' || coalesce(with_check, ''), ' '), '') from pg_policies")
    # trigger functions of tables a client role may INSERT, UPDATE or DELETE directly (they run as that role)
    trig_direct = set(psql("""select distinct t.tgfoid from pg_trigger t where not t.tgisinternal and (
        has_table_privilege('authenticated', t.tgrelid, 'INSERT') or has_table_privilege('authenticated', t.tgrelid, 'UPDATE')
        or has_table_privilege('authenticated', t.tgrelid, 'DELETE') or has_table_privilege('anon', t.tgrelid, 'INSERT')
        or has_table_privilege('anon', t.tgrelid, 'UPDATE') or has_table_privilege('anon', t.tgrelid, 'DELETE'))""").split())
    # functions a view, a column default or a check constraint depends on (the catalogue records these)
    dep = set(psql("""select distinct d.refobjid from pg_depend d
                       where d.refclassid = 'pg_proc'::regclass and d.classid in ('pg_rewrite'::regclass, 'pg_attrdef'::regclass, 'pg_constraint'::regclass)""").split())
    return fns, pol, dep, trig_direct


def contract_ops():
    src = open(os.path.join(ROOT, "supabase/tests/club090/native_contract.py")).read()
    block = src[src.index("OPS = {"):src.index("}", src.index("OPS = {"))]
    return set(re.findall(r'"([a-z_][a-z0-9_]*)"', block.split(":", 1)[1]))


def classify(fns, pol, dep, clients, trig_direct):
    api = contract_ops()
    by = {f["oid"]: f for f in fns}
    calls = {f["oid"]: set() for f in fns}          # oid -> oids of functions whose body calls it
    for g in fns:
        body = g["src"] or ""
        for f in fns:
            if f["oid"] != g["oid"] and re.search(rf"\b{re.escape(f['name'])}\s*\(", body):
                calls[f["oid"]].add(g["oid"])
    why = {}
    for f in fns:
        r = []
        if f["name"] in clients: r.append("C")
        if f["name"] in api: r.append("A")
        if f["trig"] and str(f["oid"]) in trig_direct: r.append("W")
        if not f["trig"] and not calls[f["oid"]] and re.search(r"\b(auth\.uid|is_admin)\(\)", f["src"] or ""): r.append("G")
        # (11 Dec) an admin_* operation that checks is_admin() itself stays a top-level admin operation even when another
        # admin operation also calls it (0153's admin_set_club_owner_by_email calls admin_set_club_owner)
        elif not f["trig"] and f["name"].startswith("admin_") and re.search(r"\bis_admin\(\)", f["src"] or ""): r.append("G")
        if re.search(rf"\b{re.escape(f['name'])}\s*\(", pol): r.append("P")
        if str(f["oid"]) in dep: r.append("V")
        why[f["oid"]] = r
    changed = True
    while changed:                                   # I: an invoker caller that needs it passes the need on
        changed = False
        for f in fns:
            if "I" in why[f["oid"]]: continue
            if any(not by[g]["definer"] and why[g] for g in calls[f["oid"]]):
                why[f["oid"]].append("I"); changed = True
    return by, calls, why


def render(fns, by, calls, why, per):
    exposed = [f for f in fns if f["anon"] or f["auth"]]
    revoke = sorted((f for f in exposed if not why[f["oid"]]), key=lambda f: f["sig"])
    keep = [f for f in exposed if why[f["oid"]]]
    def callers(f):
        cs = sorted(by[g]["name"] + (" (definer)" if by[g]["definer"] else " (trigger)" if by[g]["trig"] else " (invoker)") for g in calls[f["oid"]])
        return ", ".join(cs[:6]) + (f", … {len(cs) - 6} more" if len(cs) > 6 else "") if cs else "none"
    L = ["# Internal database helpers: EXECUTE grants (draft, not applied)", "",
         "GENERATED by `supabase/tests/privileges/helper_grants.py inventory` from the local `club090` database (0001–0135 +",
         "drafts 0140–0143) and the client code of every version in use or coming. `helper_grants.py check` fails if either",
         "changes without this file. The draft `supabase/drafts/0144_internal_helper_grants.sql` is NOT applied anywhere.", "",
         "Client code searched (any quoted function name in `src/` or `mobile/`, dynamic calls included):", ""]
    for label, (sha, n) in per.items():
        L.append(f"- {label} `{sha}`: {n} function names")
    L += ["", f"Functions in `public` (not from an extension): {len(fns)}. Executable today by anon or authenticated: {len(exposed)}.",
          f"**Needed by a client role: {len(keep)}** (C client call, G top-level operation that checks its own caller, A 0.9.0 contract operation, P policy, V view/default/check, W trigger of a table a client role writes directly, I invoker caller that needs it).",
          f"**Internal, to be revoked from public, anon and authenticated: {len(revoke)}** (service_role granted explicitly).", "",
          "## To revoke", "", "| Function | Kind | Today | Called by |", "|---|---|---|---|"]
    for f in revoke:
        kind = "trigger" if f["trig"] else ("definer" if f["definer"] else "invoker") + ", " + {"s": "stable", "v": "volatile", "i": "immutable"}[f["vol"]]
        today = "+".join(x for x, y in (("anon", f["anon"]), ("authenticated", f["auth"])) if y)
        L.append(f"| `{f['sig']}` | {kind} | {today} | {callers(f)} |")
    L += ["", "## Kept (a client role needs them)", "", "| Function | Why | Today |", "|---|---|---|"]
    for f in sorted(keep, key=lambda f: f["sig"]):
        today = "+".join(x for x, y in (("anon", f["anon"]), ("authenticated", f["auth"])) if y)
        L.append(f"| `{f['sig']}` | {''.join(why[f['oid']])} | {today} |")
    doc = "\n".join(L) + "\n"
    S = ["-- 0144 (DRAFT, 10 Dec night) — internal database helpers: no EXECUTE for public, anon or authenticated.",
         "-- GENERATED by supabase/tests/privileges/helper_grants.py (see docs/security/INTERNAL-HELPERS.md for each function's",
         "-- callers). NOT applied anywhere; proved on a scratch copy by supabase/tests/privileges/helper_grants.sh. Every",
         "-- function below is called only by SECURITY DEFINER functions, triggers or nothing; none by a client, a policy, a",
         "-- view, a default, a check, or an invoker function that a client role runs. service_role keeps EXECUTE explicitly.",
         "-- Rollback: grant execute on each function to anon, authenticated (the grants they had: see the document).",
         "-- Review of #435, round 2 (WS5): this is the LAST step of 0.9.0 (stage s8, after 0153; the promotion proposal gives",
         "-- it the last file name). It is STRICT: a helper that does not exist makes the revoke fail (no skip, no notice), and",
         "-- the closing check fails the whole file unless (1) every helper below exists with no client EXECUTE and (2) the",
         "-- functions a client role can execute are EXACTLY the reviewed list (any missing or unintended grant: named, refused).",
         "-- Campaign IV (WS23): no BEGIN or COMMIT of its own. Every migration runs inside the applier's transaction together",
         "-- with its record (staging-db.yml: psql -1, the file and the staging_meta.applied insert); a COMMIT here ended that",
         "-- transaction early, so the record was written outside it. Apply with psql -1 (or the CLI's transaction)."]
    for f in revoke:
        S.append(f"revoke execute on function {f['sig']} from public, anon, authenticated; grant execute on function {f['sig']} to service_role;")
    lit = lambda xs: "array[" + ",\n    ".join("'" + x.replace("'", "''") + "'" for x in xs) + "]::text[]"
    S += ["do $$",
          "declare internal text[] := " + lit([f["sig"] for f in revoke]) + ";",
          "        kept text[] := " + lit(sorted(f["sig"] for f in keep)) + ";",
          "        missing text; granted text; unexpected text; absent text;",
          "begin",
          "  select string_agg(x, ', ') into missing from unnest(internal) x where to_regprocedure(x) is null;",
          "  select string_agg(x, ', ') into granted from unnest(internal) x where to_regprocedure(x) is not null",
          "     and (has_function_privilege('anon', to_regprocedure(x), 'execute') or has_function_privilege('authenticated', to_regprocedure(x), 'execute'));",
          "  select string_agg(s, ', ' order by s) into unexpected from (",
          "    select p.oid::regprocedure::text s from pg_proc p join pg_namespace n on n.oid = p.pronamespace",
          "     where n.nspname = 'public' and p.prokind in ('f', 'p')",
          "       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')",
          "       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))) q",
          "   where s <> all (kept);",
          "  select string_agg(x, ', ') into absent from unnest(kept) x where to_regprocedure(x) is null;",
          "  if missing is not null then raise exception '0144: internal helpers missing (wrong stage or order): %', missing; end if;",
          "  if granted is not null then raise exception '0144: internal helpers still executable by a client role: %', granted; end if;",
          "  if unexpected is not null then raise exception '0144: functions executable by a client role that the reviewed list does not have: %', unexpected; end if;",
          "  if absent is not null then raise exception '0144: reviewed client functions missing: %', absent; end if;",
          "end $$;"]
    return doc, "\n".join(S) + "\n", revoke, keep


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "check"
    fns, pol, dep, trig_direct = load()
    clients, per = client_names(sorted({f["name"] for f in fns}))
    by, calls, why = classify(fns, pol, dep, clients, trig_direct)
    doc, sql, revoke, keep = render(fns, by, calls, why, per)
    if mode == "inventory":
        os.makedirs(os.path.dirname(DOC), exist_ok=True)
        open(DOC, "w").write(doc); open(SQL, "w").write(sql)
        print(f"{len(revoke)} to revoke, {len(keep)} kept; wrote {os.path.relpath(DOC, ROOT)} and {os.path.relpath(SQL, ROOT)}")
        return 0
    if mode == "list":
        for f in revoke: print(f["sig"])
        return 0
    ok = os.path.exists(DOC) and open(DOC).read() == doc and os.path.exists(SQL) and open(SQL).read() == sql
    print("HELPER GRANTS INVENTORY: PASS" if ok else "HELPER GRANTS INVENTORY: FAIL (the database or a client changed: regenerate and review)")
    return 0 if ok else 1


sys.exit(main())
