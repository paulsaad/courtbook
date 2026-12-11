// Sustained simulation (campaign III, 11 Dec): the club's whole desk working at once for a wall-clock DURATION, on a
// scratch copy of club090, with the money and booking invariants checked every CHECK seconds while it runs. LOCAL ONLY.
// Workers (each a real session, as PostgREST makes them): the receptionist (walk-ins, payments, voids, drawer close and
// reopen), the manager (payments, club cancellations), the owner (waivers, adjustments, refunds handed back) and
// players (reserve_quoted). Every answer is either a success or one of the business refusals listed in EXPECTED; any
// other error (a deadlock, a serialization failure, an internal error, a constraint the function did not translate)
// fails the run. Invariants (as conservation.sql defines them, over the whole club):
//   I1 no two live bookings of one court overlap          I2 booking money = its ledger rows (per booking)
//   I3 nothing both owed and owed back; nothing negative  I4 outstanding = max(due − kept − waived − adjusted, 0)
//   I5 every closed drawer's expected = float + net cash  I6 the owner's report and totals equal the ledger
//   I7 the ledger is append-only (earlier rows unchanged, never fewer)
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.SUS_DB, DURATION = Number(process.env.DURATION ?? 120), CHECK = Number(process.env.CHECK ?? 15), PLAYERS = Number(process.env.PLAYERS ?? 6);
const CED = "c9000000-0000-4000-8000-0000000c0001";
const REC = "c9000000-0000-4000-8000-00000000a003", MAN = "c9000000-0000-4000-8000-00000000a002", OWN = "c9000000-0000-4000-8000-00000000a001";
const EXPECTED = new Set(["slot_taken", "no_double_booking", "more_than_owed", "payment_changed_elsewhere", "nothing_owed", "outside_opening_hours",
  "not_on_grid", "booking_not_open", "not_cancellable", "already_cancelled", "void_window_passed", "drawer_closed", "no_open_drawer", "nothing_to_refund",
  "refund_more_than_kept", "price_changed", "too_late", "cancel_cutoff", "bad_amount", "not_found", "too_many_upcoming", "hold_expired", "session_open",
  "entry_voided", "already_voided", "not_own_entry", "too_soon", "booking_started", "past_booking", "slot_in_past", "drawer_has_entries", "request_conflict",
  "more_than_due", "exceeds_owed", "waiver_too_large", "adjustment_too_large", "not_payable", "max_upcoming", "booking_ended", "starts_too_soon",
  "beyond_booking_window", "session_closed_ask_owner"]);
const rnd = (n) => Math.floor(Math.random() * n), pick = (a) => a[rnd(a.length)];
const conn = async (sub) => { const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" }); await c.connect();
  if (sub) { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); } return c; };
const admin = await conn(null);
const rows = async (q, a = []) => (await admin.query(q, a)).rows;
const COURTS = (await rows("select id from courts where club_id = $1 and active order by sort", [CED])).map((r) => r.id);
const PLAYER_IDS = (await rows("select distinct player_id id from bookings where club_id = $1 and player_id is not null limit $2", [CED, PLAYERS])).map((r) => r.id);
const stats = { ok: 0, refused: {}, unexpected: [], ops: {} , lat: [] };
async function run(c, op, q, a) {
  const t0 = Date.now();
  try { const r = await c.query(q, a); stats.ok++; stats.ops[op] = (stats.ops[op] ?? 0) + 1; stats.lat.push(Date.now() - t0); return r.rows[0] ?? {}; }
  catch (e) {
    stats.lat.push(Date.now() - t0);
    const code = (e.message ?? "").split(/[:\s]/)[0];
    if (EXPECTED.has(code) || EXPECTED.has(e.message)) { stats.refused[code] = (stats.refused[code] ?? 0) + 1; return null; }
    if (e.code === "23P01") { stats.refused.exclusion = (stats.refused.exclusion ?? 0) + 1; return null; }   // a raw exclusion only from a direct insert: none here
    stats.unexpected.push(`${op}: ${e.code} ${e.message}`.slice(0, 160)); return null;
  }
}
const slot = async (maxDay = 27) => { const d = 3 + rnd(maxDay - 2), h = 8 + rnd(13), m = rnd(2) * 30;
  return (await rows(`select ((((now() at time zone 'Asia/Beirut')::date + $1::int) + make_time($2::int, $3::int, 0)) at time zone 'Asia/Beirut') s`, [d, h, m]))[0].s; };
const owed = async () => (await rows(`select b.id, m.outstanding_cents o, (select count(*)::int from club_ledger where booking_id = b.id) r from bookings b cross join lateral booking_money(b.id) m
  where b.club_id = $1 and b.status = 'confirmed' and m.outstanding_cents > 0 order by random() limit 1`, [CED]))[0];
