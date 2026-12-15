#!/usr/bin/env python3
"""Campaign C1 (16 Dec): every database function the mobile club workspace calls, called by every kind of caller,
with exactly the argument names the app sends (from rpc-calls.mjs), on a scratch copy of the club090 fixture.
LOCAL ONLY. Each call runs in its own transaction, rolled back.
  python3 scripts/audit/desk_matrix.py calls.json <template_db>  -> JSON on stdout
A call is GATED when the database refuses WHO is calling (forbidden, not_staff, not_authenticated, permission denied,
RLS); anything else (success or a business refusal) means the gate let the caller through."""
import json, subprocess, sys, re
calls, SRC = sys.argv[1], sys.argv[2]
DB = SRC + "_m"
PSQL = ["sudo", "-u", "postgres", "psql", "-X", "-q", "-At"]
def sh(db, *sql):
    a = PSQL + ["-d", db]
    for s in sql: a += ["-c", s]
    return subprocess.run(a, capture_output=True, text=True)
sh("postgres", f"drop database if exists {DB}", f"create database {DB} template {SRC}")
CED = "c9000000-0000-4000-8000-0000000c0001"
U = lambda n: f"c9000000-0000-4000-8000-00000000a00{n}"
# revoked: was Cedars receptionist, removed. demoted: was manager, now receptionist (same person class as receptionist)
sh(DB, f"insert into auth.users (id, email) values ('{U(7)}', 'revoked@club090.test'), ('{U(8)}', 'demoted@club090.test') on conflict do nothing",
   f"update profiles set name = 'Revoked Staff', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id in ('{U(7)}','{U(8)}')",
   f"insert into club_staff (club_id, profile_id, role) values ('{CED}', '{U(7)}', 'receptionist'), ('{CED}', '{U(8)}', 'manager')",
   f"delete from club_staff where profile_id = '{U(7)}'",
   f"update club_staff set role = 'receptionist' where profile_id = '{U(8)}'")
WHO = {"anon": None, "player": U(6), "other_club_staff": U(4), "revoked_staff": U(7), "receptionist": U(3),
       "demoted_to_receptionist": U(8), "manager": U(2), "owner": U(1), "platform_admin": U(5)}
q1 = lambda s: sh(DB, s).stdout.strip().splitlines()[-1] if sh(DB, s).stdout.strip() else ""
BOOK = q1(f"select id from bookings where club_id = '{CED}' and status = 'confirmed' and start_at > now() + interval '1 day' order by start_at limit 1")
COURT = q1(f"select court_id from bookings where id = '{BOOK}'")
ENTRY = q1(f"select max(id) from club_ledger where club_id = '{CED}'") or "1"
DAY = q1("select ((now() at time zone 'Asia/Beirut')::date + 1)::text")
START = q1(f"select ((('{DAY}'::date + time '20:00') at time zone 'Asia/Beirut'))::text")
END = q1(f"select ((('{DAY}'::date + time '21:00') at time zone 'Asia/Beirut'))::text")
def value(name, typ):
    n = name.lower()
    if typ == "uuid":
        if "club" in n: return f"'{CED}'"
        if "booking" in n: return f"'{BOOK}'"
        if "court" in n: return f"'{COURT}'"
        if "request" in n or "token" in n: return "gen_random_uuid()"
        if any(k in n for k in ("profile", "member", "user", "player", "customer")): return f"'{U(6)}'"
        return "null"
    if typ == "date": return f"'{DAY}'::date" if "to" not in n else f"('{DAY}'::date + 1)"
    if typ.startswith("timestamp"): return f"'{END if 'end' in n or 'to' in n else START}'::timestamptz"
    if typ in ("integer", "bigint", "smallint"):
        if "entry" in n: return f"{ENTRY}::{typ}"
        if "limit" in n: return f"5::{typ}"
        if "offset" in n: return f"0::{typ}"
        if "rev" in n or "version" in n: return f"0::{typ}"
        if "cents" in n: return f"100::{typ}"
        if "minutes" in n: return f"60::{typ}"
        return f"1::{typ}"
    if typ == "numeric": return "1::numeric"
    if typ == "boolean": return "false"
    if typ in ("text", "character varying", "citext"):
        if "method" in n: return "'cash'"
        if "role" in n: return "'receptionist'"
        if "phone" in n: return "'+96170999001'"
        if "name" in n: return "'Matrix Guest'"
        if "kind" in n or "type" in n: return "'note'"
        if "customer" in n: return "'+96170999001'"
        if "search" in n or "query" in n: return "'a'"
        if "date" in n or "day" in n: return f"'{DAY}'"
        return "'matrix'"
    if typ == "jsonb" or typ == "json": return "'{}'::" + typ
    if typ.endswith("[]"): return "null"
    if typ == "time without time zone": return "'09:00'::time"
    return f"null::{typ}"
GATE = re.compile(r"forbidden|not_staff|not_authenticated|permission denied|row-level security|not_your|not_a_member|not_member|account_closed")
used = json.load(open(calls))
desk = {}
for c in used:
    if c.get("kind") == "rpc" and c.get("name") and ("desk" in c["file"] or "club" in c["file"].lower()) and c["args"] is not None:
        desk.setdefault(c["name"], set()).update(c["args"])
sig = {}
for line in sh(DB, "select p.proname || '|' || coalesce(array_to_string(p.proargnames, ','), '') || '|' || coalesce(array_to_string(array(select format_type(t, null) from unnest(p.proargtypes) t), ','), '') || '|' || p.pronargdefaults from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public'").stdout.splitlines():
    name, an, at, nd = line.split("|"); sig.setdefault(name, []).append((an.split(",") if an else [], at.split(",") if at else [], int(nd)))
out = {"fixture": {"booking": BOOK, "court": COURT, "day": DAY}, "rows": []}
for fn in sorted(desk):
    sent = sorted(desk[fn])
    match = None
    for names, types, nd in sig.get(fn, []):
        names = names[:len(types)]
        required = names[:len(names) - nd]
        if set(sent) <= set(names) and set(required) <= set(sent): match = (names, types); break
    row = {"fn": fn, "sent": sent}
    if not match:
        row["contract"] = "NO MATCHING SIGNATURE"; out["rows"].append(row); continue
    names, types = match
    args = ", ".join(f"{a} => {value(a, types[names.index(a)])}" for a in sent)
    row["contract"] = "ok"; row["sql"] = f"select {fn}({args})"
    for who, uid in WHO.items():
        role = "set local role anon;" if uid is None else f"set local role authenticated; set local request.jwt.claim.sub = '{uid}';"
        r = sh(DB, "begin; " + role + f" select {fn}({args}) is not null; rollback;")
        err = next((l.split("ERROR:")[1].strip() for l in r.stderr.splitlines() if "ERROR:" in l), "")
        row[who] = ("GATED: " if GATE.search(err) else "through: ") + (err[:90] or "ok")
    out["rows"].append(row)
sh("postgres", f"drop database if exists {DB}")
print(json.dumps(out, indent=1))
