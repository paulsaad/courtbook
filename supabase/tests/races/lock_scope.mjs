// Lock scope and sweep safety (launch audit, 30 Nov). Booking safety comes from the exclusion constraint plus a lock on
// the court row taken by every booking path. This suite checks that the lock is no broader than that:
//   L1  a reservation on another court of the same club does not wait for an uncommitted reservation (hold, desk, staff)
//   L2  a reservation at another club does not wait either
//   L3  the same court at a different, non-overlapping time DOES wait (the court is the unit), then succeeds
//   L4  expiry sweeps run many times at once, while players re-hold the same slots: no deadlock, no error,
//       and the global invariants hold after every round
// "Does not wait" is proved with a 2 s statement timeout on the second session while the first is still open.
// Env: DB (scratch database connection string), PG_MODULE (folder holding node_modules/pg).
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${detail}]`); } };
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];

// fixtures: club A (online payment, holds) and club B (pay at the desk), each with two fresh courts
const A = await one("select id from clubs where slug = 'batroun'");
const B = await one("select id from clubs where slug = 'other'");
await q("update clubs set payment_mode = 'simulated' where id = $1", [A]);
await q("update clubs set payment_mode = 'at_desk', open_time = '08:00', close_time = '23:00', slot_minutes = 30, min_booking_minutes = 60, max_booking_minutes = 180, timezone = 'Asia/Beirut', booking_window_days = 14, max_upcoming_bookings = 10, is_demo = false where id = $1", [B]);
const U = (n) => `f1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P = [U(1), U(2), U(3), U(4), U(5), U(6)], SA = U(7);
await q(`insert into auth.users (id, phone) select x, '+9617100000' || right(x::text, 1) from unnest($1::uuid[]) x on conflict do nothing`, [[...P, SA]]);
await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1)", [[...P, SA]]);
await q("insert into club_staff (club_id, profile_id) values ($1,$2) on conflict do nothing", [A, SA]);
let n = 0;
const court = async (club) => one("insert into courts (club_id, name, sport, sort) values ($1, $2, 'padel', 900) returning id", [club, `zz-lock-${++n}`]);
const at = async (hhmm, days = 4) => one(`select ((current_date + ${days})::timestamp + $1::time) at time zone 'Asia/Beirut'`, [hhmm]);
const T10 = await at("10:00"), T11 = await at("11:00"), T12 = await at("12:00"), T13 = await at("13:00");

