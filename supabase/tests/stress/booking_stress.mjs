// WS6 (9 Dec): seeded booking-safety stress. A deterministic list of OPS mixed operations is generated from SEED, then
// run by WORKERS concurrent committed sessions against a scratch copy of the local replica (legacy doors closed, one
// fee_online club and one at-desk club). The seed fixes WHICH operations run; the interleaving is the database's and
// differs between runs (that is the point). After the run the database is checked independently of the functions that
// wrote it: invariants I1-I3, I6-I9, rule P, the finance check (errors), and the request-token properties below.
//
// An operation's outcome is one of: done; refused by name (SQLSTATE P0001, or 23P01 from the overlap constraint);
// or UNEXPECTED (any other SQLSTATE: a deadlock, an internal error, a violated constraint). Unexpected outcomes fail
// the run and are printed with the operation, so a failing seed can be replayed: SEED=<n> OPS=<n> WORKERS=<n>.
// Env: DB, PG_MODULE, SEED (7), OPS (1000), WORKERS (8), OUT (optional JSON summary file).
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB, SEED = Number(process.env.SEED ?? 7), OPS = Number(process.env.OPS ?? 1000), WORKERS = Number(process.env.WORKERS ?? 8);
const t0 = Date.now();
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];

// ------------------------------------------------------------------ seeded generator (mulberry32)
let s = SEED >>> 0;
const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (p) => rnd() < p;
// uuids derived from the seed, so the operation list is reproducible
const sUuid = () => { const h = () => Math.floor(rnd() * 0x10000).toString(16).padStart(4, "0"); return `${h()}${h()}-${h()}-4${h().slice(1)}-a${h().slice(1)}-${h()}${h()}${h()}`; };

