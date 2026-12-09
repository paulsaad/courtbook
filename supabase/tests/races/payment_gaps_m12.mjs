// Payment gap tests (payment-integrity audit, 1 Dec). Two races the existing M12 suites do not cover, on a scratch
// database migrated to this checkout, with real roles and real concurrency (the harness of adversarial_m12.mjs):
//
//   P1  the club cancels a hold (club-caused) at the same moment the provider's success is recorded (×10, both orders
//       by chance, plus one forced each way). Whatever wins: the booking ends cancelled, exactly one charge exists,
//       it is owed back (never kept), and when the payment won first the charge names the cancelling staff member.
//   P2  the desk books a walk-in on a slot whose hold has passed its deadline while the player's attempt is still
//       unresolved, then the provider reports success. The walk-in stands, the late charge is owed back, nothing kept.
//
// CONTROL=1 (see payment_gaps_m12.sh): settle_payment_on_cancel is replaced in the scratch database by one that never
// turns a kept fee into a refund obligation; P1 must then fail.
// Env: DB (connection string), PG_MODULE (folder holding node_modules/pg). LOCAL ONLY.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
const require = createRequire(import.meta.url);
const { Client } = require(`${process.env.PG_MODULE ?? "/tmp/pgdeps/node_modules"}/pg`);
const DB = process.env.DB;
if (!DB || !/\/\/\/[a-z0-9_]+\?host=\/var\/run\/postgresql$/.test(DB)) { console.log("refusing: DB must be a local socket database"); process.exit(2); }

let oks = 0, fails = 0;
const results = [];
const rep = (name, cond, detail = "") => {
  if (cond) { oks++; console.log(`ok    ${name}`); } else { fails++; console.log(`FAIL  ${name}  [${typeof detail === "string" ? detail : JSON.stringify(detail)}]`); }
};
const admin = new Client({ connectionString: DB }); await admin.connect();
const q = async (sql, args = []) => (await admin.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await q(sql, args))[0] ?? {})[0];

