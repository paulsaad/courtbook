#!/usr/bin/env python3
"""What can a stranger see of the demo club on production after the rollout? (30 Dec) Copies a rolled-out database, gives the demo
club everything a club can have (courts, prices, an open game, an approved coach, a booking), then as a visitor and as a new
signed-in player reads every table and view and calls every function those roles may execute with a harmless argument set,
looking for any trace of the demo club. Switch off (control: it must be found), then on.
  sudo -u postgres python3 supabase/tests/promotion/demo_hidden.py [source db]      LOCAL ONLY"""
import re, subprocess, sys
SRC = sys.argv[1] if len(sys.argv) > 1 else "prod_rollout_77"; T = "demo_hidden"
def psql(db, sql, role=None, uid=None, ro=False):
    pre = ""
    if role: pre = f"select set_config('request.jwt.claim.sub', '{uid or ''}', false), set_config('request.jwt.claims', '{{\"sub\":\"{uid}\",\"role\":\"{role}\"}}', false);\n" if uid else ""
    if role: pre += f"set role {role};\n"
    r = subprocess.run(["psql", "-X", "-q", "-At", "-v", "VERBOSITY=terse", "-d", db], input=pre + "\\echo ===\n" + ("begin;\n" + sql + "\nrollback;" if ro else sql), capture_output=True, text=True)
    return r.stdout.split("===\n", 1)[-1], r.stderr
for q in (f"drop database if exists {T} with (force)", f"create database {T} template {SRC}"):
    subprocess.run(["psql", "-X", "-q", "-d", "postgres", "-c", q], capture_output=True)
one = lambda s: psql(T, s)[0].strip().split("\n")[0]
demo = one("select id from clubs where is_demo limit 1")
psql(T, "update clubs set name = 'ZZDEMOCLUB', slug = 'zzdemoclub', active = true, address = 'ZZDEMOADDRESS' where is_demo;")
psql(T, f"insert into courts (club_id, name, sport) select '{demo}', 'ZZDEMOCOURT', 'padel' where not exists (select 1 from courts where club_id = '{demo}' and name = 'ZZDEMOCOURT');")
court = one("select id from courts where name = 'ZZDEMOCOURT'")
users = psql(T, "select p.id from profiles p where not exists (select 1 from club_staff s where s.profile_id = p.id) and not ('admin' = any(p.roles)) and not exists (select 1 from bookings b where b.player_id = p.id) and not exists (select 1 from match_players m where m.profile_id = p.id) and not exists (select 1 from matches m where m.organizer_id = p.id) and not exists (select 1 from coaches c where c.profile_id = p.id) limit 3")[0].split()
if len(users) < 2:
    for i in (1, 2): psql(T, f"insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'zz{i}@zz.test', now());")
    users = psql(T, "select id from auth.users where email like 'zz%@zz.test'")[0].split()
stranger, host = users[0], users[1]
psql(T, f"update profiles set name = 'ZZDEMOHOST', age_confirmed_at = now(), rules_accepted_at = now() where id = '{host}'; update profiles set name = 'Stranger', age_confirmed_at = now(), rules_accepted_at = now() where id = '{stranger}';")
e = psql(T, f"insert into coaches (profile_id, sports, levels, price_usd, active) values ('{host}', '{{padel}}', '{{beginner}}', 25, true); insert into coach_clubs (coach_id, club_id, status) select id, '{demo}', 'approved' from coaches where profile_id = '{host}';")[1]
coach = one(f"select id from coaches where profile_id = '{host}'")
e += psql(T, f"insert into matches (organizer_id, club_id, sport, start_at, end_at, players_needed, note) values ('{host}', '{demo}', 'padel', now() + interval '2 days', now() + interval '2 days 1 hour', 3, 'ZZDEMOGAME');")[1]
game = one("select id from matches where note = 'ZZDEMOGAME'")
print("fixture:", "ok" if demo and court and coach and game else "INCOMPLETE " + e[:300])
MARK = re.compile("|".join([demo, court, coach, game, "ZZDEMO", "zzdemoclub"]), re.I)
sigs = [l.split("|") for l in psql(T, "select p.proname, p.pronargs - p.pronargdefaults, (select string_agg(format_type(t, null), ',' order by o) from unnest(p.proargtypes::oid[]) with ordinality x(t, o)), coalesce(array_to_string(p.proargnames[1:p.pronargs], ','), '') , p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') and has_function_privilege('authenticated', p.oid, 'execute')")[0].strip().split("\n")]
rels = psql(T, "select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'm')")[0].split()
def arg(t, name):
    n = name.lower()
    if t == "uuid": return f"'{coach if 'coach' in n else game if 'match' in n or 'game' in n else court if 'court' in n else demo if 'club' in n else demo}'::uuid"
    if t == "uuid[]": return f"array['{demo}','{game}','{coach}']::uuid[]"
    if t in ("sport", "text") and "sport" in n: return f"'padel'::{t}"
    if t == "date": return "(current_date + 2)"
    if t.startswith("timestamp"): return "(now() + interval '2 days')" if "end" not in n and "to" not in n else "(now() + interval '2 days 1 hour')"
    if t.startswith("time"): return "'10:00'::time"
    if t == "boolean": return "true"
    return f"null::{t}"
def look(role, uid):
    hits = {}
    for r in rels:
        out, _ = psql(T, f"select row_to_json(x) from {r} x;", role, uid)
        if MARK.search(out): hits[f"table {r}"] = MARK.search(out)[0]
    for name, need, types, names, oid in sigs:
        ts = [t for t in (types or "").split(",") if t]; ns = names.split(",") if names else []
        args = [arg(t, ns[i] if i < len(ns) else "") for i, t in enumerate(ts)]
        out, _ = psql(T, f"select to_json(x) from {name}({', '.join(args)}) x;", role, uid, ro=True)
        sent = MARK.search(out)
        if sent: hits[f"function {name}"] = sent[0]
    return hits
for state in ("false", "true"):
    psql(T, f"insert into app_settings (key, value) values ('hide_demo_clubs', '{state}') on conflict (key) do update set value = '{state}';")
    for who, role, uid in (("visitor", "anon", None), ("new player", "authenticated", stranger)):
        h = look(role, uid); print(f"hide_demo_clubs={state} {who}: {len(h)} places"); [print("   ", k, "→", v) for k, v in sorted(h.items())]
subprocess.run(["psql", "-X", "-q", "-d", "postgres", "-c", f"drop database if exists {T} with (force)"], capture_output=True)