// ------------------------------------------------------------------ fixtures
await q("update app_settings set value = 'refused' where key = 'legacy_booking'");
const FEE = await one("select id from clubs where slug = 'batroun'");
const DESK = await one("select id from clubs where slug = 'other'");
await q("update clubs set payment_mode = 'fee_online', service_fee_usd = 1, max_upcoming_bookings = 20, booking_window_days = 14 where id = $1", [FEE]);
await q("update clubs set payment_mode = 'at_desk', active = true, max_upcoming_bookings = 20, booking_window_days = 14, open_time = '08:00', close_time = '23:00', min_booking_minutes = 60, max_booking_minutes = 120, slot_minutes = 30 where id = $1", [DESK]);
const U = (n) => `5e000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PLAYERS = Array.from({ length: 40 }, (_, i) => U(i + 1));
const STAFF = { [FEE]: [U(100), U(101)], [DESK]: [U(102), U(103)] };
for (const id of [...PLAYERS, ...Object.values(STAFF).flat()]) await q("insert into auth.users (id, phone) values ($1, $2) on conflict do nothing", [id, `+9617${id.slice(-7)}`]);
await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app', name = 'Stress' where id = any($1)", [[...PLAYERS, ...Object.values(STAFF).flat()]]);
for (const [club, st] of Object.entries(STAFF)) for (const p of st) await q("insert into club_staff (club_id, profile_id) values ($1, $2) on conflict do nothing", [club, p]);
const COURTS = {};
for (const [club, n] of [[FEE, 6], [DESK, 3]]) {
  COURTS[club] = [];
  for (let i = 0; i < n; i++) COURTS[club].push(await one("insert into courts (club_id, name, sport, sort) values ($1, $2, 'padel', 900) returning id", [club, `zz-stress-${club.slice(0, 4)}-${i}`]));
}
await q("insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) select $1, c, 127, '06:00', '23:59', 20, 'stress' from unnest($2::uuid[]) c", [DESK, COURTS[DESK]]);
const slotAt = async (day, minutes) => one(`select ((current_date + ${day})::timestamp + make_interval(mins => $1)) at time zone 'Asia/Beirut'`, [minutes]);
const RULES = (await q("select id from price_rules where club_id = $1 limit 5", [FEE])).map((r) => r.id);

// ------------------------------------------------------------------ the operation list
const KINDS = [
  ["reserve", 30], ["reserve_compete", 8], ["walkin", 7], ["block", 3], ["move", 6], ["player_cancel", 7], ["staff_cancel", 4],
  ["expire", 4], ["pay_success", 10], ["pay_unknown", 3], ["late_callback", 3], ["price_change", 3], ["club_close", 1],
  ["court_toggle", 2], ["dup_token", 4], ["interrupt", 2], ["lost_response", 4],
];
const total = KINDS.reduce((a, k) => a + k[1], 0);
const kindOf = () => { let r = rnd() * total; for (const [k, w] of KINDS) { if ((r -= w) < 0) return k; } return "reserve"; };
const ops = [];
for (let i = 0; i < OPS; i++) {
  const club = chance(0.75) ? FEE : DESK;
  const day = 2 + Math.floor(rnd() * 5);
  const startMin = (8 + Math.floor(rnd() * 13)) * 60 + (chance(0.5) ? 30 : 0);
  ops.push({ i, kind: kindOf(), club, court: pick(COURTS[club]), day, startMin, mins: pick([60, 90, 120]), player: pick(PLAYERS),
             staff: pick(STAFF[club]), token: sUuid(), r: rnd(), ref: `st-${SEED}-${i}` });
}

// ------------------------------------------------------------------ running
const results = [];   // { i, kind, outcome: done|refused|UNEXPECTED, code, msg, ms }
const tokens = { interrupted: [], replays: [], dupes: [] };
async function asWho(c, who) {
  if (who === "service") { await c.query("set local role service_role"); await c.query("select set_config('request.jwt.claim.sub', '', true)"); return; }
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
    [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
}
async function call(c, who, sql, args) {
  await c.query("begin");
  try { await asWho(c, who); const r = await c.query(sql, args); await c.query("commit"); return { ok: true, rows: r.rows }; }
  catch (e) { try { await c.query("rollback"); } catch {} return { ok: false, code: e.code, msg: e.message }; }
}
const classify = (r) => (r.ok ? "done" : ["P0001", "23P01"].includes(r.code) ? "refused" : "UNEXPECTED");
const reserveSql = "select reserve_quoted($1,$2,$3,$4,booking_quote($1,$2,$3)) as r";

async function runOp(c, o, L) {
  const s0 = await L.slotAt(o.day, o.startMin), e0 = await L.slotAt(o.day, o.startMin + o.mins);
  switch (o.kind) {
    case "reserve": case "reserve_compete": {
      if (o.kind === "reserve_compete") {   // a second player for the same slot, at the same instant
        const c2 = new Client({ connectionString: DB }); await c2.connect();
        const other = PLAYERS[(PLAYERS.indexOf(o.player) + 1 + Math.floor(o.r * 38)) % PLAYERS.length];
        const [r1, r2] = await Promise.all([call(c, o.player, reserveSql, [o.court, s0, e0, o.token]), call(c2, other, reserveSql, [o.court, s0, e0, sUuidFrom(o.token)])]);
        await c2.end(); return [r1, r2];
      }
      return [await call(c, o.player, reserveSql, [o.court, s0, e0, o.token])];
    }
    case "walkin": return [await call(c, o.staff, "select staff_book_req($1,$2,$3,$4,'Walk-in','+96170000000',$5) as r", [o.club, o.court, s0, e0, o.token])];
    case "block": return [await call(c, o.staff, "select staff_block($1,$2,$3,$4,'stress') as r", [o.club, o.court, s0, e0])];
    case "move": {
      const b = (await L.q("select id, court_id, start_at, end_at from bookings where club_id = $1 and status = 'confirmed' and start_at > now() order by md5(id::text || $2) limit 1", [o.club, o.token]))[0];
      if (!b) return [{ ok: true, rows: [], skipped: true }];
      const qp = await L.one("select (booking_quote($1,$2,$3))->>'court_price'", [o.court, s0, e0]).catch(() => null);
      return [await call(c, o.staff, "select move_booking_priced($1,$2,$3,$4,$5,$6,$7,$8) as r", [b.id, o.court, s0, e0, qp, b.court_id, b.start_at, b.end_at])];
    }
    case "player_cancel": {
      const b = (await L.q("select id, status from bookings where player_id = $1 and status in ('confirmed','pending') order by md5(id::text || $2) limit 1", [o.player, o.token]))[0];
      if (!b) return [{ ok: true, rows: [], skipped: true }];
      return [await call(c, o.player, b.status === "pending" ? "select release_hold($1) as r" : "select cancel_booking($1)", [b.id])];
    }
    case "staff_cancel": {
      const b = (await L.q("select id from bookings where club_id = $1 and status = 'confirmed' and start_at > now() order by md5(id::text || $2) limit 1", [o.club, o.token]))[0];
      if (!b) return [{ ok: true, rows: [], skipped: true }];
      return [await call(c, o.staff, "select club_cancel_booking($1, $2)", [b.id, o.r < 0.5])];
    }
    case "expire": {
      const b = (await L.q("select id, court_id from bookings where status = 'pending' order by md5(id::text || $1) limit 1", [o.token]))[0];
      if (!b) return [{ ok: true, rows: [], skipped: true }];
      // time passes, then the court is touched: the database's own lazy expiry, in its documented order (court first).
      // expire_stale_holds is internal since 0134 (no client role may call it), so this runs as the owner.
      try {
        await L.q("begin");
        await L.q("select 1 from courts where id = $1 for update", [b.court_id]);
        await L.q("update bookings set hold_expires_at = now() - interval '1 second' where id = $1 and status = 'pending'", [b.id]);
        await L.q("select expire_stale_holds($1)", [b.court_id]);
        await L.q("commit");
        return [{ ok: true, rows: [] }];
      } catch (e) { await L.q("rollback").catch(() => {}); return [{ ok: false, code: e.code, msg: e.message }]; }
    }
    case "pay_success": case "pay_unknown": {
      const p = (await L.q("select p.id, p.profile_id from payments p join bookings b on b.id = p.booking_id where p.status = 'pending' and b.status = 'pending' and p.kind = 'fee_only' order by md5(p.id::text || $1) limit 1", [o.token]))[0];
      if (!p) return [{ ok: true, rows: [], skipped: true }];
      const a = await call(c, p.profile_id, "select attempt_id from start_payment_attempt($1,$2)", [p.id, o.token]);
      if (!a.ok) return [a];
      const id = a.rows[0].attempt_id;
      const r = o.kind === "pay_success" ? await call(c, "service", "select record_attempt_result($1,'succeeded',$2,1,'USD') as r", [id, o.ref])
        : await call(c, "service", "select record_attempt_result($1, $2) as r", [id, o.r < 0.5 ? "unknown_timeout" : "failed"]);
      return [a, r];
    }
    case "late_callback": {
      const a = (await L.q("select id from payment_attempts where provider_final_at is null order by md5(id::text || $1) limit 1", [o.token]))[0];
      if (!a) return [{ ok: true, rows: [], skipped: true }];
      return [await call(c, "service", "select record_attempt_result($1,'succeeded',$2,1,'USD') as r", [a.id, o.ref])];
    }
    case "price_change": {
      if (o.club !== FEE || !RULES.length) return [{ ok: true, rows: [], skipped: true }];
      return [await call(c, o.staff, "update price_rules set price_usd = greatest(5, price_usd + $2) where id = $1", [pick(RULES), o.r < 0.5 ? 1 : -1])];
    }
    case "club_close": return [await call(c, o.staff, "select close_club($1,$2,$3,'stress closure') as r", [o.club, s0, await L.slotAt(o.day, o.startMin + 30)])];
    case "court_toggle": return [await call(c, o.staff, "update courts set active = not active where id = $1", [o.court])];
    case "dup_token": {
      // the token of an earlier reservation, sent again with another slot: never a second booking under one token
      const prev = (await L.q("select client_token, id from bookings where client_token is not null and player_id is not null order by md5(id::text || $1) limit 1", [o.token]))[0];
      if (!prev) return [{ ok: true, rows: [], skipped: true }];
      const owner = await L.one("select player_id from bookings where id = $1", [prev.id]);
      const r = await call(c, owner, reserveSql, [o.court, s0, e0, prev.client_token]);
      tokens.dupes.push({ token: prev.client_token, first: prev.id, answer: r.ok ? r.rows[0].r : null });
      return [r];
    }
    case "interrupt": {
      // the connection drops in the middle of a reservation: nothing it did may remain
      const ci = new Client({ connectionString: DB }); ci.on("error", () => {}); await ci.connect();
      const pid = (await ci.query("select pg_backend_pid() p")).rows[0].p;
      await ci.query("begin"); await asWho(ci, o.player);
      try { await ci.query(reserveSql, [o.court, s0, e0, o.token]); } catch {}
      await L.q("select pg_terminate_backend($1)", [pid]).catch(() => {});
      await ci.end().catch(() => {});
      tokens.interrupted.push(o.token);
      return [{ ok: true, rows: [] }];
    }
    case "lost_response": {
      // the answer is lost; the client retries with the same token and must get the same booking (or the same refusal)
      const r1 = await call(c, o.player, reserveSql, [o.court, s0, e0, o.token]);
      const r2 = await call(c, o.player, reserveSql, [o.court, s0, e0, o.token]);
      tokens.replays.push({ token: o.token, a: r1.ok ? r1.rows[0].r : { err: r1.msg }, b: r2.ok ? r2.rows[0].r : { err: r2.msg } });
      return [r1, r2];
    }
  }
  return [{ ok: true, rows: [] }];
}
function sUuidFrom(t) { return t.slice(0, 24) + t.slice(24).split("").reverse().join(""); }   // a different, still seed-derived token

let next = 0;
async function worker() {
  const c = new Client({ connectionString: DB }); await c.connect();
  // this worker's own owner connection for lookups (one shared client would queue every worker behind it)
  const lc = new Client({ connectionString: DB }); await lc.connect();
  const L = { q: async (sql, args = []) => (await lc.query(sql, args)).rows };
  L.one = async (sql, args = []) => Object.values((await L.q(sql, args))[0] ?? {})[0];
  L.slotAt = async (day, minutes) => L.one(`select ((current_date + ${day})::timestamp + make_interval(mins => $1)) at time zone 'Asia/Beirut'`, [minutes]);
  for (;;) {
    const i = next++; if (i >= ops.length) break;
    const o = ops[i]; const st = Date.now();
    let rs;
    try { rs = await runOp(c, o, L); } catch (e) { rs = [{ ok: false, code: e.code ?? "HARNESS", msg: e.message }]; }
    for (const r of rs) results.push({ i, kind: o.kind, outcome: r.skipped ? "skipped" : classify(r), code: r.code ?? null, msg: r.ok ? null : (r.msg ?? "").slice(0, 120), ms: Date.now() - st });
  }
  await c.end(); await lc.end();
}
await Promise.all(Array.from({ length: WORKERS }, worker));
const elapsed = Date.now() - t0;

// ------------------------------------------------------------------ independent checks
let oks = 0, fails = 0;
const rep = (name, cond, detail = "") => { if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${String(detail).slice(0, 400)}]`); } };
const bad = {};
bad.i1 = Number(await one(`select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id
  and a.status in ('confirmed','pending') and b.status in ('confirmed','pending') and a.period && b.period`));
