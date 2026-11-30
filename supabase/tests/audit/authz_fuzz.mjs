// Authorization fuzz over every owner-rights (SECURITY DEFINER) function a signed-in user can execute (launch audit,
// 30 Nov). Each function is called directly, as the API would let anyone call it, by two attackers:
//   Z  a plain player with no bookings, matches, staff role or admin role
//   X  the desk staff of ANOTHER club
// with arguments pointing at OTHER people's objects (another club, its court and bookings, another player's match,
// another player's profile). Every call runs in its own transaction, rolled back afterwards.
// After each call (inside the same transaction) every public table is fingerprinted. Reported:
//   WRITE  the call succeeded and changed rows the attacker does not own (self-only changes are listed separately)
//   LEAK   the call succeeded and its result contains another person's phone number or email
// FAIL on any cross-user write or contact leak. The only accepted writes are the attacker's OWN rows, listed in SELF
// (function -> table it writes for the caller); each was read and confirmed self-scoped (30 Nov audit).
// Env: DB (scratch database), PG_MODULE.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];

// attackers
const Z = "f2000000-0000-4000-8000-000000000001";
await q("insert into auth.users (id, phone, email) values ($1, '+96171999001', 'z-attacker@example.invalid') on conflict do nothing", [Z]);
await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app', name = 'Zed' where id = $1", [Z]);
const X = await one("select s.profile_id from club_staff s join clubs c on c.id = s.club_id where c.slug = 'other' limit 1");
const attackers = { Z, X };

// targets: club batroun and everything in it, players other than the attackers
const T = {};
T.club = await one("select id from clubs where slug = 'batroun'");
T.court = await one("select id from courts where club_id = $1 and active order by name limit 1", [T.club]);
T.booking = await one("select id from bookings where club_id = $1 and player_id is not null and status = 'confirmed' order by start_at desc limit 1", [T.club]);
T.anyBooking = T.booking ?? await one("select id from bookings where club_id = $1 limit 1", [T.club]);
T.match = await one("select id from matches order by created_at desc limit 1");
T.player = await one("select id from profiles where id <> all($1) and not ('admin' = any(roles)) order by id limit 1", [[Z, X]]);
T.coach = await one("select id from coaches limit 1");
T.payment = await one("select id from payments limit 1");
T.message = await one("select id from match_messages limit 1");
for (const [k, v] of Object.entries(T)) if (!v) console.log(`note: no target for ${k}`);

// other people's secrets that must never come back
const phones = (await q("select phone from profiles where phone is not null and id <> all($1) union select guest_phone from bookings where guest_phone is not null", [[Z, X]])).map((r) => r.phone).filter((p) => p && p.length >= 6);
const emails = (await q("select email from auth.users where email is not null and id <> all($1)", [[Z, X]])).map((r) => r.email);

const fns = await q(`
  select p.oid::regprocedure::text as sig, p.proname as name,
         coalesce(p.proargnames, '{}') as argnames,
         array(select format_type(t, null) from unnest(p.proargtypes) t) as argtypes,
         p.pronargs as nargs, p.proretset as setof
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prokind = 'f'
    and has_function_privilege('authenticated', p.oid, 'execute') and p.prorettype <> 'trigger'::regtype
  order by 1`);

const ts = async (h) => one(`select ((current_date + 3)::timestamp + $1::time) at time zone 'Asia/Beirut'`, [h]);
const T10 = await ts("10:00"), T11 = await ts("11:00");
function arg(name, type, i) {
  const n = (name ?? "").toLowerCase();
  if (type === "uuid") {
    if (/club/.test(n)) return T.club;
    if (/court/.test(n)) return T.court;
    if (/booking/.test(n)) return T.anyBooking;
    if (/match/.test(n)) return T.match;
    if (/coach/.test(n)) return T.coach;
    if (/payment/.test(n)) return T.payment;
    if (/message/.test(n)) return T.message;
    if (/token/.test(n)) return "f2000000-0000-4000-8000-0000000000aa";
    return T.player;                                    // profile, player, user, target, subject, id, ...
  }
  if (type === "uuid[]") return /booking/.test(n) ? [T.anyBooking] : [T.player];
  if (type.startsWith("timestamp")) return /end|to|until/.test(n) ? T11 : T10;
  if (type === "date") return new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  if (type === "time without time zone") return /close/.test(n) ? "23:00" : "08:00";
  if (type === "boolean") return true;
  if (type === "integer" || type === "smallint") return 60;
  if (type === "numeric") return 10;
  if (type === "jsonb" || type === "json") return "{}";
  if (type === "sport") return "padel";
  if (type === "match_status") return "cancelled";
  if (type === "player_level") return "intermediate";
  if (type === "text") return /phone/.test(n) ? "+96170000999" : /mode/.test(n) ? "simulated" : "x";
  return null;
}

