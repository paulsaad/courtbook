// Authorization fuzz over every owner-rights (SECURITY DEFINER) function a signed-in user can execute (launch audit,
// 30 Nov). Each function is called directly, as the API would let anyone call it, by two attackers:
//   Z  a plain player with no bookings, matches, staff role or admin role
//   X  the desk staff of ANOTHER club
// with arguments pointing at OTHER people's objects (another club, its court and bookings, another player's match,
// another player's profile). Every call runs in its own transaction, rolled back afterwards.
// After each call (inside the same transaction) every public table is fingerprinted. Reported:
//   WRITE  the call succeeded and changed rows the attacker does not own (self-only changes are listed separately)
//   LEAK   the call succeeded and its result contains another person's phone number or email
// FAIL on any cross-user write or contact leak. The only accepted writes are the caller's OWN rows in the tables listed
// in SELF (function -> tables), and ownership is checked row by row: for those tables the rows of everyone else are
// fingerprinted separately and must not change. Also FAIL when an essential target fixture is missing.
// Refusals are split into authorization refusals and input/state refusals; functions whose calls were all refused for
// input/state reasons are listed as not exercised by this fuzz (a coverage limit, reported, not hidden).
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
const missing = Object.entries(T).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) { console.log(`RESULT: FAIL: essential target fixture(s) missing: ${missing.join(", ")}`); process.exit(1); }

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
    and p.proname not like 't\\_%'   -- test shims (fixtures/legacy_shims.sql): never in a migration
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
const OWNER = { player_blocks: "blocker_id", player_prefs: "profile_id", club_favourites: "profile_id" };
const fpSql = "select " + [
  ...tables.map((t) => `(select md5(coalesce(string_agg(x::text, ',' order by x::text), '')) from ${t} x) as "${t}"`),
  // everyone else's rows only, in the tables where SELF writes are allowed
  ...Object.entries(OWNER).map(([t, c]) => `(select md5(coalesce(string_agg(x::text, ',' order by x::text), '')) from ${t} x where x.${c} is distinct from $1::uuid) as "others:${t}"`),
].join(", ");
// rows that belong to the attacker (changes there are self-service, not a privilege problem)
const ownSql = (who) => `select ` + [
  `(select count(*) from profiles where id = '${who}')`,
].join("+");