// ------------------------------------------------------------------ fixtures (fictional people only)
const CLUB = await one("select id from clubs where slug = 'batroun'");
// a real (non-demo) club taking its fee online through a real provider name, so charges count as collected money
await q("alter database " + (await one("select current_database()")) + " set app.payment_provider = 'whish'");
// 0133: a real club takes online fees only once the legacy booking door is closed; this suite drives Model 2 at a real
// club through hold_slot (the reviewed body), so the guard is lifted for this one fixture statement
await q("alter table clubs disable trigger clubs_fee_online_needs_enforcement");
await q("update clubs set is_demo = false, payment_mode = 'fee_online', service_fee_usd = 1, cancel_cutoff_hours = 6, max_upcoming_bookings = 20, hold_minutes = 10 where id = $1", [CLUB]);
await q("alter table clubs enable trigger clubs_fee_online_needs_enforcement");
const U = (n) => `ad000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PLAYERS = Array.from({ length: 30 }, (_, i) => U(i + 1));
const STAFF = [U(101), U(102)], ADMIN = U(200), CLOSER = U(300), CLOSER2 = U(301);
await q("insert into auth.users (id, phone) select x, '+9617160' || lpad(n::text, 4, '0') from unnest($1::uuid[]) with ordinality t(x, n) on conflict do nothing", [[...PLAYERS, ...STAFF, ADMIN, CLOSER, CLOSER2]]);
await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1)", [[...PLAYERS, ...STAFF, ADMIN, CLOSER, CLOSER2]]);
await q("update profiles set roles = '{player,admin}' where id = $1", [ADMIN]);
await q("insert into club_staff (club_id, profile_id) select $1, x from unnest($2::uuid[]) x on conflict do nothing", [CLUB, STAFF]);
let courtN = 0;
const newCourt = async () => one("insert into courts (club_id, name, sport, sort) values ($1, $2, 'padel', 960) returning id", [CLUB, `zz-adv-${++courtN}`]);
const at = async (hhmm, days = 3) => one(`select ((current_date + ${days})::timestamp + $1::time) at time zone 'Asia/Beirut'`, [hhmm]);

// ------------------------------------------------------------------ callers
async function session(who) {
  const c = new Client({ connectionString: DB }); await c.connect();
  await c.query("begin");
  if (who === "service") { await c.query("set local role service_role"); await c.query("select set_config('request.jwt.claim.sub', '', true)"); }
  else {
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
      [who, JSON.stringify({ sub: who, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] })]);
  }
  return c;
}
const EXPECTED = new Set(["slot_taken", "hold_conflict", "hold_expired", "not_payable", "attempts_exhausted", "attempt_in_progress",
  "account_closed", "not_confirmed", "forbidden", "already_refunded", "refund_reference_used", "not_refund_due", "token_reused",
  "duplicate_provider_ref", "attempt_evidence_conflict", "charge_evidence_conflict", "not_found", "booking_started",
  "overlaps_existing_block", "block_overlaps_booking", "too_many_upcoming", "slot_unavailable", "fault_injected", "price_changed"]);
const classify = (e) => {
  const m = String(e?.message ?? e);
  if (EXPECTED.has(m)) return { refused: m };
  return { error: `${e?.code ?? "?"} ${m}` };
};
/** One caller per connection; every call sent at once; each commits as soon as its own call returns. */
async function herd(calls) {
  const sessions = await Promise.all(calls.map(([who]) => session(who)));
  return Promise.all(calls.map(async ([, sql, args], i) => {
    const c = sessions[i];
    try { const r = await c.query(sql, args); await c.query("commit"); return { rows: r.rows }; }
    catch (e) { await c.query("rollback").catch(() => {}); return classify(e); }
    finally { await c.end(); }
  }));
}
const call = async (who, sql, args = []) => (await herd([[who, sql, args]]))[0];
const errorsIn = (rs) => rs.filter((r) => r.error).map((r) => r.error);

// ------------------------------------------------------------------ building blocks
const HOLD = "select booking_id, payment_id, already from t_hold_slot($1, $2, $3, $4, $5)";
const hold = (who, court, s, e, token = null) => call(who, HOLD, [CLUB, court, s, e, token]);
const START = "select attempt_id, already from start_payment_attempt($1, $2)";
const RESULT = "select record_attempt_result($1, $2, $3, $4, $5) as r";
const succeed = (attempt, ref, amount = 1, cur = "USD") => call("service", RESULT, [attempt, "succeeded", ref, amount, cur]);
async function heldAndStarted(player, court, s, e) {
  const h = await hold(player, court, s, e, randomUUID());
  if (!h.rows) throw new Error(`hold failed: ${JSON.stringify(h)}`);
  const a = await call(player, START, [h.rows[0].payment_id, randomUUID()]);
  if (!a.rows) throw new Error(`start failed: ${JSON.stringify(a)}`);
  await call("service", "select open_payment_attempt($1, 'https://pay.invalid/x', 'sess')", [a.rows[0].attempt_id]);
  return { booking: h.rows[0].booking_id, payment: h.rows[0].payment_id, attempt: a.rows[0].attempt_id };
}
const bookingStatus = (id) => one("select status from bookings where id = $1", [id]);
const payment = async (id) => (await q("select status, kind, total_usd, provider_ref from payments where id = $1", [id]))[0];
const charges = async (paymentId) => q("select disposition, reason, amount, provider_ref from fee_charges where payment_id = $1 order by received_at", [paymentId]);
const backdateHold = (booking) => q("update bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [booking]);

// ------------------------------------------------------------------ global invariants (after every scenario)
async function invariants(label) {
  const v = {
    G1_overlap: await one(`select count(*) from bookings a join bookings b on a.court_id = b.court_id and a.id < b.id
      and a.status in ('pending','confirmed') and b.status in ('pending','confirmed') and tstzrange(a.start_at, a.end_at) && tstzrange(b.start_at, b.end_at)`),
    G2_paid_without_one_kept: await one(`select count(*) from payments p where p.kind = 'fee_only' and p.status = 'paid'
      and (select count(*) from fee_charges c where c.payment_id = p.id and c.disposition = 'kept') <> 1`),
    G3_kept_not_paid: await one(`select count(*) from fee_charges c join payments p on p.id = c.payment_id
      where c.disposition = 'kept' and p.status <> 'paid'`),
    G4_unauthorised_confirm: await one(`select count(*) from bookings b join clubs cl on cl.id = b.club_id
      where b.source = 'app' and b.status = 'confirmed' and b.fee_usd > 0 and cl.payment_mode = 'fee_online'
      and not exists (select 1 from payments p join fee_charges c on c.payment_id = p.id and c.disposition = 'kept'
                      where p.booking_id = b.id and p.status = 'paid')`),
    G5_paid_booking_not_settled: await one(`select count(*) from payments p join bookings b on b.id = p.booking_id
      where p.kind = 'fee_only' and p.status = 'paid' and b.status in ('pending','expired')`),
    G6_succeeded_attempt_charges: await one(`select count(*) from payment_attempts a where a.status = 'succeeded'
      and (select count(*) from fee_charges c where c.attempt_id = a.id and c.reason is distinct from 'extra_charge') <> 1`),
    G7_two_unresolved: await one(`select count(*) from (select payment_id from payment_attempts where status in ('starting','open')
      group by payment_id having count(*) > 1) x`),
    G8_unexplained_money: await one(`select count(*) from fee_charges c where not (
      (c.disposition = 'kept' and c.reason is null) or (c.disposition = 'refund_due' and c.reason is not null and c.refund_due_at is not null)
      or (c.disposition = 'refunded' and c.refund_reference is not null and c.refund_amount = c.amount))`),
    G9_refund_twice: await one(`select count(*) from (select provider, refund_reference from fee_charges where refund_reference is not null
      group by 1, 2 having count(*) > 1) x`),
  };
  const bad = Object.entries(v).filter(([, n]) => Number(n) !== 0);
  rep(`${label}: global invariants G1–G9`, bad.length === 0, Object.fromEntries(bad));
}
const record = (id, invariant, actual, pass) => { results.push({ id, invariant, actual, pass }); rep(`${id}: ${invariant}`, pass, actual); };


const staffBook = (s, e, court) => call(STAFF[0], "select staff_book($1, $2, $3, $4, 'Walk-in', null) as id", [CLUB, court, s, e]);
const clubCancel = (booking) => call(STAFF[1], "select club_cancel_booking($1, true)", [booking]);
const chargeRows = async (paymentId) => q("select disposition, reason, club_cancel_by from fee_charges where payment_id = $1", [paymentId]);

// ================================================================== P1 club-caused cancel of a hold vs the provider's success
{
  let bad = 0; const errs = []; const wins = { payment_first: 0, cancel_first: 0 };
  const round = async (r, order) => {
    const court = await newCourt();
    const v = await heldAndStarted(PLAYERS[r], court, await at("10:00", 4), await at("11:00", 4));
    const ref = `p1-${r}-${randomUUID()}`;
    let rs;
    if (order === "payment") { rs = [await succeed(v.attempt, ref), await clubCancel(v.booking)]; }
    else if (order === "cancel") { rs = [await clubCancel(v.booking), await succeed(v.attempt, ref)]; }
    else rs = await herd([["service", RESULT, [v.attempt, "succeeded", ref, 1, "USD"]], [STAFF[1], "select club_cancel_booking($1, true)", [v.booking]]]);
    errs.push(...errorsIn(rs));
    const st = await bookingStatus(v.booking), ch = await chargeRows(v.payment), pay = await payment(v.payment);
    const paymentFirst = ch.length === 1 && ch[0].reason === "club_cancelled";
    paymentFirst ? wins.payment_first++ : wins.cancel_first++;
    const ok = st === "cancelled" && ch.length === 1 && ch[0].disposition === "refund_due"
      && (paymentFirst ? ch[0].club_cancel_by === STAFF[1] : ch[0].reason === "not_confirmed" && ch[0].club_cancel_by === null)
      && pay.status === "refund_due";
    if (!ok) { bad++; console.log("   P1 round", r, order, { st, ch, pay }); }
  };
  await round(0, "payment"); await round(1, "cancel");
  for (let r = 2; r < 12; r++) await round(r, "concurrent");
  record("P1", "club-caused cancel of a hold vs the provider's success (forced both orders + 10 concurrent): booking cancelled, exactly one charge, owed back, never kept; the actor recorded when the payment won",
    { bad, errs, wins }, bad === 0 && errs.length === 0);
  await invariants("P1");
}

// ================================================================== P2 a walk-in on an expired hold whose attempt is unresolved
{
  let bad = 0; const errs = [];
  for (let r = 0; r < 5; r++) {
    const court = await newCourt();
    const s = await at("15:00", 5), e = await at("16:00", 5);
    const v = await heldAndStarted(PLAYERS[12 + r], court, s, e);
    await backdateHold(v.booking);                                   // the hold's deadline passes; nobody has touched the court yet
    const w = await staffBook(s, e, court);                          // the desk takes the slot (the stale hold is swept)
    const late = await succeed(v.attempt, `p2-${r}-${randomUUID()}`); // then the provider says the player paid
    errs.push(...errorsIn([w, late]));
    const walkIn = w.rows?.[0]?.id ? await bookingStatus(w.rows[0].id) : null;
    const ch = await chargeRows(v.payment), pay = await payment(v.payment);
    const ok = walkIn === "confirmed" && late.rows?.[0]?.r === "late" && (await bookingStatus(v.booking)) === "expired"
      && ch.length === 1 && ch[0].disposition === "refund_due" && ch[0].reason === "not_confirmed" && pay.status === "refund_due";
    if (!ok) { bad++; console.log("   P2 round", r, { w, late, walkIn, ch, pay }); }
  }
  record("P2", "walk-in on an expired hold with an unresolved attempt, then the provider's success: the walk-in stands, the charge is owed back, nothing kept (×5)",
    { bad, errs }, bad === 0 && errs.length === 0);
  await invariants("P2");
}

await admin.end();
console.log(`\n${oks} ok, ${fails} failed`);
process.exit(fails ? 1 : 0);