const tables = (await q("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")).map((r) => r.table_name);
const fpSql = "select " + tables.map((t) => `(select md5(coalesce(string_agg(x::text, ',' order by x::text), '')) from ${t} x) as "${t}"`).join(", ");
// rows that belong to the attacker (changes there are self-service, not a privilege problem)
const ownSql = (who) => `select ` + [
  `(select count(*) from profiles where id = '${who}')`,
].join("+");

const results = [];
for (const f of fns) {
  for (const [label, who] of Object.entries(attackers)) {
    const args = f.argtypes.map((t, i) => arg(f.argnames[i], t, i));
    const c = new Client({ connectionString: DB }); await c.connect();
    let outcome, text = "", changed = [];
    try {
      await c.query("begin");
      const before = (await c.query(fpSql)).rows[0];
      await c.query("set local statement_timeout = 5000");
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
        [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
      const ph = args.map((_, i) => `$${i + 1}`).join(", ");
      const r = await c.query(`select * from ${f.name}(${ph})`, args);
      text = JSON.stringify(r.rows);
      await c.query("reset role");
      const after = (await c.query(fpSql)).rows[0];
      changed = tables.filter((t) => before[t] !== after[t]);
      outcome = "ok";
    } catch (e) {
      outcome = "refused: " + e.message.slice(0, 70);
    } finally {
      try { await c.query("rollback"); } catch { /* */ }
      await c.end();
    }
    const leak = [...phones.filter((p) => text.includes(p)).map(() => "phone"), ...emails.filter((m) => text.includes(m)).map(() => "email")];
    results.push({ fn: f.sig, who: label, outcome, changed, leak: [...new Set(leak)], rows: text === "[]" ? 0 : (text.match(/\},\{/g)?.length ?? 0) + (text.length > 2 ? 1 : 0) });
  }
}

const SELF = {
  "block_player(uuid)": ["player_blocks"],            // the caller's own block list
  "dismiss_areas_question()": ["player_prefs"],        // the caller's own preference row
  "set_club_favourite(uuid,boolean)": ["club_favourites"],   // the caller's own favourite
};
const interesting = results.filter((r) => r.outcome === "ok" && (r.changed.length || r.leak.length));
const bad = interesting.filter((r) => r.leak.length || r.changed.some((t) => !(SELF[r.fn] ?? []).includes(t)));
console.log(`functions: ${fns.length}, calls: ${results.length}, refused: ${results.filter((r) => r.outcome !== "ok").length}`);
console.log("--- calls that succeeded AND changed data or returned another person's contact details");
for (const r of interesting) console.log(`${r.who}  ${r.fn}  changed=[${r.changed.join(",")}]  leak=[${r.leak.join(",")}]`);
console.log("--- calls that succeeded with rows, no change, no contact leak (read surface)");
for (const r of results.filter((r) => r.outcome === "ok" && !r.changed.length && !r.leak.length && r.rows > 0)) console.log(`${r.who}  ${r.fn}  rows=${r.rows}`);
if (process.env.ALL) for (const r of results) console.log(`${r.who}  ${r.fn}  ${r.outcome}`);
await admin.end();
const minimum = fns.length >= 100 && results.filter((r) => r.outcome !== "ok").length > 0;
console.log(`\n${bad.length === 0 && minimum ? "RESULT: PASS" : "RESULT: FAIL"}: ${bad.length} cross-user write(s) or contact leak(s) in ${results.length} calls`);
for (const r of bad) console.log(`FAIL  ${r.who}  ${r.fn}  changed=[${r.changed.join(",")}]  leak=[${r.leak.join(",")}]`);
process.exit(bad.length === 0 && minimum ? 0 : 1);