bad.i2 = Number(await one(`select count(*) from bookings k join blocks x on x.court_id = k.court_id and x.period && k.period where k.status in ('confirmed','pending')`));
bad.i3 = Number(await one(`select count(*) from payments p join bookings b on b.id = p.booking_id where
    (p.status = 'pending' and b.status <> 'pending') or (p.status = 'paid' and b.status not in ('confirmed','no_show','cancelled')) or (b.status = 'expired' and p.status = 'paid')`));
bad.i6 = Number(await one(`select count(*) from payment_attempts a where (a.status = 'succeeded') <> ((select count(*) from fee_charges c where c.attempt_id = a.id and c.reason is distinct from 'extra_charge') = 1)`))
  + Number(await one(`select count(*) from (select payment_id from payment_attempts where provider_final_at is null group by 1 having count(*) > 1) d`));
bad.i7 = Number(await one(`select count(*) from payments p where p.kind = 'fee_only' and (p.status = 'paid') <> ((select count(*) from fee_charges c where c.payment_id = p.id and c.disposition = 'kept') = 1)`));
bad.i8 = Number(await one(`select count(*) from bookings b join payments p on p.booking_id = b.id where p.kind = 'fee_only' and b.status = 'confirmed' and not exists (select 1 from fee_charges c where c.payment_id = p.id and c.disposition = 'kept')`));
bad.i9 = Number(await one(`select count(*) from (select provider, refund_reference from fee_charges where refund_reference is not null group by 1, 2 having count(*) > 1) d`));
bad.ruleP = Number(await one(`select count(*) from payment_attempts a join payments p on p.id = a.payment_id
    join payment_attempts o on o.id <> a.id join payments op on op.id = o.payment_id and op.profile_id = p.profile_id and op.id <> p.id
   where o.created_at < a.created_at and (o.provider_final_at is null or o.provider_final_at > a.created_at) and a.created_at - o.created_at < interval '24 hours'`));
