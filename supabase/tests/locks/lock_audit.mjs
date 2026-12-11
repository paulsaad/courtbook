// WS2 (9 Dec): lock-order audit under REAL concurrency. Every scenario runs on committed PostgreSQL sessions of a
// scratch copy of the local replica, with the legacy doors closed (0133 switch), at a fee_online club, and records
// for every call: the outcome, its SQLSTATE and how long it waited. A deadlock (40P01) anywhere is a FAIL.
//
// Interleavings per scenario:
//   ab / ba   the first call runs inside an open transaction; the second starts while it is uncommitted; the first
//             commits after 250 ms, then the second
//   sim ×N    both (or all) calls sent at the same instant, each committing as soon as it returns
//   window    (where named) a blocker session holds one lock so that one call is parked at a chosen statement while
//             the other runs: this is how the narrow windows between two statements of one function are made wide
//   inject    (only where named) a COPY of one function with pg_sleep() between two of its statements, on this
//             scratch database only: it models the scheduler pausing that transaction there. Never a production change.
//
// After every scenario the global invariants are checked (I1-I4, I6-I9 from races/booking_races.mjs, plus L1: no
// session still waiting, L2: no transaction left open).
// Env: DB, PG_MODULE. Run through lock_audit.sh.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
const SIMS = Number(process.env.SIMS ?? 6);
let oks = 0, fails = 0;
const deadlocks = [];
const log = [];   // every call: scenario, mode, call, outcome, sqlstate, ms
const rep = (name, cond, detail = "") => { if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${detail}]`); } };
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uuid = () => crypto.randomUUID();

// ------------------------------------------------------------------ fixtures
const CLUB = await one("select id from clubs where slug = 'batroun'");
await q("update app_settings set value = 'refused' where key = 'legacy_booking'");   // the switch (local scratch only)
await q("update clubs set payment_mode = 'fee_online', service_fee_usd = 1, cancel_cutoff_hours = 6, max_upcoming_bookings = 20 where id = $1", [CLUB]);
const U = (n) => `f1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PLAYERS = Array.from({ length: 12 }, (_, i) => U(i + 1));
const [P1, P2] = PLAYERS; const S1 = U(50), S2 = U(51);
for (const id of [...PLAYERS, S1, S2]) await q("insert into auth.users (id, phone) values ($1, $2) on conflict do nothing", [id, `+9617${id.slice(-7)}`]);
await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app', name = 'Lock tester' where id = any($1)", [[...PLAYERS, S1, S2]]);
await q("insert into club_staff (club_id, profile_id) values ($1,$2),($1,$3) on conflict do nothing", [CLUB, S1, S2]);
let courtN = 0;
const newCourt = async () => one("insert into courts (club_id, name, sport, sort) values ($1, $2, 'padel', 900) returning id", [CLUB, `zz-lock-${++courtN}`]);
const at = async (hhmm, days = 3) => one(`select ((current_date + ${days})::timestamp + $1::time) at time zone 'Asia/Beirut'`, [hhmm]);
const T10 = await at("10:00"), T11 = await at("11:00"), T12 = await at("12:00"), T13 = await at("13:00");

