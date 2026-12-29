// DRAFT my_unfinished_payments (Main, 28-29 Dec) against the REAL payment functions and concurrent connections: every
// booking money may still reach, whoever pays, holds, times out or answers late meanwhile. Fixtures and devices as in
// races/duplicate_payment_devices.mjs. LOCAL ONLY; run by unfinished_payments.sh.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const { DB } = process.env;
if (!/\/\/\/[a-z0-9_]+\?host=\/var\/run\/postgresql$/.test(DB ?? "")) { console.log("refusing: DB must be a local socket database"); process.exit(2); }
let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) oks++; else fails++; console.log(`${cond ? "ok   " : "FAIL "} ${name}${detail === "" ? "" : `  [${typeof detail === "string" ? detail : JSON.stringify(detail)}]`}`); };
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (s, a = []) => (await admin.query(s, a)).rows;
const one = async (s, a = []) => Object.values((await q(s, a))[0] ?? {})[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
const KEY = 280136;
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


const START = "select attempt_id from start_payment_attempt($1, $2)", RESULT = "select record_attempt_result($1, $2, $3, $4, $5) as r";
async function held(who) {
  who ??= await newPlayer(); const court = await newCourt();
  const at = (h) => one(`select ((current_date + 3)::timestamp + time '${h}') at time zone 'Asia/Beirut'`);
  const h = await alone(who, "select booking_id, payment_id from t_hold_slot($1, $2, $3, $4, $5)", [CLUB, court, await at("10:00"), await at("11:00"), randomUUID()]);
  if (!h.rows) throw new Error(`hold: ${h.refused}`);
  return { who, booking: h.rows[0].booking_id, pay: h.rows[0].payment_id };
}
const start = async (x) => { const r = await alone(x.who, START, [x.pay, randomUUID()]); if (!r.rows) throw new Error(`start: ${r.refused}`); return r.rows[0].attempt_id; };
const result = (at, how, ref = null, amount = null) => alone("server", RESULT, [at, how, ref, amount, amount ? "USD" : null]);
const LIST = "select my_unfinished_payments() as a";
const envelopes = [];   // every answer seen, checked at the end
const rowsOf = (r, who) => { const a = r.rows[0].a; envelopes.push([a, who]); return a.rows; };
const list = async (who) => rowsOf(await alone(who, LIST), who);
const expire = async (x) => { await q("update bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [x.booking]); };
const sweep = (x) => q("select expire_stale_holds((select court_id from bookings where id = $1))", [x.booking]);
const see = async (x) => { const r = (await list(x.who)).filter((b) => b.booking_id === x.booking); return r.length ? `${r[0].state} ${r[0].booking_status}/${r[0].payment_status} n${r[0].attempts_total} open${r[0].attempts_open} un${r[0].attempts_unanswered} ${r[0].last_attempt_status}${r[0].no_fee_taken ? "" : " maybe-taken"}${r[0].refunds_due ? ` owed${r[0].refunds_due}` : ""}` : "none"; };
const eq = async (name, x, want) => { const got = await see(x); rep(name, got === want, got === want ? got : `got ${got}; want ${want}`); };

{ // ---- S: every state, made by the real functions
  const a = await held(); await eq("S1 a hold, nothing paid yet", a, "held pending/pending n0 open0 un0 null");
  const t = await start(a); await eq("S2 paying started", a, "held pending/pending n1 open1 un1 starting maybe-taken");
  await expire(a); await eq("S3 its hold ran out, not swept yet: still listed", a, "held pending/pending n1 open1 un1 starting maybe-taken");
  await sweep(a); await eq("S4 swept while the payment is open: a late payment can still arrive", a, "unsettled expired/expired n1 open1 un1 starting maybe-taken");
  await result(t, "unknown_timeout"); await eq("S5 MatchSlot gave up waiting, the provider never answered", a, "unsettled expired/expired n1 open0 un1 expired maybe-taken");
  const w = (await list(a.who))[0]; rep("S5 it says until when that blocks another payment (24 h, as my_payment_state)", Math.abs(new Date(w.uncertain_until) - new Date(w.last_attempt_at) - 864e5) < 1000, w.uncertain_until);
  await result(t, "succeeded", "LATE-1", 1); await eq("S6 the late payment arrived: owed back", a, "refund_due expired/refund_due n1 open0 un0 succeeded maybe-taken owed1");
  const b = await held(); const tb = await start(b); await result(tb, "failed"); await eq("S7 the provider said no; the hold goes on", b, "held pending/pending n1 open0 un0 failed");
  await alone(b.who, "select release_hold($1)", [b.booking]); await eq("S8 released, everything answered: settled, not listed", b, "none");
  const c = await held(); const tc = await start(c); await result(tc, "succeeded", "OK-1", 1); await eq("S9 paid and confirmed: settled, not listed", c, "none");
  const d = await held(); const td = await start(d); await alone(d.who, "select release_hold($1)", [d.booking]); await eq("S10 released while the payment is open", d, "unsettled expired/expired n1 open1 un1 starting maybe-taken"); await result(td, "expired"); await eq("S11 the provider then said it expired: settled", d, "none");
  const e = await held(); const te = await start(e); const r = await result(te, "succeeded", "WRONG-1", 5); await eq(`S12 a payment of the wrong amount (${r.rows?.[0]?.r ?? r.refused}) on a hold still pending: not explained away`, e, "inconsistent pending/pending n1 open0 un0 succeeded maybe-taken owed1");
  const f = await held(); const tf = await start(f); await result(tf, "succeeded", "OK-2", 1); await q("update payments set status = 'refunded' where id = $1", [f.pay]); await q("update bookings set status = 'cancelled' where id = $1", [f.booking]); await eq("S13 refunded: settled, not listed", f, "none");
}
{ // ---- I: records that cannot be explained are said, never left out
  const x = await held(); await q("delete from payments where id = $1", [x.pay]); await eq("I1 a hold whose payment row is missing", x, "inconsistent pending/null n0 open0 un0 null maybe-taken");
  const raw = async (sql, a) => { await q("set session_replication_role = replica"); await q(sql, a); await q("set session_replication_role = origin"); };   // records no function would make
  const y = await held(); await raw("update payments set status = 'paid' where id = $1", [y.pay]); await eq("I2 a payment marked paid on a hold still pending", y, "inconsistent pending/paid n0 open0 un0 null maybe-taken");
  const z = await held(); await raw("update bookings set status = 'cancelled' where id = $1", [z.booking]); await eq("I3 a payment still pending on a cancelled booking", z, "inconsistent cancelled/pending n0 open0 un0 null");
  const o = await newPlayer(), v = await held(); await start(v); await raw("update payments set profile_id = $2 where id = $1", [v.pay, o]);
  const row = (await list(v.who))[0]; rep("I4 a payment that names another payer: listed, nothing of that payment shown", row?.state === "inconsistent" && row.payment_id === null && row.payment_status === null && row.attempts_total === 0, row);
  const oa = (await alone(o, LIST)).rows[0].a;
  rep("I4 and the named payer sees nothing of the booking, but is told of an unanswered attempt elsewhere", oa.rows.length === 0 && oa.unanswered_elsewhere === 1, oa);
  const u = await held(); await raw("update bookings set status = 'confirmed' where id = $1", [u.booking]); await raw("update payments set status = 'expired' where id = $1", [u.pay]); await eq("I5 a confirmed booking whose payment expired", u, "inconsistent confirmed/expired n0 open0 un0 null");
}
{ // ---- O: whose
  const a = await held(), b = await held(); await start(b);
  rep("O1 each player sees only their own", (await list(a.who)).every((r) => r.booking_id === a.booking) && (await list(b.who)).every((r) => r.booking_id === b.booking) && (await list(a.who)).length === 1);
  const c = await device(a.who); const r1 = rowsOf(await c.run(LIST), a.who).map((r) => r.booking_id);
  await c.c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [b.who, JSON.stringify({ sub: b.who, role: "authenticated" })]);
  const r2 = rowsOf(await c.run(LIST), b.who).map((r) => r.booking_id); await c.end();
  rep("O2 one connection reused for another account (as the API does): the second one's rows only", r1.join() === a.booking && r2.join() === b.booking);
  const d = await device(a.who); await d.c.query("select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true)"); const n = await d.run(LIST); await d.end(n);
  rep("O3 signed in without an account: an error, never an empty list", n.refused === "not_authenticated", n);
  const e = await device(a.who); await e.c.query("set local role anon"); const an = await e.run(LIST); await e.end(an); rep("O4 a visitor may not call it", an.code === "42501", an.refused);
  rep("O5 read-only: Postgres itself refuses a write in it (stable)", (await one("select provolatile from pg_proc where proname = 'my_unfinished_payments'")) === "s");
}
{ // ---- C: while everything happens at once, a booking money may still reach is never missing from the list
  let reads = 0, missing = 0, errors = 0; const kinds = {};
  await Promise.all(Array.from({ length: 6 }, async (_, i) => {
    const x = await held(); let over = false, settling = false;
    const watch = (async () => { while (!over) { const before = settling; const r = await alone(x.who, LIST); reads++; if (r.refused) { errors++; continue; } const row = rowsOf(r, x.who).find((b) => b.booking_id === x.booking); if (!row && !before && !settling) missing++; if (row) kinds[row.state] = (kinds[row.state] ?? 0) + 1; } })();
    for (let k = 0; k < 1; k++) {
      const two = await Promise.all([1, 2].map(() => alone(x.who, START, [x.pay, randomUUID()])));   // two devices
      const id = await one("select id from payment_attempts where payment_id = $1 and provider_final_at is null", [x.pay]);
      if (i % 2) { await expire(x); await sweep(x); } await sleep(250);
      settling = true; await result(id, i % 3 === 0 ? "failed" : "succeeded", i % 3 === 0 ? null : `C-${i}`, i % 3 === 0 ? null : 1); void two;
    }
    await sleep(40); over = true; await watch;
  }));
  rep("C1 six players paying, expiring and settling at once: never missing before its final answer", missing === 0 && errors === 0 && reads > 60 && kinds.held > 0 && kinds.unsettled > 0, { reads, missing, errors, kinds });
}
{ // ---- cost
  const who = await newPlayer(); const court = await newCourt();
  await q("set session_replication_role = replica");
  await q(`insert into bookings (club_id, court_id, player_id, start_at, end_at, status, price_usd, source) select $1, $2, $3, now() - make_interval(days => g), now() - make_interval(days => g) + interval '1 hour', 'confirmed', 20, 'app' from generate_series(1, 2000) g`, [CLUB, court, who]);
  await q("set session_replication_role = origin"); await q("analyze bookings");
  const t0 = performance.now(); const r = await list(who); rep("T1 a player with 2,000 past bookings: an empty list, quickly", r.length === 0 && performance.now() - t0 < 500, `${Math.round(performance.now() - t0)} ms`);
}
{ // ---- E: the envelope, on every answer above
  const KEYS = "attempts_open,attempts_total,attempts_unanswered,booking_id,booking_status,end_at,hold_expires_at,last_attempt_at,last_attempt_no,last_attempt_status,no_fee_taken,payment_id,payment_status,profile_id,refunds_due,start_at,state,uncertain_until";
  const bad = envelopes.filter(([a, who]) => a.v !== 1 || a.complete !== true || a.profile_id !== who || a.count !== a.rows.length || !Number.isInteger(a.unanswered_elsewhere) || new Set(a.rows.map((r) => r.booking_id)).size !== a.rows.length
    || a.rows.some((r) => Object.keys(r).sort().join() !== KEYS || r.profile_id !== who || !["held", "unsettled", "refund_due", "inconsistent"].includes(r.state) || typeof r.no_fee_taken !== "boolean" || r.attempts_unanswered > r.attempts_total));
  rep(`E1 all ${envelopes.length} answers: version, account, complete, count = rows, every field in every row`, envelopes.length > 90 && bad.length === 0, bad[0]);
}
console.log(`unfinished payments: ${oks} passed, ${fails} failed`);
await admin.end(); process.exit(fails ? 1 : 0);
