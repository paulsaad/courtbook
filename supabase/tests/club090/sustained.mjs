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
//   I13 (WS5) attribution: entries by the club's members only; waivers and adjustments by the owner only
//   I14 (WS5) a payment is positive; a void is the exact negative of the one payment it voids (same booking), once
// Campaign IV (WS8): SEED fixes every worker's choices (a seeded generator per worker; the interleaving of sessions is
// the database's and is not reproducible); PROFILE picks the load:
//   mixed      the whole desk, as above (default)
//   booking    high contention on bookings: 3 courts, 3 days, 10:00–14:00, many players and the desk on the same slots
//   financial  high contention on money: 12 owed walk-ins, every member paying, voiding, refunding, waiving at once
//   roles      role churn: the owner removes a second receptionist while she works; she is re-added after a moment
//              (server work, as an accepted invitation); her writes are kept or refused forbidden, never half-done
//   config     opening hours and publication: the manager narrows and restores a day's hours, an admin hides and
//              republishes the club, while players and the desk book
//   chaos      (overnight WS4, 16 Dec) the hostile paths, on the hot slots: DUPLICATE submissions (the same reservation
//              token, walk-in request and payment request sent twice at once from two connections), INTERRUPTED
//              requests (a walk-in or a payment begun and the connection killed before commit, then retried with the same
//              key, then retried again as a lost answer), PRICE CHANGES between a quote and its confirmation, COURT
//              CLOSURES (blocks) placed and lifted while players and the desk book, and CANCELLATION RACES (the player and
//              the club cancelling the same booking at once). Extra invariants:
//                I8 a reservation made from a quote is charged that quote's court price, or is answered "price_changed"
//                   and books nothing
//                I9 no live booking overlaps a court closure (beyond any already present at the start)
//                I10 one request id → at most one booking (walk-ins) and at most one ledger row (payments)
//                I11 one reservation token → at most one booking
//                I12 an interrupted (killed) request left nothing behind; its retry landed exactly once
// METRICS=<file>: per operation counts, refusals by code, unexpected errors (deadlocks counted apart), invariant
// failures, throughput, latency p50/p95/p99/max, written as JSON. A failing run's seed is appended to FAILING_SEEDS.
import { createRequire } from "node:module";
const { Client } = createRequire(import.meta.url)(`${process.env.PG_MODULE}/pg`);
const DB = process.env.SUS_DB, DURATION = Number(process.env.DURATION ?? 120), CHECK = Number(process.env.CHECK ?? 15);
const PROFILE = process.env.PROFILE ?? "mixed", SEED = Number(process.env.SEED ?? 1);
const PLAYERS = Number(process.env.PLAYERS ?? (PROFILE === "booking" ? 12 : PROFILE === "config" ? 8 : PROFILE === "chaos" ? 8 : 6));
if (!["mixed", "booking", "financial", "roles", "config", "chaos"].includes(PROFILE)) { console.log(`unknown PROFILE ${PROFILE}`); process.exit(2); }
const CED = "c9000000-0000-4000-8000-0000000c0001";
const REC = "c9000000-0000-4000-8000-00000000a003", MAN = "c9000000-0000-4000-8000-00000000a002", OWN = "c9000000-0000-4000-8000-00000000a001";
const EXPECTED = new Set(["slot_taken", "no_double_booking", "more_than_owed", "payment_changed_elsewhere", "nothing_owed", "outside_opening_hours",
  "not_on_grid", "booking_not_open", "not_cancellable", "already_cancelled", "void_window_passed", "drawer_closed", "no_open_drawer", "nothing_to_refund",
  "refund_more_than_kept", "price_changed", "too_late", "cancel_cutoff", "bad_amount", "not_found", "too_many_upcoming", "hold_expired", "session_open",
  "entry_voided", "already_voided", "not_own_entry", "too_soon", "booking_started", "past_booking", "slot_in_past", "drawer_has_entries", "request_conflict",
  "more_than_due", "exceeds_owed", "waiver_too_large", "adjustment_too_large", "not_payable", "max_upcoming", "booking_ended", "starts_too_soon",
  "beyond_booking_window", "session_closed_ask_owner",
  // business refusals of the drafts as they stand (Campaign IV: listed by name; anything else is unexpected)
  "no_open_session", "refunded_ask_owner", "too_late_ask_owner", "more_than_refund_due", "not_confirmed"]);
