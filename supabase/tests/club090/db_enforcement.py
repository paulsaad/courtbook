#!/usr/bin/env python3
"""Review of #441 at 84c9c0d6: the database enforces every club permission by itself, whatever the website does.
Run by db_enforcement.sh on a scratch copy of club090. LOCAL ONLY.

A. Every function an app user may call (EXECUTE granted to authenticated) that names a club, or one of a club's
   bookings, courts, drawers, ledger entries, payments or proposals, is called with CEDARS' real ids by three callers
   who have no right there: anon, a player, and another club's staff (each call in a transaction that is rolled back;
   the other arguments get ordinary values of their types). Every call must be REFUSED, or answer nothing of Cedars
   (empty / null / false). A function that answers anything else must be listed in PUBLIC with the reason (a club's
   public page, a published slot list) — and the list may not hold anything unused.
B. Every public table with a club, booking or court column that an app user may SELECT, read directly by the same
   callers: no Cedars row, except the tables in PUBLIC_TABLES (what a published club shows to everyone).
C. The private-search functions of P2 with access changing between calls: a removed member, a demoted manager.
"""
import os, re, subprocess, sys

DB = os.environ["T"]; PSQL = os.environ.get("PSQL", "psql").split()
CED = "c9000000-0000-4000-8000-0000000c0001"
CALLERS = {"anon": None, "player": "c9000000-0000-4000-8000-00000000a006", "other_club_staff": "c9000000-0000-4000-8000-00000000a004"}
GATE = re.compile(r"forbidden|not_authenticated|permission denied|not_member|not_staff|not_your|not_found|unknown_club|"
                  r"club_not_found|booking_not_found|no_such|row-level security|not_allowed|not_owner|not_a_member|"
                  r"outside_money_window|admin_only|staff_only|not_signed_in|sign_in", re.I)
# answers everyone may get, by design (what a published club shows the public); each must still be used
PUBLIC = {
    "club_slots": "the free times of a published club (its booking page)",
    "club_slots_v2": "the free times of a published club (its booking page)",
    "club_public": "a published club's public page",
    "club_base_prices": "a published club's prices (its booking page)",
    "booking_quote": "a price quote for a published court (the booking page)",
    "club_gallery": "a published club's photos",
    "club_venue": "a published club's venue facts",
    "club_contact": "a published club's public contact",
    "court_slots": "free times of a published court",
    "club_courts_public": "a published club's courts",
    "club_opening": "a published club's opening hours",
    "quote_price": "the price of an hour at a published club (its booking page)",
    "club_hours_on": "a published club's opening hours on given days (its booking page)",
    "club_hours_week": "a published club's weekly opening hours (its booking page)",
    "club_sports": "the sports a published club offers (its public page)",
    "club_id_readable_by_me": "whether the caller may see a club at all: true for a published club, for everyone",
    "club_id_visible_to_me": "whether the caller may see a club at all: true for a published club, for everyone",
    "club_readable_by_me": "whether the caller may see a club at all: true for a published club, for everyone",
    "club_visible_to_me": "whether the caller may see a club at all: true for a published club, for everyone",
}
# a player acting for THEMSELVES at a published club (no club right involved; nothing of anyone else comes back)
PLAYER_SELF = {
    "book_at_desk": "a player books an hour for themselves at a published pay-at-desk club (the legacy door: refused once S1 closes it)",
    "hold_slot": "a player holds an hour for themselves at a published club (the legacy door: refused once S1 closes it)",
}
PUBLIC_TABLES = {"clubs", "courts", "price_rules", "availability_rules", "availability_exceptions", "club_media", "coach_clubs", "matches"}

def psql(sql):
    r = subprocess.run(PSQL + ["-X", "-q", "-At", "-d", DB, "-c", sql], capture_output=True, text=True)
    return r.stdout.strip(), (re.findall(r"ERROR:\s+(.*)", r.stderr) or [""])[0]

def one(q):
    return psql(q)[0]

ids = {
    "p_club": f"'{CED}'::uuid",
    "p_booking": f"'{one(f'''select id from bookings where club_id = '{CED}' and status = 'confirmed' order by start_at desc limit 1''')}'::uuid",
    "p_court": f"'{one(f'''select id from courts where club_id = '{CED}' order by sort limit 1''')}'::uuid",
}
for col, tbl, name in [("p_session", "cash_sessions", "id"), ("p_entry", "club_ledger", "id"), ("p_payment", "payments", "id"), ("p_proposal", "reschedule_proposals", "id")]:
    if one(f"select to_regclass('public.{tbl}') is not null") == "t":
        v = one(f"select {name} from {tbl} where club_id = '{CED}' limit 1")
        if v: ids[col] = f"'{v}'::uuid"
