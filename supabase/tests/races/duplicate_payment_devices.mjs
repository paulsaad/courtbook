// Duplicate-payment protection between devices, on a REAL database with REAL concurrent connections (28 Dec; Paul's
// request before payment recovery is accepted; Aux's P1–P5 on #517). The app's own checks end when the player taps Pay: a
// second device can start paying in that gap. Only the database can refuse it. Each case is what two phones of ONE
// account do.
//
// BARRIER: each session first waits for a shared advisory lock that this script holds; when Postgres itself shows every
// session waiting there, the lock is released and all run at the same moment. FORCED cases go further: one session holds
// its transaction open, and Postgres must show the other one blocked by it (pg_blocking_pids) before it commits.
//
// The window between "is there an attempt already?" and the insert is widened (pg_sleep in a copy of the current function,
// VARIANT=wide) so that a missing lock cannot pass by luck. The controls widen it the same way and remove the protection:
//   VARIANT=asis      the functions exactly as migrated
//   VARIANT=wide      + a 0.25 s pause inside the critical section, protections intact: everything must still pass
//   VARIANT=nolock    wide, row locks removed from both functions: the refusals must break (a second layer, the unique
//                     attempt number and the one-kept-charge index, still keeps the money single: shown as L2)
//   VARIANT=nothing   nolock, and those unique rules removed: TWO live attempts, and the player is charged TWICE
// Env: DB (local socket database), PG_MODULE, VARIANT. LOCAL ONLY. Run by duplicate_payment_devices.sh.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const { DB, VARIANT = "asis" } = process.env;
if (!/\/\/\/[a-z0-9_]+\?host=\/var\/run\/postgresql$/.test(DB ?? "")) { console.log("refusing: DB must be a local socket database"); process.exit(2); }
if (!["asis", "wide", "nolock", "nothing"].includes(VARIANT)) { console.log(`unknown VARIANT ${VARIANT}`); process.exit(2); }
let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) oks++; else fails++; console.log(`${cond ? "ok   " : "FAIL "} ${name}${detail === "" ? "" : `  [${typeof detail === "string" ? detail : JSON.stringify(detail)}]`}`); };
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (s, a = []) => (await admin.query(s, a)).rows;
const one = async (s, a = []) => Object.values((await q(s, a))[0] ?? {})[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ the variant, made from the CURRENT function bodies
if (VARIANT !== "asis") {
  for (const [fn, anchor] of [["start_payment_attempt(uuid,uuid)", "  insert into payment_attempts (payment_id,"], ["record_attempt_result(uuid,text,text,numeric,text)", "  if v_currency <> a.currency then"]]) {
    let body = await one("select pg_get_functiondef($1::regprocedure)", [fn]);
    if (body.split(anchor).length !== 2) throw new Error(`${fn}: the critical section was not found once (the function changed: review this suite)`);
    body = body.replace(anchor, `  perform pg_sleep(0.25);\n${anchor}`);
    if (VARIANT !== "wide") {
      const locks = body.match(/ for (no key update|update|share);/g) ?? [];
      if (locks.length < 5) throw new Error(`${fn}: only ${locks.length} row locks found (review this suite)`);
      body = body.replace(/ for (no key update|update|share);/g, ";");
    }
    await q(body);
  }
  if (VARIANT === "nothing") {
    await q("alter table payment_attempts drop constraint payment_attempts_payment_id_attempt_no_key");
    await q("drop index fee_charges_one_kept");
    await q("drop index fee_charges_one_per_attempt");
  }
}

// ------------------------------------------------------------------ fixtures: one real club taking its fee online
const CLUB = await one("select id from clubs where slug = 'batroun'");
await q(`alter database ${await one("select current_database()")} set app.payment_provider = 'whish'`);
await q("alter table clubs disable trigger clubs_fee_online_needs_enforcement");
await q("update clubs set is_demo = false, payment_mode = 'fee_online', service_fee_usd = 1, cancel_cutoff_hours = 6, max_upcoming_bookings = 20, hold_minutes = 10 where id = $1", [CLUB]);
await q("alter table clubs enable trigger clubs_fee_online_needs_enforcement");
let n = 0;
async function newPlayer() {
  const id = `ad350000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  await q("insert into auth.users (id, phone) values ($1, $2)", [id, `+961735${String(n).padStart(5, "0")}`]);
  await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1", [id]);
  return id;
}
const newCourt = () => one("insert into courts (club_id, name, sport, sort) values ($1, $2, 'padel', 960) returning id", [CLUB, `zz-dup-${n}-${randomUUID().slice(0, 6)}`]);

// ------------------------------------------------------------------ devices
/** One device: its own connection and transaction, as the signed-in player (or the server, for provider results). */
async function device(who) {
  const c = new Client({ connectionString: DB }); await c.connect();
  const pid = (await c.query("select pg_backend_pid() as p")).rows[0].p;
  await c.query("begin");
  if (who === "server") { await c.query("set local role service_role"); await c.query("select set_config('request.jwt.claim.sub', '', true)"); }
  else {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [who, JSON.stringify({ sub: who, role: "authenticated" })]);
  }
  const run = async (sql, args) => { try { return { rows: (await c.query(sql, args)).rows }; } catch (e) { return { refused: String(e.message), code: e.code }; } };
  const end = async (r) => { await c.query(r?.refused ? "rollback" : "commit").catch(() => {}); await c.end(); return r; };
  return { pid, run, end, c };
}
const until = async (what, f, ms = 8000) => { for (let t = 0; t < ms; t += 20) { if (await f()) return true; await sleep(20); } throw new Error(`never happened: ${what}`); };
const KEY = 280135;
/** All calls at the same moment (see BARRIER above); each commits when its own call returns. */
async function together(calls) {
  await q("select pg_advisory_lock($1)", [KEY]);
  const ds = await Promise.all(calls.map(([who]) => device(who)));
  const runs = ds.map(async (d, i) => { await d.c.query("select pg_advisory_xact_lock_shared($1)", [KEY]); return d.end(await d.run(calls[i][1], calls[i][2])); });
  await until("every device at the barrier", async () => Number(await one("select count(*) from pg_locks where locktype = 'advisory' and not granted and pid = any($1)", [ds.map((d) => d.pid)])) === ds.length);
  await q("select pg_advisory_unlock($1)", [KEY]);
  return Promise.all(runs);
}
const alone = async (who, sql, args) => { const d = await device(who); return d.end(await d.run(sql, args)); };
/** `first` finishes its call but keeps its transaction open; `second` must be seen waiting for it; then first commits. */
async function forced(first, second) {
  const a = await device(first[0]), b = await device(second[0]);
  const ra = await a.run(first[1], first[2]);
  const pb = b.run(second[1], second[2]);
  let done = false; void pb.then(() => { done = true; });
  let waited = false;
  for (let t = 0; t < 1500 && !done && !waited; t += 20) { waited = (await one("select $1 = any(pg_blocking_pids($2))", [a.pid, b.pid])) === true; await sleep(20); }
  await a.end(ra); const rb = await b.end(await pb);
  return { a: ra, b: rb, waited };
}

const START = "select attempt_id, attempt_no, status, already from start_payment_attempt($1, $2)";
const RESULT = "select record_attempt_result($1, $2, $3, $4, $5) as r";
const start = (who, pay, key = randomUUID()) => [who, START, [pay, key]];
const paid = (attempt, ref) => ["server", RESULT, [attempt, "succeeded", ref, 1, "USD"]];
const ended = (attempt, how) => alone("server", RESULT, [attempt, how, null, null, null]);
const open = (attempt) => alone("server", "select open_payment_attempt($1, 'https://pay.invalid/x', 'sess')", [attempt]);
async function held() {
  const who = await newPlayer(), court = await newCourt();
  const s = await one("select ((current_date + 3)::timestamp + time '10:00') at time zone 'Asia/Beirut'"), e = await one("select ((current_date + 3)::timestamp + time '11:00') at time zone 'Asia/Beirut'");
  const h = await alone(who, "select booking_id, payment_id from t_hold_slot($1, $2, $3, $4, $5)", [CLUB, court, s, e, randomUUID()]);
  if (!h.rows) throw new Error(`hold: ${h.refused}`);
  return { who, booking: h.rows[0].booking_id, pay: h.rows[0].payment_id };
}
const first = async (x) => { const r = await alone(...start(x.who, x.pay)); if (!r.rows) throw new Error(`start: ${r.refused}`); return r.rows[0].attempt_id; };
const attempts = (x) => q("select attempt_no, status, end_reason, outcome from payment_attempts where payment_id = $1 order by created_at", [x.pay]);
const live = async (x) => Number(await one("select count(*) from payment_attempts where payment_id = $1 and provider_final_at is null", [x.pay]));
const money = (x) => q("select disposition, reason from fee_charges where payment_id = $1 order by disposition", [x.pay]);
const kept = async (x) => (await money(x)).filter((c) => c.disposition === "kept").length;
const state = async (x) => (await q("select b.status as booking, p.status as payment from bookings b join payments p on p.booking_id = b.id where b.id = $1", [x.booking]))[0];
const answers = (rs) => rs.map((r) => (r.rows ? (r.rows[0].r ?? (r.rows[0].already ? "same" : "new")) : r.refused)).sort().join(" + ");
const ROUNDS = VARIANT === "asis" ? 25 : 6;
const tally = (o, k) => { o[k] = (o[k] ?? 0) + 1; };

console.log(`=== duplicate payment between devices: ${VARIANT}, stage ${await one("select coalesce((select 1 from pg_proc where proname = 'request_gate' and pronamespace = to_regnamespace('private')), 0)") ? "0175+" : "0174"}, ${ROUNDS} rounds`);
// ================================================================== P1 two devices press Pay at the same moment
{
  const seen = {}; let worst = 0;
  for (let i = 0; i < ROUNDS; i++) { const x = await held(); tally(seen, answers(await together([start(x.who, x.pay), start(x.who, x.pay)]))); worst = Math.max(worst, await live(x)); }
  rep(`P1 two devices, two keys, same moment ×${ROUNDS}: one new attempt, the other attempt_in_progress`, Object.keys(seen).join() === "attempt_in_progress + new", seen);
  rep("P1 never two live attempts of one payment", worst === 1, `most live attempts: ${worst}`);
}
{
  const x = await held(); const rs = await together(Array.from({ length: 6 }, () => start(x.who, x.pay)));
  rep("P1 six devices at once: one new attempt, five refused", answers(rs) === `${"attempt_in_progress + ".repeat(5)}new` && await live(x) === 1, `${answers(rs)}; live ${await live(x)}`);
}
{
  const x = await held(); const r = await forced(start(x.who, x.pay), start(x.who, x.pay));
  rep("P1 forced: while device A's start is not committed, device B is made to WAIT for it, then refused", r.waited && !!r.a.rows && r.b.refused === "attempt_in_progress" && await live(x) === 1, { waited: r.waited, b: r.b.refused ?? "new attempt", live: await live(x) });
}
// ================================================================== P2 an attempt of another device is already there
for (const st of ["starting", "open"]) {
  const x = await held(); const a = await first(x); if (st === "open") await open(a);
  const r = await alone(...start(x.who, x.pay));
  rep(`P2 a start while the other device's attempt is ${st}: attempt_in_progress`, r.refused === "attempt_in_progress" && await live(x) === 1, r.refused ?? "new attempt");
}
{
  const x = await held(); const a = await first(x); await open(a); await ended(a, "unknown_timeout");
  const r = await alone(...start(x.who, x.pay));
  rep("P2 the other device's attempt timed out without a provider answer: still refused (it may yet be paid)", r.refused === "other_payment_unresolved" && await live(x) === 1, r.refused ?? "new attempt");
}
// ================================================================== P3 a start against a payment that succeeded or ended
{
  const x = await held(); const a = await first(x); await open(a); await alone(...paid(a, `R-${x.pay}`));
  const r = await alone(...start(x.who, x.pay));
  rep("P3 a start after the payment succeeded: not_payable", r.refused === "not_payable" && (await attempts(x)).length === 1, r.refused ?? "new attempt");
}
{
  const x = await held(); await q("update bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [x.booking]);
  const r = await alone(...start(x.who, x.pay));
  rep("P3 a start after the hold ended: hold_expired", r.refused === "hold_expired" && (await attempts(x)).length === 0, r.refused ?? "new attempt");
}
{
  const seen = {}; let bad = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const x = await held(); const a = await first(x); await open(a);
    tally(seen, answers(await together([paid(a, `R-${x.pay}`), start(x.who, x.pay)])));
    if ((await attempts(x)).length !== 1 || await kept(x) !== 1 || (await state(x)).booking !== "confirmed") bad++;
  }
  rep(`P3 the provider's success and another device's start at the same moment ×${ROUNDS}: one attempt, one kept charge, confirmed`, bad === 0 && Object.keys(seen).every((k) => ["attempt_in_progress + confirmed", "confirmed + not_payable"].includes(k)), seen);
}
{
  const seen = {}; let worst = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const x = await held(); const a = await first(x); await open(a); await ended(a, "failed");
    tally(seen, answers(await together([start(x.who, x.pay), start(x.who, x.pay)]))); worst = Math.max(worst, await live(x));
  }
  rep(`P3 after a refused card, two devices try again at the same moment ×${ROUNDS}: one second attempt`, worst === 1 && Object.keys(seen).join() === "attempt_in_progress + new", { ...seen, worst });
}
// ================================================================== P4 two provider successes for one payment
{
  const seen = {}; let bad = 0, most = 0;
  for (let i = 0; i < ROUNDS; i++) {
    // attempt 1 was closed by the provider, attempt 2 is open; then BOTH are reported paid at the same moment
    const x = await held(); const a = await first(x); await open(a); await ended(a, "failed"); const b = await first(x); await open(b);
    const rs = await together([paid(a, `A-${x.pay}`), paid(b, `B-${x.pay}`)]); tally(seen, answers(rs));
    const m = await money(x); most = Math.max(most, m.filter((c) => c.disposition === "kept").length);
    if (m.length !== 2 || m.filter((c) => c.disposition === "kept").length !== 1 || m.filter((c) => c.disposition === "refund_due").length !== 1) bad++;
  }
  rep(`P4 two attempts both reported paid at the same moment ×${ROUNDS}: one charge kept, the other owed back`, bad === 0, { ...seen, most_kept: most });
}
{
  // the money race itself: one attempt, two DIFFERENT provider charges reported at the same moment (callback and sweep)
  const seen = {}; let most = 0, bad = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const x = await held(); const a = await first(x); await open(a);
    tally(seen, answers(await together([paid(a, `C-${x.pay}`), paid(a, `D-${x.pay}`)])));
    const k = await kept(x); most = Math.max(most, k); if (k !== 1 || (await state(x)).booking !== "confirmed") bad++;
  }
  rep(`P4 one attempt, two different charges reported at once ×${ROUNDS}: one kept, the other refused by name (never kept)`, bad === 0 && Object.keys(seen).join() === "attempt_evidence_conflict + confirmed", { ...seen, most_kept: most });
}
{
  // the whole harm, end to end: two devices press Pay at once; every attempt that exists gets its payment page and is paid
  // by the player; both successes reach the server at once. What was TAKEN from the player, and what was kept.
  const seen = {}; let taken = 0, most = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const x = await held(); await together([start(x.who, x.pay), start(x.who, x.pay)]);
    const ids = (await q("select id from payment_attempts where payment_id = $1", [x.pay])).map((r) => r.id);
    for (const id of ids) await open(id);
    tally(seen, answers(await together(ids.map((id, k) => paid(id, `E${k}-${x.pay}`)))));
    taken = Math.max(taken, (await money(x)).length); most = Math.max(most, await kept(x));
  }
  rep(`E1 two devices press Pay at once and every page is paid ×${ROUNDS}: the player is charged ONCE`, taken === 1, { ...seen, most_taken: taken });
  rep("E2 never two kept charges for one payment", most === 1, `most kept charges: ${most}`);
}
{
  const seen = {}; let bad = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const x = await held(); const a = await first(x); await open(a);
    tally(seen, answers(await together([paid(a, `S-${x.pay}`), paid(a, `S-${x.pay}`), paid(a, `S-${x.pay}`)])));
    if ((await money(x)).length !== 1) bad++;
  }
  rep(`P4 the same charge reported three times at once ×${ROUNDS}: recorded once`, bad === 0 && Object.keys(seen).join() === "already_recorded + already_recorded + confirmed", seen);
}
// ================================================================== P5 the same request key from two devices
{
  const seen = {}; let bad = 0;
  for (let i = 0; i < ROUNDS; i++) {
    const x = await held(), key = randomUUID(); const rs = await together([start(x.who, x.pay, key), start(x.who, x.pay, key)]);
    tally(seen, answers(rs)); if ((await attempts(x)).length !== 1 || rs[0].rows?.[0].attempt_id !== rs[1].rows?.[0].attempt_id) bad++;
  }
  rep(`P5 the same key twice at the same moment ×${ROUNDS}: one attempt, both get it`, bad === 0 && Object.keys(seen).join() === "new + same", seen);
}
// ================================================================== P6 no other way in
{
  const writers = (await q("select proname from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~* 'insert\\s+into\\s+(public\\.)?payment_attempts' order by 1")).map((r) => r.proname).join();
  rep("P6 the only function that creates an attempt is start_payment_attempt", writers === "start_payment_attempt", writers);
  const grants = await q("select grantee || ':' || privilege_type as g from information_schema.role_table_grants where table_schema = 'public' and table_name in ('payment_attempts', 'payments', 'fee_charges') and grantee in ('anon', 'authenticated') and privilege_type <> 'SELECT'");
  rep("P6 no client role may write attempts, payments or charges directly", grants.length === 0, grants.map((g) => g.g).join(" "));
  const x = await held(), other = await newPlayer(); const r = await alone(...start(other, x.pay));
  rep("P6 another account cannot start this payment", r.refused === "not_found", r.refused ?? "new attempt");
}
// ================================================================== R1 what a client can read about held bookings
{
  // for payment recovery (aux/132): my_agenda lists confirmed, cancelled and no-show bookings only, NEVER one waiting for
  // payment. The player's own rows of `bookings` (row security: read own) are the complete list of holds.
  const x = await held(); const a = await first(x); await open(a);
  const agenda = await alone(x.who, "select count(*)::int as n from my_agenda() where id = $1", [x.booking]);
  const own = await alone(x.who, "select id from bookings where player_id = $1 and status = 'pending'", [x.who]);
  const other = await alone(await newPlayer(), "select id from bookings where id = $1", [x.booking]);
  rep("R1 a booking waiting for payment: absent from my_agenda, present in the player's own bookings read, invisible to others",
    agenda.rows?.[0].n === 0 && own.rows?.length === 1 && own.rows[0].id === x.booking && other.rows?.length === 0, { agenda: agenda.rows?.[0].n, own: own.rows?.length, other: other.rows?.length });
}
// ================================================================== the whole database afterwards
{
  const two = Number(await one("select count(*) from (select payment_id from payment_attempts where provider_final_at is null group by 1 having count(*) > 1) t"));
  const keptTwice = Number(await one("select count(*) from (select payment_id from fee_charges where disposition = 'kept' group by 1 having count(*) > 1) t"));
  const lost = Number(await one("select count(*) from payment_attempts a where a.status = 'succeeded' and not exists (select 1 from fee_charges c where c.attempt_id = a.id)"));
  rep("L2 afterwards: no payment with two live attempts, none with two kept charges, no success without its charge", two === 0 && keptTwice === 0 && lost === 0, { two_live: two, kept_twice: keptTwice, lost });
}
console.log(`duplicate payment (${VARIANT}): ${oks} passed, ${fails} failed`);
await admin.end(); process.exit(fails ? 1 : 0);