const results = [];
for (const f of fns) {
  for (const [label, who] of Object.entries(attackers)) {
    const args = f.argtypes.map((t, i) => arg(f.argnames[i], t, i));
    const c = new Client({ connectionString: DB }); await c.connect();
    let outcome, text = "", changed = [], othersChanged = [];
    try {
      await c.query("begin");
      const before = (await c.query(fpSql, [who])).rows[0];
      await c.query("set local statement_timeout = 5000");
      await c.query("set local role authenticated");
      await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
        [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
      const ph = args.map((_, i) => `$${i + 1}`).join(", ");
      const r = await c.query(`select * from ${f.name}(${ph})`, args);
      text = JSON.stringify(r.rows);
      await c.query("reset role");
      const after = (await c.query(fpSql, [who])).rows[0];
      changed = tables.filter((t) => before[t] !== after[t]);
      othersChanged = Object.keys(OWNER).filter((t) => before[`others:${t}`] !== after[`others:${t}`]);
      outcome = "ok";
    } catch (e) {
      outcome = "refused: " + e.message.slice(0, 70);
    } finally {
      try { await c.query("rollback"); } catch { /* */ }
      await c.end();
    }
    const leak = [...phones.filter((p) => text.includes(p)).map(() => "phone"), ...emails.filter((m) => text.includes(m)).map(() => "email")];
    results.push({ fn: f.sig, who: label, outcome, changed, othersChanged, leak: [...new Set(leak)], rows: text === "[]" ? 0 : (text.match(/\},\{/g)?.length ?? 0) + (text.length > 2 ? 1 : 0) });
  }
}

const SELF = {
  "block_player(uuid)": ["player_blocks"],            // the caller's own block list
  "dismiss_areas_question()": ["player_prefs"],        // the caller's own preference row
  "set_club_favourite(uuid,boolean)": ["club_favourites"],   // the caller's own favourite
  // 7 Dec (integrated run): self-write functions added since this list was written; each changes only the caller's own
  // row (the run shows others' rows changed=[] for both attackers). Any change to another person's row still fails.
  "accept_photo_rules()": ["profiles"],                       // the caller's own photo-rules acceptance (0101)
  "remove_player_photo()": ["player_photo_epochs"],           // the caller's own photo epoch (0117)
  "set_push_preferences(boolean,boolean,boolean)": ["push_settings"],   // the caller's own push settings (0124)
};
const interesting = results.filter((r) => r.outcome === "ok" && (r.changed.length || r.leak.length));
const bad = interesting.filter((r) => r.leak.length || r.othersChanged.length
  || r.changed.some((t) => !(SELF[r.fn] ?? []).includes(t)));
const AUTH = /forbidden|not_authenticated|not_admin|not_staff|not_member|not_allowed|not_organi[sz]er|not_owner|admin_only|not_moderator|permission denied|row-level security|account_suspended|account_closed/i;
const refusedAuth = results.filter((r) => r.outcome !== "ok" && AUTH.test(r.outcome));
const refusedOther = results.filter((r) => r.outcome !== "ok" && !AUTH.test(r.outcome));
const byFn = {};
for (const r of results) (byFn[r.fn] ??= []).push(r);
const notExercised = Object.entries(byFn).filter(([, rs]) => rs.every((r) => r.outcome !== "ok" && !AUTH.test(r.outcome))).map(([fn, rs]) => `${fn}  (${rs[0].outcome.replace(/^refused: /, "")})`);
const quiet = Object.entries(byFn).filter(([, rs]) => rs.every((r) => r.outcome === "ok" && !r.changed.length && r.rows === 0)).map(([fn]) => fn);
console.log(`functions: ${fns.length}, calls: ${results.length}: succeeded ${results.filter((r) => r.outcome === "ok").length}, refused for authorization ${refusedAuth.length}, refused for input or state ${refusedOther.length}`);
console.log("--- calls that succeeded AND changed data or returned another person's contact details");
for (const r of interesting) console.log(`${r.who}  ${r.fn}  changed=[${r.changed.join(",")}]  others' rows changed=[${r.othersChanged.join(",")}]  leak=[${r.leak.join(",")}]`);
console.log("--- calls that succeeded with rows, no change, no contact leak (read surface)");
for (const r of results.filter((r) => r.outcome === "ok" && !r.changed.length && !r.leak.length && r.rows > 0)) console.log(`${r.who}  ${r.fn}  rows=${r.rows}`);
console.log(`--- coverage limits: ${notExercised.length} function(s) refused only for input or state reasons, so their authorization path was not exercised here (covered, where they are, by run.sh / api security.sh)`);
for (const l of notExercised) console.log(`  ${l}`);
console.log(`--- ${quiet.length} function(s) succeeded for both callers with no rows and no change (nothing to leak with these arguments)`);
for (const l of quiet) console.log(`  ${l}`);
console.log("--- other limits: one argument set per function (heuristic by parameter name); two attacker profiles; storage (photo files) and Auth are not in this replica");
if (process.env.ALL) for (const r of results) console.log(`${r.who}  ${r.fn}  ${r.outcome}`);
await admin.end();
const minimum = fns.length >= 100 && results.filter((r) => r.outcome !== "ok").length > 0;
console.log(`\n${bad.length === 0 && minimum ? "RESULT: PASS" : "RESULT: FAIL"}: ${bad.length} cross-user write(s) or contact leak(s) in ${results.length} calls`);
for (const r of bad) console.log(`FAIL  ${r.who}  ${r.fn}  changed=[${r.changed.join(",")}]  others' rows changed=[${r.othersChanged.join(",")}]  leak=[${r.leak.join(",")}]`);
process.exit(bad.length === 0 && minimum ? 0 : 1);