bad.oneTokenOneBooking = Number(await one(`select count(*) from (select coalesce(player_id, created_by), client_token from bookings where client_token is not null group by 1, 2 having count(*) > 1) d`));
bad.inactiveCourtLive = Number(await one(`select count(*) from bookings b join courts c on c.id = b.court_id where not c.active and b.status in ('confirmed','pending') and b.start_at > now()`));
bad.interruptedLeftSomething = Number(await one(`select count(*) from bookings where client_token = any($1::uuid[])`, [tokens.interrupted]));
rep(`seed ${SEED}: invariants (overlap, blocks, money/booking, attempts, charges, rule P, tokens, inactive courts, interrupted requests)`, Object.values(bad).every((v) => v === 0), JSON.stringify(bad));
const out = execFileSync("psql", ["-X", "-q", "-At", "-F|", "-d", DB, "-v", "stale_refund_days=7", "-v", "stale_attempt_hours=48", "-f", "supabase/tools/finance_check.sql"], { encoding: "utf8" });
const errs = out.split("\n").filter((l) => l.split("|")[1] === "error");
rep(`seed ${SEED}: finance check finds no contradiction`, errs.length === 0, errs.slice(0, 3).join(" ; "));
// a retried request with the same token: the same booking, or the same refusal
// (a first answer that reserved nothing — a refusal, or price_changed — leaves the retry free to reserve)
const replayBad = tokens.replays.filter((t) => t.a?.booking_id && t.a.booking_id !== t.b?.booking_id);
rep(`seed ${SEED}: ${tokens.replays.length} lost-response retries: whenever the first made a booking, the retry got that same booking`, replayBad.length === 0, JSON.stringify(replayBad.slice(0, 2)));
// a token sent again with another slot: never a different booking
const dupBad = tokens.dupes.filter((t) => t.answer?.booking_id && t.answer.booking_id !== t.first);
rep(`seed ${SEED}: ${tokens.dupes.length} reused tokens with another slot never made a second booking`, dupBad.length === 0, JSON.stringify(dupBad.slice(0, 2)));
const unexpected = results.filter((r) => r.outcome === "UNEXPECTED");
rep(`seed ${SEED}: no unexpected database error (deadlock, internal, constraint)`, unexpected.length === 0,
  unexpected.slice(0, 5).map((u) => `op ${u.i} ${u.kind} ${u.code} ${u.msg}`).join(" | "));

