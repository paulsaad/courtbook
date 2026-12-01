// Idempotency keys and the upcoming-booking limit under real concurrency (launch-completion audit, 1 Dec). The
// protections already exist (book_at_desk and hold_slot lock the player's profile row FOR UPDATE before reading the
// token or counting bookings; a unique (player_id, client_token) index backs it up), but no suite exercised them
// with concurrent sessions. Harness and invariants as in booking_races.mjs: ab / ba (one call waits on the other's
// open transaction) and sim (sent at the same instant).
//   K1  the same request retried concurrently with the same token: one booking; both calls answer with it
//   K2  one token, two different requests at once: one booking; the other is refused token_reused
//   K3  two players who happen to use the same token value: two separate bookings (the key is per player)
//   K4  the per-club upcoming limit with several simultaneous bookings on different courts: never exceeded
//   K5  hold_slot: the same token concurrently gives one hold (simulated club)
//   K6  a token replayed after its booking was cancelled: no new booking; the old one is returned as it is
//       (cancelled), never as a fresh confirmation
// CONTROL=1 (see the .sh): book_at_desk without the profile lock; K4 must then fail.
// Env: DB, PG_MODULE.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${detail}]`); } };
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// fixtures
const CLUB = await one("select id from clubs where slug = 'batroun'");
await q("update clubs set payment_mode = 'at_desk', cancel_cutoff_hours = 6, max_upcoming_bookings = 20 where id = $1", [CLUB]);
const U = (n) => `f0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P1 = U(1), P2 = U(2), S1 = U(3), S2 = U(4), X = U(5);   // two players, two desk staff of this club, staff of another
await q(`insert into auth.users (id, phone) values ($1,'+96170000001'),($2,'+96170000002'),($3,'+96170000003'),($4,'+96170000004'),($5,'+96170000005') on conflict do nothing`, [P1, P2, S1, S2, X]);
await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1)", [[P1, P2, S1, S2, X]]);
await q("insert into club_staff (club_id, profile_id) values ($1,$2),($1,$3) on conflict do nothing", [CLUB, S1, S2]);
await q("insert into club_staff (club_id, profile_id) select id, $1 from clubs where slug = 'other' on conflict do nothing", [X]);
let courtN = 0;
const newCourt = async () => one("insert into courts (club_id, name, sport, sort) values ($1, $2, 'padel', 900) returning id", [CLUB, `zz-race-${++courtN}`]);
const DAY = 3;
const at = async (hhmm, days = DAY) => one(`select ((current_date + ${days})::timestamp + $1::time) at time zone 'Asia/Beirut'`, [hhmm]);
const T10 = await at("10:00"), T11 = await at("11:00"), T1030 = await at("10:30"), T1130 = await at("11:30"), T12 = await at("12:00"), T13 = await at("13:00");

// ------------------------------------------------------------------ sessions
async function session(who) {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("begin");
  if (who === "service") { await c.query("set local role service_role"); await c.query("select set_config('request.jwt.claim.sub', '', true)"); }
  else {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
      [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
  }
  return {
    async run(sql, args) { try { const r = await c.query(sql, args); return { ok: true, rows: r.rows }; } catch (e) { return { ok: false, err: e.message }; } },
    async end() { try { await c.query("commit"); } catch { /* aborted: rolls back */ } await c.end(); },
  };
}
/** a = [who, sql, args], b likewise. Returns [resA, resB] in the order a, b. */
async function race(mode, a, b) {
  if (mode === "sim") {
    const [sa, sb] = await Promise.all([session(a[0]), session(b[0])]);
    // each commits as soon as its call returns (the other may be waiting on its locks)
    const done = (s, x) => s.run(x[1], x[2]).then(async (r) => { await s.end(); return r; });
    return Promise.all([done(sa, a), done(sb, b)]);
  }
  const [first, second] = mode === "ab" ? [a, b] : [b, a];
  const s1 = await session(first[0]), s2 = await session(second[0]);
  const r1 = await s1.run(first[1], first[2]);
  const p2 = s2.run(second[1], second[2]);       // starts while the first is uncommitted (blocks on its locks, or not)
  await sleep(250);
  await s1.end();
  const r2 = await p2;
  await s2.end();
  return mode === "ab" ? [r1, r2] : [r2, r1];
}
const short = (r) => (r.ok ? "ok" : r.err.replace(/^.*?ERROR:\s*/, "").slice(0, 60));

// invariants (booking_races.mjs I1, I2, I4) plus I6: no two bookings of one player share a token
async function invariants(label) {
  const i1 = await one(`select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id
    and a.status in ('confirmed','pending') and b.status in ('confirmed','pending') and a.period && b.period`);
  const i2 = await one(`select count(*) from bookings k join blocks x on x.court_id = k.court_id and x.period && k.period where k.status in ('confirmed','pending')`);
  const i4 = await one(`select count(*) from (select booking_id from payments group by booking_id having count(*) > 1) d`);
  const i6 = await one(`select count(*) from (select player_id, client_token from bookings where client_token is not null group by 1, 2 having count(*) > 1) d`);
  const bad = { i1: Number(i1), i2: Number(i2), i4: Number(i4), i6: Number(i6) };
  rep(`${label}: invariants hold`, Object.values(bad).every((v) => v === 0), JSON.stringify(bad));
}
const MODES = ["ab", "ba", "sim", "sim", "sim"];
const desk = (court, s, e, token) => ["select booking_id, already from book_at_desk($1,$2,$3,$4)", [court, s, e, token]];
const tokenRows = async (player, token) => q("select id, status from bookings where player_id = $1 and client_token = $2", [player, token]);
const uuid = () => crypto.randomUUID();

// ------------------------------------------------------------------ K1 same request, same token, concurrently
for (const mode of MODES) {
  const court = await newCourt(), t = uuid();
  const [ra, rb] = await race(mode, [P1, ...desk(court, T10, T11, t)], [P1, ...desk(court, T10, T11, t)]);
  const rows = await tokenRows(P1, t);
  const ids = [ra, rb].filter((r) => r.ok).map((r) => r.rows[0].booking_id);
  const already = [ra, rb].filter((r) => r.ok).map((r) => r.rows[0].already).sort();
  rep(`K1 same request retried concurrently with the same token [${mode}]: one booking, both calls return it`,
    ra.ok && rb.ok && rows.length === 1 && ids.every((x) => x === rows[0].id) && already.join() === "false,true",
    `${short(ra)} | ${short(rb)} | rows=${rows.length} already=${already}`);
}
await invariants("K1");

// ------------------------------------------------------------------ K2 one token, two different requests at once
for (const mode of MODES) {
  const c1 = await newCourt(), c2 = await newCourt(), t = uuid();
  const [ra, rb] = await race(mode, [P1, ...desk(c1, T10, T11, t)], [P1, ...desk(c2, T12, T13, t)]);
  const rows = await tokenRows(P1, t);
  const refused = [ra, rb].filter((r) => !r.ok).map((r) => short(r));
  rep(`K2 one token, two different requests at once [${mode}]: one booking, the other refused token_reused`,
    (ra.ok !== rb.ok) && rows.length === 1 && /token_reused/.test(refused[0] ?? ""), `${short(ra)} | ${short(rb)} | rows=${rows.length}`);
}
await invariants("K2");

// ------------------------------------------------------------------ K3 two players, the same token value
for (const mode of MODES) {
  const c1 = await newCourt(), c2 = await newCourt(), t = uuid();
  const [ra, rb] = await race(mode, [P1, ...desk(c1, T10, T11, t)], [P2, ...desk(c2, T10, T11, t)]);
  const a = await tokenRows(P1, t), b = await tokenRows(P2, t);
  rep(`K3 two players with the same token value [${mode}]: two separate bookings`, ra.ok && rb.ok && a.length === 1 && b.length === 1 && a[0].id !== b[0].id,
    `${short(ra)} | ${short(rb)}`);
}
await invariants("K3");

// ------------------------------------------------------------------ K4 the upcoming limit under concurrency
// limit 3; the player already has 2 upcoming; 5 bookings on 5 different courts sent at the same instant → exactly 1 more
await q("update clubs set max_upcoming_bookings = 3 where id = $1", [CLUB]);
for (let round = 0; round < 6; round++) {
  const P = U(100 + round);
  await q("insert into auth.users (id, phone) values ($1, $2) on conflict do nothing", [P, `+9617009${String(round).padStart(4, "0")}`]);
  await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = $1", [P]);
  for (const [hs, he] of [["08:00", "09:00"], ["09:00", "10:00"]]) {   // the 2 already held
    const c = await newCourt(), s = await session(P);
    const r = await s.run(...desk(c, await at(hs), await at(he), uuid())); await s.end();
    if (!r.ok) rep(`K4 round ${round} setup`, false, short(r));
  }
  const courts = []; for (let i = 0; i < 5; i++) courts.push(await newCourt());
  const sessions = await Promise.all(courts.map(() => session(P)));
  const results = await Promise.all(sessions.map((s, i) => s.run(...desk(courts[i], T10, T11, uuid())).then(async (r) => { await s.end(); return r; })));
  const won = results.filter((r) => r.ok).length;
  const limited = results.filter((r) => !r.ok && /too_many_upcoming/.test(r.err)).length;
  const upcoming = Number(await one("select count(*) from bookings where player_id = $1 and club_id = $2 and status = 'confirmed' and start_at > now()", [P, CLUB]));
  rep(`K4 round ${round}: 5 simultaneous bookings against a limit of 3 with 2 held: exactly 1 more, 4 refused too_many_upcoming`,
    won === 1 && limited === 4 && upcoming === 3, `won=${won} limited=${limited} upcoming=${upcoming} ${results.map(short).join(" | ")}`);
}
await q("update clubs set max_upcoming_bookings = 20 where id = $1", [CLUB]);
await invariants("K4");

// ------------------------------------------------------------------ K6 a token replayed after its booking was cancelled
{
  const court = await newCourt(), t = uuid();
  const s1 = await session(P1); const r1 = await s1.run(...desk(court, T10, T11, t)); await s1.end();
  const s2 = await session(P1); const c = await s2.run("select cancel_booking($1, false)", [r1.rows?.[0]?.booking_id]); await s2.end();
  const s3 = await session(P1); const r3 = await s3.run(...desk(court, T10, T11, t)); await s3.end();
  const rows = await tokenRows(P1, t);
  rep("K6 a token replayed after its booking was cancelled: no new booking; the cancelled one comes back marked already (the page shows its real status)",
    r1.ok && c.ok && r3.ok && r3.rows[0].already === true && r3.rows[0].booking_id === r1.rows[0].booking_id && rows.length === 1 && rows[0].status === "cancelled",
    `${short(r1)} | ${short(c)} | ${short(r3)} | rows=${JSON.stringify(rows)}`);
}

// ------------------------------------------------------------------ K5 hold_slot, same token concurrently (simulated club)
await q("update clubs set payment_mode = 'simulated' where id = $1", [CLUB]);
for (const mode of MODES) {
  const court = await newCourt(), t = uuid();
  const h = ["select booking_id, already from hold_slot($1,$2,$3,$4,$5)", [CLUB, court, T10, T11, t]];
  const [ra, rb] = await race(mode, [P2, ...h], [P2, ...h]);
  const rows = await tokenRows(P2, t);
  rep(`K5 hold_slot retried concurrently with the same token [${mode}]: one hold`, ra.ok && rb.ok && rows.length === 1 && rows[0].status === "pending",
    `${short(ra)} | ${short(rb)} | rows=${JSON.stringify(rows)}`);
}
await invariants("K5");

await admin.end();
console.log(`\n${oks} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