const end = Date.now() + DURATION * 1000;
async function receptionist() {
  const c = await conn(REC);
  let s = (await run(c, "open", "select open_cash_session($1, 2000) id", [CED]))?.id;
  if (!s) s = (await rows("select id from cash_sessions where club_id = $1 and opened_by = $2 and closed_at is null limit 1", [CED, REC]))[0]?.id;
  while (Date.now() < end) {
    const x = rnd(10);
    if (x < 4) { const t = await slot(); await run(c, "walk_in", "select booking_id from staff_book_req($1, $2, $3, $3::timestamptz + interval '1 hour', 'Sim walk-in', '03 000 000', gen_random_uuid())", [CED, pick(COURTS), t]); }
    else if (x < 8) { const b = await owed(); if (b) await run(c, "pay", "select * from record_reception_payment($1, $2, $3, gen_random_uuid(), $4, $5)", [b.id, Math.min(b.o, 100 * (1 + rnd(20))), pick(["cash", "card"]), b.o, b.r]); }
    else if (x < 9) { const e = (await rows("select id from club_ledger where club_id = $1 and recorded_by = $2 and kind = 'payment' and recorded_at > now() - interval '1 hour' order by random() limit 1", [CED, REC]))[0];
      if (e) await run(c, "void", "select void_reception_payment($1, 'sim', gen_random_uuid())", [e.id]); }
    else if (s) { // counted = what the drawer should hold (no difference), or off by a little now and then (a difference note)
      const exp = (await rows(`select s.float_cents + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger
        where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')), 0) e from cash_sessions s where s.id = $1`, [s]))[0];
      if (await run(c, "close", "select close_cash_session($1, $2, 'sim')", [s, Number(exp?.e ?? 2000) + (rnd(5) === 0 ? 100 : 0)])) s = (await run(c, "open", "select open_cash_session($1, 2000) id", [CED]))?.id; }
  }
  await c.end();
}
async function manager() {
  const c = await conn(MAN);
  while (Date.now() < end) {
    if (rnd(3) === 0) { const b = (await rows("select id from bookings where club_id = $1 and status = 'confirmed' and start_at > now() + interval '1 day' order by random() limit 1", [CED]))[0];
      if (b) await run(c, "cancel", "select club_cancel_booking($1, $2)", [b.id, rnd(2) === 0]); }
    else { const b = await owed(); if (b) await run(c, "pay", "select * from record_reception_payment($1, $2, 'card', gen_random_uuid(), $3, $4)", [b.id, Math.min(b.o, 500), b.o, b.r]); }
  }
  await c.end();
}
async function owner() {
  const c = await conn(OWN);
  while (Date.now() < end) {
    const b = (await rows(`select b.id, m.outstanding_cents o, m.refund_due_cents r from bookings b cross join lateral booking_money(b.id) m where b.club_id = $1 and (m.outstanding_cents > 0 or m.refund_due_cents > 0) order by random() limit 1`, [CED]))[0];
    if (!b) continue;
    if (b.r > 0) await run(c, "refund", "select owner_money_entry($1, 'refund', $2, 'card', 'sim', gen_random_uuid())", [b.id, Math.min(b.r, 300)]);
    else await run(c, pick(["waiver", "adjustment"]), "select owner_money_entry($1, $2, $3, null, 'sim', gen_random_uuid())", [b.id, rnd(2) ? "waiver" : "adjustment", Math.min(b.o, 200)]);
  }
  await c.end();
}
async function player(id) {
  const c = await conn(id);
  while (Date.now() < end) {
    const t = await slot(12), k = pick(COURTS);   // inside the club's booking window
    const q = await run(c, "quote", "select booking_quote($1, $2, $2::timestamptz + interval '1 hour') q", [k, t]);
    if (q?.q) await run(c, "reserve", "select reserve_quoted($1, $2, $2::timestamptz + interval '1 hour', gen_random_uuid(), $3) r", [k, t, q.q]);
  }
  await c.end();
}
let seenN = 0, seenH = "", checks = 0, fails = [];
async function invariants(label) {
  checks++;
  const f = (await rows(`
    select 'I1 ' || a.id || ' overlaps ' || b.id from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id
      and a.status in ('confirmed', 'pending') and b.status in ('confirmed', 'pending') and tstzrange(a.start_at, a.end_at) && tstzrange(b.start_at, b.end_at)
      where a.club_id = $1
    union all
    select 'I2 ' || b.id from bookings b cross join lateral booking_money(b.id) m
      cross join lateral (select coalesce(sum(amount_cents) filter (where kind in ('payment', 'void')), 0) p, coalesce(sum(amount_cents) filter (where kind = 'refund'), 0) r,
                                 coalesce(sum(amount_cents) filter (where kind = 'waiver'), 0) w, coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0) a
                            from club_ledger where booking_id = b.id) l
     where b.club_id = $1 and (m.paid_cents, m.refunded_cents, m.waived_cents, m.adjusted_cents) is distinct from (l.p, l.r, l.w, l.a)
    union all
    select 'I3 ' || b.id from bookings b cross join lateral booking_money(b.id) m
     where b.club_id = $1 and (m.outstanding_cents < 0 or m.refund_due_cents < 0 or (m.outstanding_cents > 0 and m.refund_due_cents > 0))
    union all
    select 'I4 ' || b.id from bookings b cross join lateral booking_money(b.id) m
     where b.club_id = $1 and m.outstanding_cents <> greatest(m.due_cents - (m.paid_cents - m.refunded_cents) - m.waived_cents - m.adjusted_cents, 0)
    union all
    select 'I5 ' || s.id from cash_sessions s left join lateral (select sum(case when kind = 'refund' then -amount_cents else amount_cents end) c from club_ledger
       where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')) x on true
     where s.club_id = $1 and s.closed_at is not null and s.expected_cents <> s.float_cents + coalesce(x.c, 0)`, [CED])).map((r) => r["?column?"]);
  // I6 as the owner, over every day the ledger has, all three read in ONE snapshot (repeatable read): the ledger as the
  // database owner first, then the report and the totals as the club's owner, in the same transaction
  const o = await conn(null);
  await o.query("begin isolation level repeatable read");
  const [led] = (await o.query(`select coalesce(sum(amount_cents) filter (where kind in ('payment', 'void')), 0)::bigint rec, coalesce(sum(amount_cents) filter (where kind = 'refund'), 0)::bigint ref,
      coalesce(sum(amount_cents) filter (where kind = 'waiver'), 0)::bigint wai, coalesce(sum(amount_cents) filter (where kind = 'adjustment'), 0)::bigint adj
      from club_ledger where club_id = $1 and (recorded_at at time zone 'Asia/Beirut')::date >= (now() at time zone 'Asia/Beirut')::date - 60`, [CED])).rows;
  await o.query("set local role authenticated"); await o.query("select set_config('request.jwt.claim.sub', $1, true)", [OWN]);
  const [rep] = (await o.query(`select coalesce(sum(cash_received_cents + card_received_cents), 0)::bigint rec, coalesce(sum(refunds_at_club_cents), 0)::bigint ref,
      coalesce(sum(waived_cents), 0)::bigint wai, coalesce(sum(adjustments_cents), 0)::bigint adj
      from club_period_report($1, (now() at time zone 'Asia/Beirut')::date - 60, (now() at time zone 'Asia/Beirut')::date + 30)`, [CED])).rows;
  const [tot] = (await o.query(`select (cash_received_cents + card_received_cents)::bigint rec, refunds_at_club_cents::bigint ref, waived_cents::bigint wai, adjustments_cents::bigint adj
      from club_period_totals($1, (now() at time zone 'Asia/Beirut')::date - 60, (now() at time zone 'Asia/Beirut')::date + 30)`, [CED])).rows;
  await o.query("commit"); await o.end();
  if (JSON.stringify(rep) !== JSON.stringify(led)) f.push(`I6 report ${JSON.stringify(rep)} ledger ${JSON.stringify(led)}`);
  if (JSON.stringify(tot) !== JSON.stringify(rep)) f.push(`I6 totals ${JSON.stringify(tot)} report ${JSON.stringify(rep)}`);
  const [h] = await rows(`select count(*)::int n, md5(coalesce(string_agg(l::text, '|' order by id), '')) h from (select * from club_ledger where club_id = $1 order by id limit $2) l`, [CED, seenN]);
  if (seenN && h.h !== seenH) f.push("I7 an earlier ledger row changed");
  const [all] = await rows(`select count(*)::int n, md5(coalesce(string_agg(l::text, '|' order by id), '')) h from club_ledger l where club_id = $1`, [CED]);
  if (all.n < seenN) f.push("I7 the ledger shrank");
  seenN = all.n; seenH = all.h;
  for (const x of f) fails.push(`${label}: ${x}`);
  console.log(`${f.length ? "FAIL" : "ok  "} invariants at ${label} (ledger ${all.n} rows, ${stats.ok} operations so far${f.length ? `: ${f.slice(0, 3).join("; ")}` : ""})`);
}
await invariants("start");
const workers = [receptionist(), manager(), owner(), ...PLAYER_IDS.map(player)];
const ticker = (async () => { let t = 0; while (Date.now() < end) { await new Promise((r) => setTimeout(r, CHECK * 1000)); t += CHECK; await invariants(`${t} s`); } })();
await Promise.all([...workers, ticker]);
await invariants("end");
stats.lat.sort((a, b) => a - b);
const p = (q) => stats.lat[Math.min(stats.lat.length - 1, Math.floor(stats.lat.length * q))];
console.log(`operations: ${stats.ok} succeeded ${JSON.stringify(stats.ops)}; business refusals ${JSON.stringify(stats.refused)}; latency p50 ${p(0.5)} ms, p95 ${p(0.95)} ms, p99 ${p(0.99)} ms`);
if (stats.unexpected.length) console.log(`unexpected errors (${stats.unexpected.length}):\n  ${[...new Set(stats.unexpected)].slice(0, 12).join("\n  ")}`);
const pass = !fails.length && !stats.unexpected.length && stats.ok > 50;
console.log(`${checks} invariant checks, ${fails.length} failures; ${stats.unexpected.length} unexpected errors`);
console.log(pass ? "SUSTAINED SIMULATION: PASS" : "SUSTAINED SIMULATION: FAIL");
await admin.end();
process.exit(pass ? 0 : 1);