// ------------------------------------------------------------------ report
const by = {}; for (const r of results) { const k = `${r.kind}:${r.outcome}`; by[k] = (by[k] ?? 0) + 1; }
const refusals = {}; for (const r of results.filter((x) => x.outcome === "refused")) { const m = (r.msg ?? "").replace(/^.*?ERROR:\s*/, "").split(/[\s:]/)[0]; refusals[m] = (refusals[m] ?? 0) + 1; }
const summary = { seed: SEED, ops: OPS, workers: WORKERS, calls: results.length, elapsed_ms: elapsed,
  done: results.filter((r) => r.outcome === "done").length, refused: results.filter((r) => r.outcome === "refused").length,
  skipped: results.filter((r) => r.outcome === "skipped").length, unexpected: unexpected.length,
  retries: tokens.replays.length, interrupted: tokens.interrupted.length, reused_tokens: tokens.dupes.length,
  bookings: Number(await one("select count(*) from bookings where court_id = any($1)", [[...COURTS[FEE], ...COURTS[DESK]]])),
  pg: await one("select version()"), node: process.version };
console.log(`\nsummary ${JSON.stringify(summary)}`);
console.log(`by operation: ${JSON.stringify(by)}`);
console.log(`refusals by name: ${JSON.stringify(refusals)}`);
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ summary, by, refusals, unexpected: unexpected.slice(0, 50) }, null, 1));
console.log(`\nresult: ${oks} ok, ${fails} FAIL`);
console.log(fails ? "RESULT: FAIL" : "RESULT: PASS");
await admin.end();
process.exit(fails ? 1 : 0);