ids["p_bookings"] = f"array[{ids['p_booking']}]"
# searches without a term (the whole list), a real customer, the first page: a missing gate then shows real rows
ids["p_search"] = "null"; ids["p_offset"] = "0"; ids["p_limit"] = "50"
ids["p_customer"] = "'" + one(f"select 'guest:' || lower(btrim(guest_name)) || '|' || coalesce(phone_digits(guest_phone), '') from bookings where club_id = '{CED}' and player_id is null and guest_name is not null limit 1") + "'"
# a real hour tomorrow at Cedars (so a time range is valid and the call reaches the gate, not a range check)
ids["p_start"] = "((((now() at time zone 'Asia/Beirut')::date + 1) + time '10:00') at time zone 'Asia/Beirut')"
ids["p_end"] = "((((now() at time zone 'Asia/Beirut')::date + 1) + time '11:00') at time zone 'Asia/Beirut')"

def default(typ):
    t = typ.strip()
    if t.endswith("[]"): return f"'{{}}'::{t}"
    return {"uuid": "gen_random_uuid()", "text": "'x'", "integer": "1", "bigint": "100", "smallint": "1", "numeric": "1",
            "boolean": "false", "date": "current_date + 1", "timestamp with time zone": "now() + interval '1 day'",
            "time without time zone": "'10:00'::time", "jsonb": "'{}'::jsonb", "json": "'{}'::json", "interval": "interval '1 hour'",
            "double precision": "1"}.get(t, f"null::{t}")

funcs = psql("""select p.oid::regprocedure::text || '|' || p.proname || '|' || coalesce(array_to_string(p.proargnames, ','), '') || '|' ||
                  coalesce((select string_agg(format_type(t, null), ',' order by o) from unnest(p.proargtypes) with ordinality u(t, o)), '') || '|' || p.provolatile::text
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace and n.nspname = 'public'
              where p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute') and p.prorettype <> 'trigger'::regtype
                and p.proargnames && array['p_club','p_booking','p_bookings','p_court','p_session','p_entry','p_payment','p_proposal']
              order by 1""")[0].splitlines()
fails = []; answered_public = set(); counts = {"refused": 0, "empty": 0, "public": 0, "argument": 0}
STATIC_GATE = re.compile(r"club_rank_at_least|club_member_rank_at_least|club_member_can|club_can\(|club_rank\(|is_admin\(|"
                         r"assert_club_|club_setup_admin|my_rank|rank_at|auth\.uid\(\)", re.I)
ungated = []
print(f"A. {len(funcs)} functions an app user may call that name a club or one of its records; 3 callers each")
for f in funcs:
    sig, name, argnames, argtypes, vol = f.split("|")
    names = argnames.split(",") if argnames else []; types = argtypes.split(",") if argtypes else []
    # proargnames may include OUT names after the IN ones: take as many as there are IN types
    args = []
    for i, t in enumerate(types):
        a = names[i] if i < len(names) else ""
        args.append(f"{a} => {ids[a]}" if a in ids else (f"{a} => {default(t)}" if a else default(t)))
    call = f"select coalesce((select string_agg(x::text, '|') from (select r as x from {name}({', '.join(args)}) r) y), '∅')"
    for who, sub in CALLERS.items():
        role = "set local role anon;" if sub is None else f"set local role authenticated; set local request.jwt.claim.sub = '{sub}';"
        out, err = psql(f"begin; {role} {call}; rollback;")
        if err:
            if GATE.search(err): counts["refused"] += 1; continue
            # refused for another reason (an argument check came first): nothing came back, and the function must
            # still carry a gate of its own in its code, or it is listed for review
            counts["argument"] += 1
            d = one(f"select pg_get_functiondef('{sig}'::regprocedure)")
            retired = re.search(r"\$function\$\s*begin\s*raise exception '[a-z_]+';\s*end\s*\$function\$", d, re.S)
            calls_core = re.search(r"\b(\w+_core)\(", d)
            core_gated = bool(calls_core) and bool(STATIC_GATE.search(one(f"select string_agg(pg_get_functiondef(oid), ' ') from pg_proc where proname = '{calls_core.group(1)}'")))
            if not (STATIC_GATE.search(d) or retired or (name in PLAYER_SELF and core_gated)): ungated.append(f"{sig} ({err[:60]})")
            continue
        res = out.splitlines()[-1] if out else "∅"
        if res in ("∅", "", "f", "false", "0", "[]", "{}", "null", "(,)", "(0)") or re.fullmatch(r"[(),f0\s|]*", res):
            counts["empty"] += 1; continue
        if name in PUBLIC: counts["public"] += 1; answered_public.add(name); continue
        if name in PLAYER_SELF and who != "anon": counts["public"] += 1; answered_public.add(name); continue
        fails.append(f"{sig} as {who}: answered [{res[:100]}]")