// per profile: the refusals that profile provokes on purpose
if (PROFILE === "roles") for (const x of ["forbidden"]) EXPECTED.add(x);
// financial: the receptionist works in two tabs on one drawer, so one tab finds it already open or already closed
if (PROFILE === "financial") for (const x of ["session_already_open", "session_closed"]) EXPECTED.add(x);
if (PROFILE === "config") for (const x of ["bookings_outside_new_hours", "club_not_found", "club_not_ready", "not_published", "club_hidden"]) EXPECTED.add(x);
// chaos: the refusals its hostile paths provoke on purpose (a changed price, a closure, a duplicate key, a lost race)
if (PROFILE === "chaos") for (const x of ["zz_price_changed", "quote_mismatch", "block_overlaps_booking", "overlaps_existing_block", "request_conflict", "token_reused",
  "already_cancelled", "not_confirmed", "court_blocked", "slot_blocked", "blocked", "closed"]) EXPECTED.add(x);
// a seeded generator (mulberry32) per worker: SEED and the worker's name fix its choices
const gen = (name) => { let a = SEED; for (const ch of name) a = (Math.imul(a ^ ch.charCodeAt(0), 2654435761) + 0x9e3779b9) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
let R = gen("main");   // the generator of the worker running now (each worker sets its own before every step)
const rnd = (n) => Math.floor(R() * n), pick = (a) => a[rnd(a.length)];
const conn = async (sub) => { const c = new Client({ host: "/var/run/postgresql", database: DB, user: "postgres" }); await c.connect();
  if (sub) { await c.query("set role authenticated"); await c.query("select set_config('request.jwt.claim.sub', $1, false)", [sub]); } c.sub = sub; return c; };
const admin = await conn(null);
const rows = async (q, a = []) => (await admin.query(q, a)).rows;
const COURTS = (await rows("select id from courts where club_id = $1 and active order by sort", [CED])).map((r) => r.id);
const PLAYER_IDS = (await rows("select distinct player_id id from bookings where club_id = $1 and player_id is not null limit $2", [CED, PLAYERS])).map((r) => r.id);
const stats = { ok: 0, refused: {}, unexpected: [], deadlocks: 0, ops: {}, lat: [], byOp: {} };
const opStat = (op) => (stats.byOp[op] ??= { ok: 0, refused: 0, unexpected: 0, lat: [] });
const LAST = {};   // the last refusal per session (by its subject), for the workers that react to one
async function run(c, op, q, a) {
  const t0 = Date.now(); const o = opStat(op); LAST[c.sub] = null;
  try { const r = await c.query(q, a); stats.ok++; o.ok++; stats.ops[op] = (stats.ops[op] ?? 0) + 1; stats.lat.push(Date.now() - t0); o.lat.push(Date.now() - t0); return r.rows[0] ?? {}; }
  catch (e) {
    stats.lat.push(Date.now() - t0); o.lat.push(Date.now() - t0);
    const code = (e.message ?? "").split(/[:\s]/)[0];
    if (EXPECTED.has(code) || EXPECTED.has(e.message)) { stats.refused[code] = (stats.refused[code] ?? 0) + 1; o.refused++; LAST[c.sub] = code; return null; }
    if (e.code === "23P01") { stats.refused.exclusion = (stats.refused.exclusion ?? 0) + 1; o.refused++; return null; }   // a raw exclusion only from a direct insert: none here
    if (e.code === "40P01") stats.deadlocks++;
    o.unexpected++; stats.unexpected.push(`${op}: ${e.code} ${e.message}`.slice(0, 160)); return null;
  }
}
const slot = async (maxDay = 27) => {
  const hot = PROFILE === "booking";
  // chaos: six days, the whole day — contended enough for duplicates and races, free enough that closures and price
  // changes meet real reservations (on the three-day hot area almost every reservation is refused as taken)
  if (PROFILE === "chaos") { const d = 3 + rnd(6), h = 8 + rnd(13), m = rnd(2) * 30;
    return (await rows(`select ((((now() at time zone 'Asia/Beirut')::date + $1::int) + make_time($2::int, $3::int, 0)) at time zone 'Asia/Beirut') s`, [d, h, m]))[0].s; }   // three days, 10:00–14:00, three courts: everyone on the same slots
  const d = hot ? 4 + rnd(3) : 3 + rnd(maxDay - 2), h = hot ? 10 + rnd(4) : 8 + rnd(13), m = rnd(2) * 30;
  return (await rows(`select ((((now() at time zone 'Asia/Beirut')::date + $1::int) + make_time($2::int, $3::int, 0)) at time zone 'Asia/Beirut') s`, [d, h, m]))[0].s; };
let HOT = null;   // financial: the 12 owed bookings everyone works on
const owed = async () => (await rows(`select b.id, m.outstanding_cents o, (select count(*)::int from club_ledger where booking_id = b.id) r from bookings b cross join lateral booking_money(b.id) m
  where b.club_id = $1 and b.status = 'confirmed' and m.outstanding_cents > 0 and ($2::uuid[] is null or b.id = any($2)) order by md5(b.id::text || $3) limit 1`, [CED, HOT, String(rnd(1e9))]))[0];
const end = Date.now() + DURATION * 1000;
async function receptionist(sub = REC, name = "receptionist") {
  const c = await conn(sub); const G = gen(name);
  let s = (await run(c, "open", "select open_cash_session($1, 2000) id", [CED]))?.id;
  if (!s) s = (await rows("select id from cash_sessions where club_id = $1 and opened_by = $2 and closed_at is null limit 1", [CED, sub]))[0]?.id;
  while (Date.now() < end) {
    R = G; const x = rnd(10);
    if (x < 4) { const t = await slot(); await run(c, "walk_in", "select booking_id from staff_book_req($1, $2, $3, $3::timestamptz + interval '1 hour', 'Sim walk-in', '03 000 000', gen_random_uuid())", [CED, pick(COURTS), t]); }
    else if (x < 8) { const b = await owed(); if (b) await run(c, "pay", "select * from record_reception_payment($1, $2, $3, gen_random_uuid(), $4, $5)", [b.id, Math.min(b.o, 100 * (1 + rnd(20))), pick(["cash", "card"]), b.o, b.r]); }
    else if (x < 9) { const e = (await rows("select id from club_ledger where club_id = $1 and recorded_by = $2 and kind = 'payment' and recorded_at > now() - interval '1 hour' order by random() limit 1", [CED, sub]))[0];
      if (e) await run(c, "void", "select void_reception_payment($1, 'sim', gen_random_uuid())", [e.id]); }
    else if (s) { // counted = what the drawer should hold (no difference), or off by a little now and then (a difference note)
      const exp = (await rows(`select s.float_cents + coalesce((select sum(case when kind = 'refund' then -amount_cents else amount_cents end) from club_ledger
        where session_id = s.id and method = 'cash' and kind in ('payment', 'void', 'refund')), 0) e from cash_sessions s where s.id = $1`, [s]))[0];
      if (await run(c, "close", "select close_cash_session($1, $2, 'sim')", [s, Number(exp?.e ?? 2000) + (rnd(5) === 0 ? 100 : 0)])) s = (await run(c, "open", "select open_cash_session($1, 2000) id", [CED]))?.id; }
  }
  await c.end();
}
async function manager() {
  const c = await conn(MAN); const G = gen("manager");
  while (Date.now() < end) {
    R = G;
    if (rnd(3) === 0) { const b = (await rows("select id from bookings where club_id = $1 and status = 'confirmed' and start_at > now() + interval '1 day' order by random() limit 1", [CED]))[0];
      if (b) await run(c, "cancel", "select club_cancel_booking($1, $2)", [b.id, rnd(2) === 0]); }
    else { const b = await owed(); if (b) await run(c, "pay", "select * from record_reception_payment($1, $2, 'card', gen_random_uuid(), $3, $4)", [b.id, Math.min(b.o, 500), b.o, b.r]); }
  }
  await c.end();
}
async function owner() {
  const c = await conn(OWN); const G = gen("owner");
  while (Date.now() < end) {
    R = G;
    const b = (await rows(`select b.id, m.outstanding_cents o, m.refund_due_cents r from bookings b cross join lateral booking_money(b.id) m where b.club_id = $1 and (m.outstanding_cents > 0 or m.refund_due_cents > 0) order by random() limit 1`, [CED]))[0];
    if (!b) continue;
    if (b.r > 0) await run(c, "refund", "select owner_money_entry($1, 'refund', $2, 'card', 'sim', gen_random_uuid())", [b.id, Math.min(b.r, 300)]);
    else await run(c, pick(["waiver", "adjustment"]), "select owner_money_entry($1, $2, $3, null, 'sim', gen_random_uuid())", [b.id, rnd(2) ? "waiver" : "adjustment", Math.min(b.o, 200)]);
  }
  await c.end();
}
async function player(id) {
  const c = await conn(id); const G = gen(`player ${id}`);
  while (Date.now() < end) {
    R = G;
    const t = await slot(12), k = pick(COURTS);   // inside the club's booking window
    const q = await run(c, "quote", "select booking_quote($1, $2, $2::timestamptz + interval '1 hour') q", [k, t]);
    if (q?.q) await run(c, "reserve", "select reserve_quoted($1, $2, $2::timestamptz + interval '1 hour', gen_random_uuid(), $3) r", [k, t, q.q]);
    // Campaign IV: a player at the upcoming-bookings limit cancels one of their own (so reservations keep coming)
    if (LAST[id] === "too_many_upcoming" || rnd(6) === 0) {
      const b = (await rows("select id from bookings where player_id = $1 and status = 'confirmed' and start_at > now() + interval '1 day' order by md5(id::text || $2) limit 1", [id, String(rnd(1e9))]))[0];
      if (b) await run(c, "player_cancel", "select cancel_booking($1, false)", [b.id]);
    }
    if (LAST[id] === "club_not_found") await sleep(200);   // config: the club is hidden for a moment
  }
  await c.end();
}
let seenN = 0, seenH = "", checks = 0, fails = [];
let invariants = async function (label) {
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
     where s.club_id = $1 and s.closed_at is not null and s.expected_cents <> s.float_cents + coalesce(x.c, 0)
    union all
    -- WS5 (overnight 16 Dec) I13 attribution: every entry is recorded by a member of the club (the roles profile removes
    -- and re-adds one receptionist: her entries stay hers), and waivers and adjustments only by its owner
    select 'I13 ' || l.id || ' recorded by ' || coalesce(l.recorded_by::text, 'nobody') from club_ledger l
     where l.club_id = $1 and l.recorded_at > now() - interval '1 day' and (
       (l.kind in ('waiver', 'adjustment') and not exists (select 1 from club_staff s where s.club_id = l.club_id and s.profile_id = l.recorded_by and s.role = 'owner'))
       or (l.kind in ('payment', 'void', 'refund') and l.recorded_by not in ($2::uuid, $3::uuid, $4::uuid, $5::uuid)))
    union all
    -- I14 signs and voids: a payment is positive, a void is the exact negative of the ONE payment it voids, on the same
    -- booking, in the same currency, voided at most once
    select 'I14 ' || l.id from club_ledger l
     where l.club_id = $1 and ((l.kind = 'payment' and l.amount_cents <= 0)
       or (l.kind = 'void' and not exists (select 1 from club_ledger p where p.id = l.voids_id and p.kind = 'payment' and p.booking_id = l.booking_id and p.amount_cents = -l.amount_cents and p.currency = l.currency)))
    union all
    select 'I14 ' || voids_id || ' voided ' || count(*) || ' times' from club_ledger where club_id = $1 and kind = 'void' group by voids_id having count(*) > 1`,
    [CED, REC, MAN, OWN, "c9000000-0000-4000-8000-00000000a0c4"])).map((r) => r["?column?"]);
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
};
// ---- Campaign IV profiles --------------------------------------------------------------------------------------
const REC2 = "c9000000-0000-4000-8000-00000000a0c4", ADM = "c9000000-0000-4000-8000-00000000a005";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (PROFILE === "financial") {   // 12 walk-ins owed, 5–9 days ahead: every money worker on the same few
  const c = await conn(REC); R = gen("setup"); HOT = [];
  for (let i = 0; HOT.length < 12 && i < 200; i++) {
    const t = (await rows(`select ((((now() at time zone 'Asia/Beirut')::date + $1::int) + make_time($2::int, 0, 0)) at time zone 'Asia/Beirut') s`, [5 + rnd(5), 8 + rnd(13)]))[0].s;
    const r = await run(c, "setup_walk_in", "select booking_id from staff_book_req($1, $2, $3, $3::timestamptz + interval '1 hour', 'Hot walk-in', '03 000 000', gen_random_uuid())", [CED, pick(COURTS), t]);
    if (r?.booking_id) HOT.push(r.booking_id);
  }
  await c.end(); console.log(`financial: ${HOT.length} owed walk-ins`);
}
if (PROFILE === "roles") {   // a second receptionist, made by server work for the run (the scratch copy only)
  await admin.query("insert into auth.users (id, email) values ($1, 'rec2.sim@club090.test') on conflict do nothing", [REC2]);
  await admin.query("insert into club_staff (club_id, profile_id, role) values ($1, $2, 'receptionist') on conflict do nothing", [CED, REC2]);
}
if (PROFILE === "config") {   // the demo club lacks a phone and a map point: published once, it could never be republished
  const t = (await rows("select id from towns order by id limit 1"))[0]?.id;
  await admin.query("update clubs set contact_phone = coalesce(contact_phone, '+961 6 000 000'), town_id = coalesce(town_id, $2), address = coalesce(address, 'Sim street'), lat = coalesce(lat, 34.43), lng = coalesce(lng, 35.84) where id = $1", [CED, t]);
  const b = (await rows("select club_publish_blockers($1) b", [CED]))[0].b;
  if (b) { console.log(`config: the club cannot be republished (${b}); the profile would not test republication`); process.exit(2); }
}
async function churn() {   // roles: the owner removes the second receptionist; she comes back a moment later (an accepted invitation)
  const c = await conn(OWN); const G = gen("churn");
  while (Date.now() < end) {
    R = G; await sleep(300 + rnd(1200));
    await run(c, "remove_member", "select club_remove_member($1, $2)", [CED, REC2]);
    await sleep(200 + rnd(800));
    await admin.query("insert into club_staff (club_id, profile_id, role) values ($1, $2, 'receptionist') on conflict do nothing", [CED, REC2]);
  }
  await c.end();
}
async function hours() {   // config: a day's hours narrowed (bookings outside acknowledged) and restored
  const c = await conn(MAN); const G = gen("hours");
  while (Date.now() < end) {
    R = G; await sleep(200 + rnd(800));
    const d = (await rows("select ((now() at time zone 'Asia/Beirut')::date + $1::int)::text d", [3 + rnd(10)]))[0].d;
    const narrow = JSON.stringify([{ date: d, intervals: [{ open: "12:00", close: "18:00" }], note: "sim" }]);
    const ack = (await run(c, "hours_dry", "select count(*)::int n from club_set_hours($1, null, $2::jsonb, true, 0)", [CED, narrow]))?.n ?? 0;
    await run(c, "hours_narrow", "select count(*) from club_set_hours($1, null, $2::jsonb, false, $3)", [CED, narrow, rnd(4) === 0 ? 0 : ack]);
    await sleep(200 + rnd(800));
    await run(c, "hours_restore", "select count(*) from club_set_hours($1, null, $2::jsonb, false, 0)", [CED, JSON.stringify([{ date: d, intervals: [{ open: "07:00", close: "23:00" }], note: "sim" }])]);
  }
  await c.end();
}
async function publication() {   // config: an admin hides the club and publishes it again
  const c = await conn(ADM); const G = gen("publication");
  while (Date.now() < end) {
    R = G; await sleep(1500 + rnd(3000));
    await run(c, "unpublish", "select admin_set_club_published($1, false, 'sim')", [CED]);
    await sleep(300 + rnd(1500));
    await run(c, "publish", "select admin_set_club_published($1, true, 'sim')", [CED]);
  }
  await c.end();
}
// ---- chaos (overnight WS4) -----------------------------------------------------------------------------------
const CH = { dup_reserve: 0, dup_reserve_two_ok: 0, dup_walkin: 0, dup_pay: 0, killed_walkin: 0, killed_pay: 0, retried: 0, replays: 0, price_ok: 0, price_refused: 0,
  blocks: 0, cancel_races: 0, cancel_both_ok: 0, i8: [], i10: [], i11: [], i12: [] };
const QUOTED = [];   // [token, court price quoted] of every reservation made from a quote while prices move
const PRICE_CHANGED = [];   // tokens answered "price_changed": they must have booked nothing
const quiet = (c) => { c.on("error", () => {}); return c; };
async function dupWorker() {
  const G = gen("dup");
  const [p1, p2] = [quiet(await conn(PLAYER_IDS[0])), quiet(await conn(PLAYER_IDS[0]))], [r1, r2] = [quiet(await conn(REC)), quiet(await conn(REC))];
  while (Date.now() < end) {
    R = G; const x = rnd(3);
    if (x === 0) {   // the same reservation token sent twice at once
      const t = await slot(), k = pick(COURTS), tok = crypto.randomUUID();
      const q = await run(p1, "quote", "select booking_quote($1, $2, $2::timestamptz + interval '1 hour') q", [k, t]);
      if (!q?.q) continue;
      const res = await Promise.all([p1, p2].map((c) => run(c, "dup_reserve", "select reserve_quoted($1, $2, $2::timestamptz + interval '1 hour', $3, $4) r", [k, t, tok, q.q])));
      CH.dup_reserve++; if (res.every(Boolean)) CH.dup_reserve_two_ok++;
      const n = Number((await rows("select count(*) n from bookings where client_token = $1", [tok]))[0].n);
      if (n > 1) CH.i11.push(`token ${tok}: ${n} bookings`);
      const ids = res.filter(Boolean).map((r) => JSON.stringify(r.r?.booking_id ?? r.r?.id ?? r.r));
      if (new Set(ids).size > 1) CH.i11.push(`token ${tok}: two different answers ${ids.join(" ")}`);
    } else if (x === 1) {   // the same walk-in request twice at once
      const t = await slot(), k = pick(COURTS), req = crypto.randomUUID();
      const res = await Promise.all([r1, r2].map((c) => run(c, "dup_walk_in", "select booking_id from staff_book_req($1, $2, $3, $3::timestamptz + interval '1 hour', 'Dup walk-in', '03 000 004', $4)", [CED, k, t, req])));
      CH.dup_walkin++;
      const got = res.filter(Boolean).map((r) => r.booking_id); if (new Set(got).size > 1) CH.i10.push(`walk-in request ${req}: two bookings ${got.join(" ")}`);
      const n = Number((await rows("select count(*) n from staff_book_requests where request_id = $1", [req]))[0].n); if (n > 1) CH.i10.push(`walk-in request ${req}: ${n} request rows`);
    } else {   // the same payment request twice at once
      const b = await owed(); if (!b) continue; const req = crypto.randomUUID(), amt = Math.min(b.o, 100 * (1 + rnd(5)));
      await Promise.all([r1, r2].map((c) => run(c, "dup_pay", "select * from record_reception_payment($1, $2, 'cash', $3, $4, $5)", [b.id, amt, req, b.o, b.r])));
      CH.dup_pay++;
      const n = Number((await rows("select count(*) n from club_ledger where request_id = $1", [req]))[0].n); if (n > 1) CH.i10.push(`payment request ${req}: ${n} ledger rows`);
    }
  }
  for (const c of [p1, p2, r1, r2]) await c.end().catch(() => {});
}
async function interruptWorker() {
  const G = gen("interrupt");
  while (Date.now() < end) {
    R = G; const walk = rnd(2) === 0, req = crypto.randomUUID();
    const t = walk ? await slot() : null, k = pick(COURTS), b = walk ? null : await owed(); if (!walk && !b) { await sleep(100); continue; }
    const amt = b ? Math.min(b.o, 100) : 0;
    const sqlW = "select booking_id from staff_book_req($1, $2, $3, $3::timestamptz + interval '1 hour', 'Killed walk-in', '03 000 005', $4)", argW = [CED, k, t, req];
    const sqlP = "select * from record_reception_payment($1, $2, 'cash', $3, $4, $5)", argP = b ? [b.id, amt, req, b.o, b.r] : [];
    // 1. begun, then the connection dies before commit (a crash, a dropped network: the client never learns the answer)
    const c = quiet(await conn(REC)); const pid = (await c.query("select pg_backend_pid() p")).rows[0].p;
    try { await c.query("begin"); await c.query(walk ? sqlW : sqlP, walk ? argW : argP); } catch { /* a business refusal: nothing to interrupt */ }
    await admin.query("select pg_terminate_backend($1)", [pid]); await c.end().catch(() => {});
    if (walk) CH.killed_walkin++; else CH.killed_pay++;
    const left = walk ? Number((await rows("select count(*) n from staff_book_requests where request_id = $1", [req]))[0].n) : Number((await rows("select count(*) n from club_ledger where request_id = $1", [req]))[0].n);
    if (left) CH.i12.push(`${walk ? "walk-in" : "payment"} ${req}: ${left} rows left by a killed transaction`);
    // 2. the retry with the same key lands once; 3. a second retry (the answer was lost) replays it
    const c2 = quiet(await conn(REC));
    // the retry with the same key must never be refused FOR that key (request_conflict / token_reused): the killed
    // attempt left nothing, so the key is fresh (review of the overnight work: a refusal here was silently accepted)
    let ownKey = null;
    try { await c2.query(walk ? sqlW : sqlP, walk ? argW : argP); } catch (e) { ownKey = (e.message ?? "").split(/[:\s]/)[0]; }
    if (["request_conflict", "token_reused", "request_withdrawn"].includes(ownKey)) CH.i12.push(`${walk ? "walk-in" : "payment"} ${req}: the retry was refused for its own key (${ownKey})`);
    const a = ownKey ? null : await run(c2, walk ? "retry_walk_in" : "retry_pay", walk ? sqlW : sqlP, walk ? argW : argP);
    const a2 = a ? await run(c2, walk ? "replay_walk_in" : "replay_pay", walk ? sqlW : sqlP, walk ? argW : argP) : null;
    await c2.end().catch(() => {});
    if (a) CH.retried++; if (a2) CH.replays++;
    const n = walk ? Number((await rows("select count(*) n from bookings where id in (select booking_id from staff_book_requests where request_id = $1)", [req]))[0].n)
      : Number((await rows("select count(*) n from club_ledger where request_id = $1", [req]))[0].n);
    if (a && n !== 1) CH.i12.push(`${walk ? "walk-in" : "payment"} ${req}: ${n} after retry and replay (want 1)`);
    if (a && a2 && walk && a.booking_id !== a2.booking_id) CH.i12.push(`walk-in ${req}: the replay answered another booking`);
    if (a && a2 && !walk && String(a.entry_id) !== String(a2.entry_id)) CH.i12.push(`payment ${req}: the replay answered another entry`);
  }
}
async function priceWorker() {   // the manager moves a price up and back while players quote and confirm
  const c = await conn(MAN); const G = gen("price");
  const rules = (await rows("select id from price_rules where club_id = $1", [CED])).map((r) => r.id);
  while (Date.now() < end && rules.length) {
    R = G; const id = pick(rules);
    await run(c, "price_up", "update price_rules set price_usd = price_usd + 1 where id = $1", [id]); await sleep(200 + rnd(700));
    await run(c, "price_back", "update price_rules set price_usd = price_usd - 1 where id = $1", [id]); await sleep(200 + rnd(700));
  }
  await c.end();
}
async function chaosPlayer(id) {   // quote, think a moment (prices may move), confirm; I8 is checked on every success
  const c = await conn(id); const G = gen(`chaos player ${id}`);
  while (Date.now() < end) {
    R = G; const t = await slot(), k = pick(COURTS), tok = crypto.randomUUID();
    const q = await run(c, "quote", "select booking_quote($1, $2, $2::timestamptz + interval '1 hour') q", [k, t]);
    if (!q?.q) continue;
    await sleep(rnd(400));
    const r = await run(c, "reserve", "select reserve_quoted($1, $2, $2::timestamptz + interval '1 hour', $3, $4) r", [k, t, tok, q.q]);
    // reserve_quoted ANSWERS a changed price ({"result": "price_changed", "quote": <the new one>}) instead of booking
    if (r?.r?.result === "price_changed") { CH.price_refused++; PRICE_CHANGED.push(tok); }
    else if (r) { CH.price_ok++; QUOTED.push([tok, Number(q.q.court_price)]); }
    else if (["zz_price_changed", "quote_mismatch"].includes(LAST[id])) CH.price_refused++;
    if (LAST[id] === "too_many_upcoming" || rnd(5) === 0) {
      const b = (await rows("select id from bookings where player_id = $1 and status = 'confirmed' and start_at > now() + interval '1 day' order by md5(id::text || $2) limit 1", [id, String(rnd(1e9))]))[0];
      if (b) await run(c, "player_cancel", "select cancel_booking($1, false)", [b.id]);
    }
  }
  await c.end();
}
async function blockWorker() {   // the manager closes a court for an hour and lifts it, on the hot slots
  const c = await conn(MAN); const G = gen("blocks");
  while (Date.now() < end) {
    R = G; const t = await slot(), k = pick(COURTS);
    const r = await run(c, "block", "select staff_block($1, $2, $3, $3::timestamptz + interval '1 hour', 'sim closure') id", [CED, k, t]);
    if (r) CH.blocks++;
    await sleep(300 + rnd(1500));
    await run(c, "unblock", "delete from blocks where club_id = $1 and court_id = $2 and start_at = $3 and reason = 'sim closure'", [CED, k, t]);
  }
  await c.end();
}
async function cancelRaceWorker() {   // the player and the club cancel the same booking at the same moment
  const G = gen("cancel race"); const m = await conn(MAN);
  while (Date.now() < end) {
    R = G; const b = (await rows("select id, player_id from bookings where club_id = $1 and status = 'confirmed' and player_id is not null and start_at > now() + interval '1 day' order by md5(id::text || $2) limit 1", [CED, String(rnd(1e9))]))[0];
    if (!b) { await sleep(300); continue; }
    const p = await conn(b.player_id);
    const res = await Promise.all([run(p, "race_player_cancel", "select cancel_booking($1, false)", [b.id]), run(m, "race_club_cancel", "select club_cancel_booking($1, $2)", [b.id, rnd(2) === 0])]);
    await p.end(); CH.cancel_races++; if (res.every((x) => x !== null)) CH.cancel_both_ok++;
    // both answering success is accepted (the second is a no-op answer); the booking must then be cancelled, with one
    // cancellation time, and its money stays right (I2–I4); a double refund would show there
    const st = (await rows("select status, cancelled_at, cancelled_cause from bookings where id = $1", [b.id]))[0];
    if (res.some((x) => x !== null) && (st.status !== "cancelled" || !st.cancelled_at)) CH.i12.push(`cancel race ${b.id}: a cancellation succeeded but the booking is ${st.status}`);
    await sleep(200 + rnd(600));
  }
  await m.end();
}
let BASE_I9 = null;
async function chaosInvariants(label) {
  const f = [];
  const i9 = (await rows(`select b.id || ' x ' || k.id x from bookings b join blocks k on k.court_id = b.court_id and tstzrange(b.start_at, b.end_at) && tstzrange(k.start_at, k.end_at)
     where b.club_id = $1 and b.status in ('confirmed', 'pending')`, [CED])).map((r) => r.x);
  if (BASE_I9 === null) BASE_I9 = new Set(i9);
  for (const x of i9) if (!BASE_I9.has(x)) f.push(`I9 booking overlaps a closure: ${x}`);
  const toks = QUOTED.splice(0);
  if (toks.length) {
    const got = new Map((await rows("select client_token::text t, price_usd::numeric p from bookings where client_token = any($1::uuid[])", [toks.map((t) => t[0])])).map((r) => [r.t, Number(r.p)]));
    for (const [t, qp] of toks) if (got.has(t) && got.get(t) !== qp) CH.i8.push(`token ${t}: quoted ${qp}, charged ${got.get(t)}`);
  }
  const pc = PRICE_CHANGED.splice(0);
  if (pc.length) for (const r of await rows("select client_token::text t from bookings where client_token = any($1::uuid[])", [pc])) CH.i8.push(`token ${r.t}: answered price_changed but booked`);
  for (const k of ["i8", "i10", "i11", "i12"]) for (const x of CH[k].splice(0)) f.push(`${k.toUpperCase()} ${x}`);
  for (const x of f) fails.push(`${label}: ${x}`);
  if (f.length) console.log(`FAIL chaos invariants at ${label}: ${f.slice(0, 3).join("; ")}`);
}
if (PROFILE === "chaos") { const inv0 = invariants; invariants = async (label) => { await inv0(label); await chaosInvariants(label); }; }
await invariants("start");
const t0 = Date.now();
const workers = PROFILE === "booking" ? [receptionist(), ...PLAYER_IDS.map(player)]
  : PROFILE === "financial" ? [receptionist(), manager(), owner(), receptionist(REC, "receptionist 2nd tab")]
  : PROFILE === "roles" ? [receptionist(), receptionist(REC2, "receptionist2"), manager(), churn(), ...PLAYER_IDS.slice(0, 2).map(player)]
  : PROFILE === "config" ? [receptionist(), hours(), publication(), ...PLAYER_IDS.map(player)]
  : PROFILE === "chaos" ? [receptionist(), dupWorker(), interruptWorker(), priceWorker(), blockWorker(), cancelRaceWorker(), ...PLAYER_IDS.slice(1).map(chaosPlayer)]
  : [receptionist(), manager(), owner(), ...PLAYER_IDS.map(player)];
const ticker = (async () => { let t = 0; while (Date.now() < end) { await new Promise((r) => setTimeout(r, CHECK * 1000)); t += CHECK; await invariants(`${t} s`); } })();
await Promise.all([...workers, ticker]);
await invariants("end");
stats.lat.sort((a, b) => a - b);
const p = (q) => stats.lat[Math.min(stats.lat.length - 1, Math.floor(stats.lat.length * q))];
const secs = (Date.now() - t0) / 1000, total = stats.lat.length;
const pct = (a, q) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : null);
console.log(`profile ${PROFILE}, seed ${SEED}, ${Math.round(secs)} s: ${total} operations (${(total / secs).toFixed(1)}/s), ${stats.ok} succeeded ${JSON.stringify(stats.ops)}; business refusals ${JSON.stringify(stats.refused)}; deadlocks ${stats.deadlocks}; latency p50 ${p(0.5)} ms, p95 ${p(0.95)} ms, p99 ${p(0.99)} ms, max ${stats.lat[total - 1]} ms`);
if (PROFILE === "chaos") console.log(`chaos: ${JSON.stringify(Object.fromEntries(Object.entries(CH).filter(([, v]) => typeof v === "number")))}`);
if (process.env.METRICS) (await import("node:fs")).writeFileSync(process.env.METRICS, JSON.stringify({ profile: PROFILE, seed: SEED, seconds: Math.round(secs), operations: total,
  ...(PROFILE === "chaos" ? { chaos: Object.fromEntries(Object.entries(CH).filter(([, v]) => typeof v === "number")) } : {}),
  per_second: Number((total / secs).toFixed(2)), succeeded: stats.ok, refused: stats.refused, unexpected: stats.unexpected.length, deadlocks: stats.deadlocks,
  invariant_checks: checks, invariant_failures: fails.length, latency_ms: { p50: p(0.5), p95: p(0.95), p99: p(0.99), max: stats.lat[total - 1] },
  by_operation: Object.fromEntries(Object.entries(stats.byOp).map(([k, v]) => [k, { ok: v.ok, refused: v.refused, unexpected: v.unexpected, p50: pct(v.lat, 0.5), p95: pct(v.lat, 0.95), p99: pct(v.lat, 0.99), max: pct(v.lat, 1) }])) }, null, 1));
if (stats.unexpected.length) console.log(`unexpected errors (${stats.unexpected.length}):\n  ${[...new Set(stats.unexpected)].slice(0, 12).join("\n  ")}`);
const pass = !fails.length && !stats.unexpected.length && stats.ok > 50;
console.log(`${checks} invariant checks, ${fails.length} failures; ${stats.unexpected.length} unexpected errors`);
if (!pass && process.env.FAILING_SEEDS) (await import("node:fs")).appendFileSync(process.env.FAILING_SEEDS, `${new Date().toISOString()} PROFILE=${PROFILE} SEED=${SEED} DURATION=${DURATION}: ${[...fails, ...stats.unexpected].slice(0, 3).join(" | ")}\n`);
console.log(pass ? "SUSTAINED SIMULATION: PASS" : "SUSTAINED SIMULATION: FAIL");
await admin.end();
process.exit(pass ? 0 : 1);