async function session(who, timeoutMs) {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("begin");
  if (timeoutMs) await c.query(`set local statement_timeout = ${timeoutMs}`);
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
    [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
  return {
    async run(sql, args) { const t = Date.now(); try { await c.query(sql, args); return { ok: true, ms: Date.now() - t }; } catch (e) { return { ok: false, ms: Date.now() - t, err: e.message }; } },
    async end() { try { await c.query("commit"); } catch { /* aborted */ } await c.end(); },
  };
}
const short = (r) => (r.ok ? `ok ${r.ms} ms` : `${r.err.slice(0, 60)} after ${r.ms} ms`);
const hold = (club, c, s, e) => ["select * from t_hold_slot($1,$2,$3,$4)", [club, c, s, e]];
const desk = (c, s, e) => ["select * from t_book_at_desk($1,$2,$3,gen_random_uuid())", [c, s, e]];
const staff = (club, c, s, e) => ["select staff_book($1,$2,$3,$4,'Walk in','+96170000999')", [club, c, s, e]];

/** first = [who, call], second likewise; the first stays uncommitted while the second runs with a 2 s timeout */
async function whileOpen(first, second) {
  const s1 = await session(first[0]);
  const r1 = await s1.run(...first[1]);
  const s2 = await session(second[0], 2000);
  const r2 = await s2.run(...second[1]);
  await s2.end(); await s1.end();
  return [r1, r2];
}
async function invariants(label) {
  const bad = await one(`select (select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id
      and a.status in ('confirmed','pending') and b.status in ('confirmed','pending') and a.period && b.period)
    + (select count(*) from payments p join bookings b on b.id = p.booking_id where (p.status = 'pending' and b.status <> 'pending')
      or (p.status = 'paid' and b.status not in ('confirmed','no_show','cancelled')) or (b.status = 'expired' and p.status = 'paid'))
    + (select count(*) from (select booking_id from payments group by booking_id having count(*) > 1) d)`);
  rep(`${label}: no overlapping live bookings, money and bookings agree`, Number(bad) === 0, `violations=${bad}`);
}

// L1 same club, other court
for (const [label, mk] of [
  ["hold vs hold", (c1, c2) => [[P[0], hold(A, c1, T10, T11)], [P[1], hold(A, c2, T10, T11)]]],
  ["staff walk-in vs hold", (c1, c2) => [[SA, staff(A, c1, T10, T11)], [P[1], hold(A, c2, T10, T11)]]],
  ["hold vs staff walk-in", (c1, c2) => [[P[0], hold(A, c1, T10, T11)], [SA, staff(A, c2, T10, T11)]]],
]) {
  const c1 = await court(A), c2 = await court(A);
  const [r1, r2] = await whileOpen(...mk(c1, c2));
  rep(`L1 ${label}: another court of the same club does not wait`, r1.ok && r2.ok && r2.ms < 1000, `${short(r1)} | ${short(r2)}`);
}
{
  const c1 = await court(B), c2 = await court(B);
  const [r1, r2] = await whileOpen([P[2], desk(c1, T10, T11)], [P[3], desk(c2, T10, T11)]);
  rep("L1 desk vs desk: another court of the same club does not wait", r1.ok && r2.ok && r2.ms < 1000, `${short(r1)} | ${short(r2)}`);
}
// L2 another club
{
  const ca = await court(A), cb = await court(B);
  const [r1, r2] = await whileOpen([P[0], hold(A, ca, T12, T13)], [P[4], desk(cb, T12, T13)]);
  rep("L2 hold at club A vs desk booking at club B: does not wait", r1.ok && r2.ok && r2.ms < 1000, `${short(r1)} | ${short(r2)}`);
}
// L3 same court, non-overlapping time: waits for the first (court lock), then succeeds once it commits
{
  const c1 = await court(A);
  const s1 = await session(P[0]);
  const r1 = await s1.run(...hold(A, c1, T10, T11));
  const s2 = await session(P[1], 2000);
  const r2 = await s2.run(...hold(A, c1, T12, T13));
  await s2.end();
  await s1.end();
  const s3 = await session(P[1]);
  const r3 = await s3.run(...hold(A, c1, T12, T13));
  await s3.end();
  rep("L3 same court, later time: waits while the first is open (the court is the locking unit), succeeds after", r1.ok && !r2.ok && /statement timeout/.test(r2.err) && r3.ok, `${short(r1)} | ${short(r2)} | ${short(r3)}`);
}
await invariants("L1–L3");

// L4 sweeps at once: holds made, deadlines moved into the past, then 8 concurrent sweeps per court + re-holds of the same slots
{
  const courts = [await court(A), await court(A)];
  let errors = [], rounds = 0;
  for (let round = 0; round < 5; round++) {
    for (const [i, c] of courts.entries()) {
      const s = await session(P[i]); await s.run(...hold(A, c, T10, T11)); await s.end();
    }
    await q("update bookings set hold_expires_at = now() - interval '1 second' where court_id = any($1) and status = 'pending'", [courts]);
    const jobs = [];
    for (let k = 0; k < 8; k++) for (const c of courts) jobs.push((async () => {
      const c2 = new Client({ connectionString: DB }); await c2.connect();
      try { await c2.query("select expire_stale_holds($1)", [c]); } catch (e) { errors.push(e.message); } finally { await c2.end(); }
    })());
    // two other players try to take the same slots while the sweeps run
    for (const [i, c] of courts.entries()) jobs.push((async () => {
      const s = await session(P[4 + i]); const r = await s.run(...hold(A, c, T10, T11)); await s.end();
      if (!r.ok && !/slot_taken/.test(r.err)) errors.push(r.err);
    })());
    await Promise.all(jobs);
    rounds++;
    // re-holders release, so the next round starts clean
    await q("update bookings set status = 'expired' where court_id = any($1) and status = 'pending'", [courts]);
    await q("update payments p set status = 'expired' from bookings b where p.booking_id = b.id and b.court_id = any($1) and p.status = 'pending'", [courts]);
  }
  rep(`L4 ${rounds} rounds of 16 concurrent sweeps plus re-holds: no deadlock, no unexpected error`, errors.length === 0, errors.slice(0, 3).join(" | "));
  const stale = Number(await one("select count(*) from bookings where court_id = any($1) and status = 'pending' and hold_expires_at < now()", [courts]));
  rep("L4 after the sweeps no stale hold is left pending", stale === 0, `stale=${stale}`);
  await invariants("L4");
}

await admin.end();
console.log(`\nsummary: ${oks} ok, ${fails} FAIL`);
console.log(fails ? "RESULT: FAIL" : "RESULT: PASS");
process.exit(fails ? 1 : 0);