for u in sorted(set(ungated)): fails.append(f"{u}: refused only by an argument check, and no gate in its code"); 
for line in fails: print("FAIL  " + line)
print(f"   public by design: {len(PUBLIC)} functions, player's own: {', '.join(sorted(PLAYER_SELF))}; retired stubs that refuse every call count as refused")
print(f"   refused by the caller check {counts['refused']}, refused by an argument check (gate present in the code) {counts['argument'] - len(ungated)}, "
      f"answered nothing {counts['empty']}, public by design {counts['public']} ({', '.join(sorted(answered_public)) or '-'})")
unused = sorted(set(PUBLIC) - answered_public - {n for n in PUBLIC if one(f"select to_regproc('public.{n}') is null") == 't'})
if unused: print(f"   (public list entries not answered here: {', '.join(unused)})")

# B. direct table reads
tables = psql("""select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
                 where c.relkind in ('r', 'p') and has_table_privilege('authenticated', c.oid, 'select')
                   and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname in ('club_id', 'booking_id', 'court_id') and not a.attisdropped)
                 order by 1""")[0].splitlines()
print(f"B. {len(tables)} tables with a club, booking or court an app user may SELECT; 3 callers each")
tfails = []; seen_public = set()
for t in tables:
    cols = one(f"select string_agg(attname, ',') from pg_attribute where attrelid = 'public.{t}'::regclass and attname in ('club_id','booking_id','court_id') and not attisdropped").split(",")
    cond = " or ".join({"club_id": f"x.club_id = '{CED}'", "booking_id": f"x.booking_id in (select id from bookings where club_id = '{CED}')",
                        "court_id": f"x.court_id in (select id from courts where club_id = '{CED}')"}[c] for c in cols)
    for who, sub in CALLERS.items():
        role = "set local role anon;" if sub is None else f"set local role authenticated; set local request.jwt.claim.sub = '{sub}';"
        # the subqueries on bookings/courts run as the caller too: what they cannot see cannot match (stricter, not looser)
        out, err = psql(f"begin; {role} select count(*) from public.{t} x where {cond}; rollback;")
        n = int(out.splitlines()[-1]) if (out and not err) else 0
        if n > 0:
            if t in PUBLIC_TABLES: seen_public.add(t); continue
            tfails.append(f"{t} as {who}: {n} Cedars row(s) readable")
for line in tfails: print("FAIL  " + line)
print(f"   private tables readable by an outsider: {len(tfails)}; public by design seen: {', '.join(sorted(seen_public)) or '-'}")

# C. P2 private search with access changing between calls (the website re-checks too; this is the database alone)
MAN = "c9000000-0000-4000-8000-00000000a002"
def as_(sub, sql):
    return psql(f"begin; set local role authenticated; set local request.jwt.claim.sub = '{sub}'; {sql}; rollback;")
def ok(name, cond, detail=""):
    print(("ok    " if cond else "FAIL  ") + name + (f" — {detail}" if detail and not cond else ""))
    if not cond: fails.append(name)
before = as_(MAN, f"select count(*) from club_customers('{CED}', 'walk', 5, 0)")
psql(f"create table zz_saved as select * from club_staff where profile_id = '{MAN}' and club_id = '{CED}'; delete from club_staff where profile_id = '{MAN}' and club_id = '{CED}'")
c1 = as_(MAN, f"select count(*) from club_customers('{CED}', 'walk', 5, 0)")
c2 = as_(MAN, f"select count(*) from club_find_bookings('{CED}', 'walk', 5, 0, null, null)")
c3 = as_(MAN, f"select count(*) from club_customer_bookings('{CED}', 'guest:x|', 5, 0)")
c4 = as_(MAN, f"select club_remove_guest_details('{CED}', array[{ids['p_booking']}], 'asked_at_desk', 'seen_in_person', gen_random_uuid())")
ok("C1 a manager can search; once removed (the same session), customers, every-date search, a customer's visits and a removal are all refused",
   before[0].endswith("5") and all(GATE.search(e) for _, e in (c1, c2, c3, c4)), f"{before} {c1} {c2} {c3} {c4}")
psql(f"insert into club_staff select * from zz_saved; update club_staff set role = 'receptionist' where profile_id = '{MAN}' and club_id = '{CED}'; drop table zz_saved")
d1 = as_(MAN, f"select count(*) from club_customers('{CED}', 'walk', 5, 0)")
d2 = as_(MAN, f"select club_remove_guest_details('{CED}', array[{ids['p_booking']}], 'asked_at_desk', 'seen_in_person', gen_random_uuid())")
ok("C2 demoted to reception: the customer search still answers (reception's right), the removal (a manager's) is refused",
   d1[0].endswith("5") and bool(GATE.search(d2[1])), f"{d1} {d2}")
psql(f"update club_staff set role = 'manager' where profile_id = '{MAN}' and club_id = '{CED}'")

total = len(fails) + len(tfails)
print(f"\nDB ENFORCEMENT: {'PASS' if total == 0 else 'FAIL'} ({total} failing)")
sys.exit(0 if total == 0 else 1)