// ------------------------------------------------------------------ sessions
async function session(who) {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("begin");
  if (who === "service") { await c.query("set local role service_role"); await c.query("select set_config('request.jwt.claim.sub', '', true)"); }
  else if (who === "owner") { /* table owner: a blocker or the deletion worker's admin-less path */ }
  else {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
      [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
  }
  const pid = (await c.query("select pg_backend_pid() p")).rows[0].p;
  return {
    pid,
    async run(sql, args) {
      const t0 = Date.now();
      try { const r = await c.query(sql, args); return { ok: true, rows: r.rows, ms: Date.now() - t0 }; }
      catch (e) { return { ok: false, err: e.message, code: e.code, ms: Date.now() - t0 }; }
    },
    async end() { try { await c.query("commit"); } catch { /* aborted: rolls back */ } await c.end(); },
    async rollback() { try { await c.query("rollback"); } catch {} await c.end(); },
  };
}
/** a reserve_quoted answer that holds or books (price_changed is an ok answer that reserves nothing) */
const reserved = (r) => r.ok && ["held", "booked"].includes(r.rows[0]?.r?.result) ? r.rows[0].r.booking_id : null;
const short = (r) => (r.ok ? "ok" : `${r.code}:${r.err.replace(/^.*?ERROR:\s*/, "").slice(0, 50)}`);
function note(scn, mode, rs) {
  rs.forEach((r, i) => {
    log.push({ scn, mode, call: i, outcome: r.ok ? "ok" : r.err.slice(0, 80), code: r.code ?? null, ms: r.ms });
    if (r.code === "40P01") deadlocks.push({ scn, mode, call: i, err: r.err });
  });
}
/** calls = [[who, sql, args], ...]; every call in its own session. */
async function race(scn, mode, calls) {
  let rs;
  if (mode.startsWith("sim")) {
    const ss = await Promise.all(calls.map((c) => session(c[0])));
    rs = await Promise.all(ss.map((s, i) => s.run(calls[i][1], calls[i][2]).then(async (r) => { await s.end(); return r; })));
  } else {
    const order = mode === "ab" ? calls : [...calls].reverse();
    const s1 = await session(order[0][0]), s2 = await session(order[1][0]);
    const r1 = await s1.run(order[0][1], order[0][2]);
    const p2 = s2.run(order[1][1], order[1][2]);
    await sleep(250);
    await s1.end();
    const r2 = await p2; await s2.end();
    rs = mode === "ab" ? [r1, r2] : [r2, r1];
  }
  note(scn, mode, rs);
  return rs;
}
/** A blocker holds `lockSql` (as the owner) while `parked` starts (and waits on it), then `other` runs to completion
 *  (or blocks), then the blocker releases. Models a wide gap between two statements of `parked`. */
async function windowed(scn, lockSql, lockArgs, parked, other, { otherFirstMs = 300 } = {}) {
  const blk = await session("owner"); await blk.run(lockSql, lockArgs);
  const sp = await session(parked[0]); const pp = sp.run(parked[1], parked[2]);
  await sleep(200);
  const so = await session(other[0]); const po = so.run(other[1], other[2]);
  await sleep(otherFirstMs);
  await blk.end();
  const [rp, ro] = await Promise.all([pp.then(async (r) => { await sp.end(); return r; }), po.then(async (r) => { await so.end(); return r; })]);
  note(scn, "window", [rp, ro]);
  return [rp, ro];
}

// ------------------------------------------------------------------ calls
const quote = async (court, s, e) => one("select booking_quote($1,$2,$3)", [court, s, e]);
const reserveCall = (who, court, s, e, qt, token = uuid()) => [who, "select reserve_quoted($1,$2,$3,$4,$5) as r", [court, s, e, token, qt]];
async function reserveSolo(who, court, s = T10, e = T11) {
  const qt = await quote(court, s, e);
  const ses = await session(who); const r = await ses.run("select reserve_quoted($1,$2,$3,$4,$5) as r", [court, s, e, uuid(), qt]); await ses.end();
  if (!r.ok) throw new Error(`reserve: ${r.err}`);
  const bk = reserved(r); if (!bk) throw new Error(`reserve: ${JSON.stringify(r.rows[0])}`);
  return { booking: bk, payment: await one("select id from payments where booking_id = $1", [bk]) };
}
const startCall = (who, payment, key = uuid()) => [who, "select attempt_id from start_payment_attempt($1,$2)", [payment, key]];
async function attemptSolo(who, payment) {
  const s = await session(who); const r = await s.run("select attempt_id from start_payment_attempt($1,$2)", [payment, uuid()]); await s.end();
  if (!r.ok) throw new Error(`attempt: ${r.err}`);
  await q("select open_payment_attempt($1, 'https://pay.example/x', 's')", [r.rows[0].attempt_id]);
  return r.rows[0].attempt_id;
}
let refN = 0;
const successCall = (attempt, ref = `lk-${++refN}`) => ["service", "select record_attempt_result($1,'succeeded',$2,1,'USD') as r", [attempt, ref]];
const resultCall = (attempt, result) => ["service", "select record_attempt_result($1,$2) as r", [attempt, result]];
const reconcileCall = (attempt, ref) => ["service", "select reconcile_provider_charge('simulated',$1,$2,1,'USD') as r", [attempt, ref]];
const cancelCall = (who, booking) => [who, "select cancel_booking($1)", [booking]];
const releaseCall = (who, booking) => [who, "select release_hold($1) as r", [booking]];
async function resolve(attempt) { await q("select record_attempt_result($1,'expired')", [attempt]); }
// resolve every unresolved attempt of these players (rule P would otherwise refuse their next scenario)
async function clean(players = PLAYERS) {
  await q(`select record_attempt_result(a.id, 'expired') from payment_attempts a join payments p on p.id = a.payment_id
           where p.profile_id = any($1) and a.provider_final_at is null`, [players]);
  await q("update payments set status = 'expired' where profile_id = any($1) and status = 'pending'", [players]);
  await q("update bookings set status = 'expired' where player_id = any($1) and status = 'pending'", [players]);
  // the club's cap on upcoming bookings would refuse later scenarios: confirmed test bookings are cancelled (their fee
  // stays kept: a cancellation by the player after confirmation keeps it, which the invariants allow)
  await q("update bookings set status = 'cancelled', cancelled_at = now() where player_id = any($1) and status = 'confirmed'", [players]);
}

// ------------------------------------------------------------------ invariants (as races/booking_races.mjs, FEE)
async function invariants(label) {
  const bad = {};
  bad.i1 = Number(await one(`select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id
    and a.status in ('confirmed','pending') and b.status in ('confirmed','pending') and a.period && b.period`));
  bad.i2 = Number(await one(`select count(*) from bookings k join blocks x on x.court_id = k.court_id and x.period && k.period where k.status in ('confirmed','pending')`));
  bad.i3 = Number(await one(`select count(*) from payments p join bookings b on b.id = p.booking_id where
      (p.status = 'pending' and b.status <> 'pending') or (p.status = 'paid' and b.status not in ('confirmed','no_show','cancelled'))
   or (b.status = 'expired' and p.status = 'paid')`));
  bad.i6 = Number(await one(`select count(*) from payment_attempts a where (a.status = 'succeeded') <> ((select count(*) from fee_charges c where c.attempt_id = a.id and c.reason is distinct from 'extra_charge') = 1)`))
    + Number(await one(`select count(*) from (select payment_id from payment_attempts where provider_final_at is null group by 1 having count(*) > 1) d`));
  bad.i7 = Number(await one(`select count(*) from payments p where p.kind = 'fee_only' and (p.status = 'paid') <> ((select count(*) from fee_charges c where c.payment_id = p.id and c.disposition = 'kept') = 1)`));
  bad.i8 = Number(await one(`select count(*) from bookings b join payments p on p.booking_id = b.id where p.kind = 'fee_only' and b.status = 'confirmed'
      and not exists (select 1 from fee_charges c where c.payment_id = p.id and c.disposition = 'kept')`));
  bad.i9 = Number(await one(`select count(*) from (select provider, refund_reference from fee_charges where refund_reference is not null group by 1, 2 having count(*) > 1) d`));
  // rule P: a player never has two payments with an attempt started while another of theirs was unresolved
  bad.rp = Number(await one(`select count(*) from payment_attempts a join payments p on p.id = a.payment_id
      join payment_attempts o on o.id <> a.id join payments op on op.id = o.payment_id and op.profile_id = p.profile_id and op.id <> p.id
     where o.created_at < a.created_at and (o.provider_final_at is null or o.provider_final_at > a.created_at)
       and a.created_at - o.created_at < interval '24 hours'`));
  bad.l1 = Number(await one(`select count(*) from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`));
  rep(`${label}: invariants I1-I3, I6-I9, rule P, no session left waiting`, Object.values(bad).every((v) => v === 0), JSON.stringify(bad));
  // WS5: the independent finance check after every scenario (errors only; warnings are lateness, not contradiction)
  const { execFileSync } = await import("node:child_process");
  const out = execFileSync("psql", ["-X", "-q", "-At", "-F|", "-d", DB, "-v", "stale_refund_days=7", "-v", "stale_attempt_hours=48",
    "-f", "supabase/tools/finance_check.sql"], { encoding: "utf8" });
  const errs = out.split("\n").filter((l) => l.split("|")[1] === "error");
  rep(`${label}: finance check finds no contradiction`, errs.length === 0, errs.slice(0, 3).join(" ; "));
}
const MODES = ["ab", "ba", ...Array.from({ length: SIMS }, (_, i) => `sim${i}`)];
const noDeadlock = (scn) => rep(`${scn}: no deadlock (40P01) in any interleaving`, !deadlocks.some((d) => d.scn === scn), JSON.stringify(deadlocks.filter((d) => d.scn === scn)).slice(0, 300));

// ================================================================== scenarios
// 1. player reservation versus payment reconciliation (another player's attempt on the same court, adjacent hour)
{
  const S = "L01 reservation vs reconciliation";
  for (const mode of MODES) {
    const court = await newCourt();
    const h = await reserveSolo(P1, court, T10, T11); const a = await attemptSolo(P1, h.payment);
    const qt = await quote(court, T11, T12);
    const [rr, rc] = await race(S, mode, [reserveCall(P2, court, T11, T12, qt), reconcileCall(a, `rec-${++refN}`)]);
    rep(`${S} [${mode}]: both complete (${short(rr)} | ${short(rc)})`, rr.ok && rc.ok, `${short(rr)} | ${short(rc)}`);
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 2. payment callback versus booking cancellation
{
  const S = "L02 callback vs cancellation";
  for (const mode of MODES) {
    const court = await newCourt();
    const h = await reserveSolo(P1, court); const a = await attemptSolo(P1, h.payment);
    const [rs, rc] = await race(S, mode, [successCall(a), releaseCall(P1, h.booking)]);
    const ch = await q("select disposition from fee_charges where attempt_id = $1", [a]);
    const bk = await one("select status from bookings where id = $1", [h.booking]);
    // the charge is always recorded: kept with a confirmed booking (the player then cancels a confirmed booking:
    // release refuses), or owed back if the release won
    const okOut = rs.ok && ch.length === 1 && ((bk === "confirmed" && ch[0].disposition === "kept") || (bk !== "confirmed" && ch[0].disposition === "refund_due"));
    rep(`${S} [${mode}]: one charge, kept iff confirmed (${short(rs)} | ${short(rc)} | ${bk} ${ch.map((c) => c.disposition)})`, okOut, `${short(rs)} | ${short(rc)} ${bk} ${JSON.stringify(ch)}`);
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 3. payment initiation versus hold expiry (expiry is the database's own: 0134 made expire_stale_holds internal)
{
  const S = "L03 attempt vs hold expiry";
  for (const mode of MODES) {
    const court = await newCourt();
    const h = await reserveSolo(P1, court);
    await q("update bookings set hold_expires_at = now() + interval '150 milliseconds' where id = $1", [h.booking]);
    await sleep(150);
    const [ra, re] = await race(S, mode, [startCall(P1, h.payment), ["owner", "select expire_stale_holds($1)", [court]]]);
    const made = Number(await one("select count(*) from payment_attempts where payment_id = $1", [h.payment]));
    const bk = await one("select status from bookings where id = $1", [h.booking]);
    rep(`${S} [${mode}]: expiry completes; an attempt exists only if its start won (${short(ra)} | ${short(re)} | ${bk}, attempts ${made})`,
      re.ok && (ra.ok ? made === 1 : made === 0 && /hold_expired|not_payable/.test(ra.err)),
      `${short(ra)} | ${short(re)} ${bk} ${made}`);
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 4. club price change versus reservation (staff edits the price rule while a player reserves)
{
  const S = "L04 price change vs reservation";
  const rule = await one("select id from price_rules where club_id = $1 order by start_time limit 1", [CLUB]);
  for (const mode of MODES) {
    const court = await newCourt();
    const qt = await quote(court, T10, T11);
    const [rr, rp] = await race(S, mode, [reserveCall(P1, court, T10, T11, qt), [S1, "update price_rules set price_usd = price_usd + 1 where id = $1", [rule]]]);
    // reserved only at the accepted price, or refused price_changed; never a booking at a price the player did not see
    const bk = reserved(rr);
    const price = bk ? Number(await one("select price_usd from bookings where id = $1", [bk])) : null;
    const refused = rr.ok && rr.rows[0].r.result === "price_changed";
    rep(`${S} [${mode}]: booked at the accepted price or answered price_changed (${bk ? "booked" : refused ? "price_changed" : short(rr)} | ${short(rp)})`,
      rp.ok && (bk ? price === Number(qt.court_price) : refused), `${short(rr)} | ${short(rp)} ${price} vs ${qt.court_price}`);
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 5. price rule deletion versus reservation
{
  const S = "L05 price rule deletion vs reservation";
  for (const mode of MODES) {
    const court = await newCourt();
    const rid = await one("insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ($1,$2,127,'08:00','23:00',33,'lock') returning id", [CLUB, court]);
    const qt = await quote(court, T10, T11);
    const [rr, rd] = await race(S, mode, [reserveCall(P1, court, T10, T11, qt), [S1, "delete from price_rules where id = $1", [rid]]]);
    const bk = reserved(rr);
    const price = bk ? Number(await one("select price_usd from bookings where id = $1", [bk])) : null;
    const refused = (rr.ok && rr.rows[0].r.result === "price_changed") || (!rr.ok && /no_price_rule/.test(rr.err));
    rep(`${S} [${mode}]: booked at 33 (the accepted price) or refused (${bk ? "booked" : refused ? "refused" : short(rr)} | ${short(rd)})`,
      rd.ok && (bk ? price === 33 : refused), `${short(rr)} | ${short(rd)} ${price} ${JSON.stringify(rr.rows?.[0])}`.slice(0, 300));
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 6. staff move versus player cancellation (confirmed booking: pay the fee first)
{
  const S = "L06 staff move vs player cancellation";
  for (const mode of MODES) {
    const court = await newCourt(), court2 = await newCourt();
    const h = await reserveSolo(P1, court); const a = await attemptSolo(P1, h.payment);
    await q("select record_attempt_result($1,'succeeded',$2,1,'USD')", [a, `mv-${++refN}`]);
    const price = await one("select price_usd from bookings where id = $1", [h.booking]);
    const qp = await one("select booking_quote($1,$2,$3)->>'court_price'", [court2, T12, T13]);
    const [rm, rc] = await race(S, mode, [[S1, "select move_booking_priced($1,$2,$3,$4,$5,$6,$7,$8) as r", [h.booking, court2, T12, T13, qp, court, T10, T11]],
                                          cancelCall(P1, h.booking)]);
    const bk = (await q("select status, court_id from bookings where id = $1", [h.booking]))[0];
    rep(`${S} [${mode}]: one wins cleanly (${short(rm)} | ${short(rc)} | ${bk.status})`,
      (rm.ok || rc.ok) && (bk.status === "cancelled" ? rc.ok : rm.ok && bk.court_id === court2), `${short(rm)} | ${short(rc)} ${JSON.stringify(bk)} ${price}`);
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 7. payment callback versus account deletion (close, then the data step), and the start-vs-deletion windows
{
  const S = "L07 callback vs account deletion";
  for (const mode of MODES) {
    const who = PLAYERS[2 + (MODES.indexOf(mode) % 8)];
    await q("delete from account_deletions where subject_id = $1", [who]);
    const court = await newCourt();
    const h = await reserveSolo(who, court); const a = await attemptSolo(who, h.payment);
    await q("select close_account_internal($1, 'web')", [who]);
    const [rs, rd] = await race(S, mode, [successCall(a), ["owner", "select delete_account_data($1, false)", [who]]]);
    const ch = await q("select disposition from fee_charges where attempt_id = $1", [a]);
    rep(`${S} [${mode}]: deletion completes; the charge is recorded and owed back (${short(rs)} | ${short(rd)} | ${ch.map((c) => c.disposition)})`,
      rd.ok && rs.ok && ch.length === 1 && ch[0].disposition === "refund_due", `${short(rs)} | ${short(rd)} ${JSON.stringify(ch)}`);
    await q("delete from account_deletions where subject_id = $1", [who]);
    await clean([who]);
  }
  noDeadlock(S); await invariants(S);
}
{
  // 7w. the gap between start_payment_attempt's closure check and its player lock: the club row is held (a club setting
  // change in flight) while the player starts a payment; the account closes and the data step runs meanwhile.
  const S = "L07w start parked before the player lock vs close + deletion";
  const who = PLAYERS[11];
  await q("delete from account_deletions where subject_id = $1", [who]);
  const court = await newCourt();
  const h = await reserveSolo(who, court);
  const blk = await session("owner"); await blk.run("select 1 from clubs where id = $1 for update", [CLUB]);
  const sp = await session(who); const pp = sp.run("select attempt_id from start_payment_attempt($1,$2)", [h.payment, uuid()]);
  await sleep(250);
  await q("select close_account_internal($1, 'web')", [who]);
  const sd = await session("owner"); const pd = sd.run("select delete_account_data($1, false)", [who]);
  await sleep(250);
  await blk.end();
  const [rp, rd] = await Promise.all([pp.then(async (r) => { await sp.end(); return r; }), pd.then(async (r) => { await sd.end(); return r; })]);
  note(S, "window", [rp, rd]);
  const made = Number(await one("select count(*) from payment_attempts where payment_id = $1", [h.payment]));
  rep(`${S}: no attempt for a closed account (${short(rp)} | ${short(rd)} | attempts ${made})`, made === 0 && rd.ok, `${short(rp)} | ${short(rd)} ${made}`);
  noDeadlock(S);
  await q("delete from account_deletions where subject_id = $1", [who]); await clean([who]);
}
if (process.env.INJECT !== "0") {
  // 7i. the same cycle at its narrowest: a COPY of delete_account_data pauses between its first court lock and its
  // player lock (scratch database only), while a player whose closure check passed earlier takes the player lock and
  // then needs the court. Before the fix this is a deadlock.
  const S = "L07i deletion paused after its court lock vs start";
  const who = PLAYERS[10];
  await q("delete from account_deletions where subject_id = $1", [who]);
  const def = await one("select pg_get_functiondef('delete_account_data'::regproc)");
  const mark = "  perform 1 from profiles where id = p_subject for update;";
  if (!def.includes(mark)) { rep(`${S}: injection point found`, false, "mark missing"); }
  else {
    await q(def.replace(mark, "  perform pg_sleep(1.0);   -- INJECTED (lock audit, scratch only)\n" + mark));
    const court = await newCourt();
    const h = await reserveSolo(who, court);
    // the player's start passes its closure check, then waits on the club (held) ...
    const blk = await session("owner"); await blk.run("select 1 from clubs where id = $1 for update", [CLUB]);
    const sp = await session(who); const pp = sp.run("select attempt_id from start_payment_attempt($1,$2)", [h.payment, uuid()]);
    await sleep(200);
    await q("select close_account_internal($1, 'web')", [who]);
    // ... the data step takes the court and pauses; the club is released: the start takes the player, then wants the court
    const sd = await session("owner"); const pd = sd.run("select delete_account_data($1, false)", [who]);
    await sleep(300);
    await blk.end();
    const [rp, rd] = await Promise.all([pp.then(async (r) => { await sp.end(); return r; }), pd.then(async (r) => { await sd.end(); return r; })]);
    note(S, "inject", [rp, rd]);
    await q(def);   // the original definition back
    const made = Number(await one("select count(*) from payment_attempts where payment_id = $1", [h.payment]));
    rep(`${S}: no deadlock, no attempt for a closed account (${short(rp)} | ${short(rd)} | attempts ${made})`,
      rp.code !== "40P01" && rd.code !== "40P01" && made === 0 && rd.ok, `${short(rp)} | ${short(rd)} ${made}`);
    noDeadlock(S);
  }
  await q("delete from account_deletions where subject_id = $1", [who]); await clean([who]);
}
// 8. two payments by the same player. A player has one pending hold at a time (a new hold replaces the old one), so the
//    race is: an attempt starts on the current hold's payment while the same player reserves a new fee hold (which
//    would replace it). Rule P and the hold replacement both decide on the player row: exactly one may win.
{
  const S = "L08 two payments by one player";
  for (const mode of MODES) {
    const c1 = await newCourt(), c2 = await newCourt();
    const h1 = await reserveSolo(P1, c1);
    const qt = await quote(c2, T12, T13);
    const [ra, rr] = await race(S, mode, [startCall(P1, h1.payment), reserveCall(P1, c2, T12, T13, qt)]);
    const h2 = reserved(rr);
    const okOne = (ra.ok && !h2 && !rr.ok && /other_payment_unresolved/.test(rr.err)) || (!ra.ok && h2 && /not_payable|hold_expired/.test(ra.err));
    rep(`${S} [${mode}]: the attempt or the new hold, never both (${short(ra)} | ${h2 ? "held" : short(rr)})`, okOne, `${short(ra)} | ${short(rr)}`);
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 9. two attempts on the same payment
{
  const S = "L09 two attempts, one payment";
  for (const mode of MODES) {
    const court = await newCourt();
    const h = await reserveSolo(P1, court);
    const [ra, rb] = await race(S, mode, [startCall(P1, h.payment), startCall(P1, h.payment)]);
    const made = Number(await one("select count(*) from payment_attempts where payment_id = $1", [h.payment]));
    rep(`${S} [${mode}]: exactly one attempt (${short(ra)} | ${short(rb)})`, made === 1 && [ra, rb].filter((r) => r.ok).length === 1, `${short(ra)} | ${short(rb)} made=${made}`);
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 9b. the stamp of a new attempt (WS6 seed 42): its transaction begins BEFORE the provider's failure of the previous
//     attempt is recorded, waits for the payment while that is recorded, then starts attempt 2. created_at must be the
//     moment it was decided (after the resolution), or the history reads as two unresolved attempts at once.
{
  const S = "L09b attempt stamped after the resolution it waited for";
  const court = await newCourt();
  const h = await reserveSolo(P1, court); const a1 = await attemptSolo(P1, h.payment);
  const sStart = await session(P1);                                     // begins now (now() of this transaction)
  await sleep(50);
  const sFail = await session("service");
  const rf = await sFail.run("select record_attempt_result($1, 'failed') as r", [a1]);   // holds the payment row
  const pStart = sStart.run("select attempt_id from start_payment_attempt($1,$2)", [h.payment, uuid()]);   // waits
  await sleep(250);
  await sFail.end();
  const rs = await pStart; await sStart.end();
  note(S, "window", [rf, rs]);
  const t = (await q("select a2.created_at > a1.provider_final_at as later from payment_attempts a1, payment_attempts a2 where a1.id = $1 and a2.id = $2", [a1, rs.ok ? rs.rows[0].attempt_id : a1]))[0];
  rep(`${S}: attempt 2 made, stamped after attempt 1's resolution (${short(rf)} | ${short(rs)})`, rf.ok && rs.ok && t?.later === true, JSON.stringify(t));
  await clean();
  await invariants(S);
}
// 9c. a provider's contradiction after a second attempt: attempt 1 failed (resolved), attempt 2 started, then the
//     provider reports attempt 1 succeeded after all (T11). The record keeps the first resolution's time, so the history
//     still shows attempt 2 started after attempt 1 was resolved (WS6 seed 42, 10,000 operations).
{
  const S = "L09c late success keeps the first resolution time";
  const court = await newCourt();
  const h = await reserveSolo(P1, court); const a1 = await attemptSolo(P1, h.payment);
  await q("select record_attempt_result($1, 'failed')", [a1]);
  const a2 = await attemptSolo(P1, h.payment);
  const r = await one("select record_attempt_result($1, 'succeeded', $2, 1, 'USD')", [a1, `lk-${++refN}`]);
  const t = (await q("select a1.provider_final_at < a2.created_at as ordered from payment_attempts a1, payment_attempts a2 where a1.id = $1 and a2.id = $2", [a1, a2]))[0];
  rep(`${S}: the contradiction is recorded (${r}) and attempt 1's resolution still precedes attempt 2`, r === "late" && t?.ordered === true, `${r} ${JSON.stringify(t)}`);
  await clean();
  await invariants(S);
}
// 10. concurrent reconciliation workers: two sweeps record the same provider success; and the callback with them
{
  const S = "L10 concurrent reconciliation workers";
  for (const mode of MODES) {
    const court = await newCourt();
    const h = await reserveSolo(P1, court); const a = await attemptSolo(P1, h.payment);
    const ref = `w-${++refN}`;
    const calls = mode.startsWith("sim") ? [successCall(a, ref), successCall(a, ref), reconcileCall(a, ref)] : [successCall(a, ref), reconcileCall(a, ref)];
    const rs = await race(S, mode, calls);
    const ch = Number(await one("select count(*) from fee_charges where attempt_id = $1", [a]));
    rep(`${S} [${mode}]: one charge, every worker answered (${rs.map(short).join(" | ")})`, ch === 1 && rs.every((r) => r.ok), `${rs.map(short).join(" | ")} charges=${ch}`);
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 11. reservation while a previous payment becomes unresolved (CourtBook's own timeout) or is resolved (provider expired)
{
  const S = "L11 reservation vs previous payment's state change";
  for (const mode of MODES) {
    const c1 = await newCourt(), c2 = await newCourt();
    const h1 = await reserveSolo(P1, c1); const a = await attemptSolo(P1, h1.payment);
    const kind = MODES.indexOf(mode) % 2 ? "unknown_timeout" : "expired";
    const qt = await quote(c2, T12, T13);
    const [rr, rx] = await race(S, mode, [reserveCall(P1, c2, T12, T13, qt), resultCall(a, kind)]);
    // rule P: while the first is unresolved (open, or timed out by CourtBook) a fee hold is refused; once the provider
    // answered 'expired' it may succeed. Never: a hold created while the attempt was unresolved.
    const fin = await one("select provider_final_at from payment_attempts where id = $1", [a]);
    const okOut = rx.ok && (rr.ok ? kind === "expired" && fin !== null : /other_payment_unresolved/.test(rr.err));
    rep(`${S} [${mode} ${kind}]: rule P holds (${short(rr)} | ${short(rx)})`, okOut, `${short(rr)} | ${short(rx)} final=${fin}`);
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 12. many players competing for the final slot
{
  const S = "L12 eight players, one slot";
  for (const mode of MODES.filter((m) => m.startsWith("sim"))) {
    const court = await newCourt();
    const qt = await quote(court, T10, T11);
    const rs = await race(S, mode, PLAYERS.slice(0, 8).map((p) => reserveCall(p, court, T10, T11, qt)));
    const won = rs.filter((r) => r.ok).length;
    rep(`${S} [${mode}]: exactly one booking, seven slot_taken (${won} won)`, won === 1 && rs.filter((r) => !r.ok).every((r) => /slot_taken/.test(r.err)), rs.map(short).join(" | "));
    await clean();
  }
  noDeadlock(S); await invariants(S);
}
// 13. notification recovery while booking and payment state change
{
  const S = "L13 notice recovery vs payment and cancellation";
  for (const mode of MODES) {
    const court = await newCourt();
    const h = await reserveSolo(P1, court); const a = await attemptSolo(P1, h.payment);
    const calls = [successCall(a), ["service", "select deliver_pending_notices()", []]];
    if (mode.startsWith("sim")) calls.push(releaseCall(P1, h.booking));
    const rs = await race(S, mode, calls);
    rep(`${S} [${mode}]: every call completes or refuses by name (${rs.map(short).join(" | ")})`, rs.every((r) => r.ok || (r.code && r.code !== "40P01" && r.code !== "XX000")), rs.map(short).join(" | "));
    await clean();
  }
  // the confirmation notices end up delivered exactly once each
  await q("select deliver_pending_notices()");
  const dup = Number(await one(`select count(*) from (select profile_id, booking_id, kind from notifications where booking_id is not null and kind = 'booking_confirmed' group by 1,2,3 having count(*) > 1) d`));
  rep(`${S}: no booking confirmation notice delivered twice`, dup === 0, `duplicates=${dup}`);
  noDeadlock(S); await invariants(S);
}

// ------------------------------------------------------------------ summary
const waits = log.filter((l) => l.ms >= 200).length;
console.log(`\ncalls: ${log.length}; waited >= 200 ms: ${waits}; longest: ${Math.max(...log.map((l) => l.ms))} ms; deadlocks: ${deadlocks.length}`);
const codes = {}; for (const l of log) if (l.code) codes[l.code] = (codes[l.code] ?? 0) + 1;
console.log(`sqlstates: ${JSON.stringify(codes)}`);
if (process.env.LOG) (await import("node:fs")).writeFileSync(process.env.LOG, JSON.stringify(log, null, 1));
console.log(`\nsummary: ${oks} ok, ${fails} FAIL`);
console.log(fails ? "RESULT: FAIL" : "RESULT: PASS");
await admin.end();
process.exit(fails ? 1 : 0);
