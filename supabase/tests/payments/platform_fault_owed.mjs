// 0114: MatchSlot failure vs a lost response; a confirmed booking never hides money owed back. LOCAL ONLY.
//   PSQL="sudo -u postgres psql" bash supabase/tests/payments/platform_fault_owed.sh   (CONTROL=1: without 0114's platform rule, must fail)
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
// 0133: a real club may take online fees only once the legacy booking door is closed; this suite tests Model 2 at a
// real club through hold_slot (the reviewed body), so the guard is lifted for this one fixture statement
await q("alter table clubs disable trigger clubs_fee_online_needs_enforcement");
await q("update clubs set is_demo = false, payment_mode = 'fee_online', service_fee_usd = 1, cancel_cutoff_hours = 6, max_upcoming_bookings = 20, hold_minutes = 10 where id = $1", [CLUB]);
await q("alter table clubs enable trigger clubs_fee_online_needs_enforcement");
const U = (n) => `af000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PLAYERS = Array.from({ length: 30 }, (_, i) => U(i + 1));
const STAFF = [U(101), U(102)], ADMIN = U(200), CLOSER = U(300), CLOSER2 = U(301);
await q("insert into auth.users (id, phone) select x, '+9617161' || lpad(n::text, 4, '0') from unnest($1::uuid[]) with ordinality t(x, n) on conflict do nothing", [[...PLAYERS, ...STAFF, ADMIN, CLOSER, CLOSER2]]);
await q("update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = any($1)", [[...PLAYERS, ...STAFF, ADMIN, CLOSER, CLOSER2]]);
await q("update profiles set roles = '{player,admin}' where id = $1", [ADMIN]);
await q("insert into club_staff (club_id, profile_id) select $1, x from unnest($2::uuid[]) x on conflict do nothing", [CLUB, STAFF]);
let courtN = 0;
const newCourt = async () => one("insert into courts (club_id, name, sport, sort) values ($1, $2, 'padel', 960) returning id", [CLUB, `zz-pf-${++courtN}`]);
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
  "overlaps_existing_block", "block_overlaps_booking", "too_many_upcoming", "slot_unavailable", "fault_injected", "price_changed",
  "note_required", "already_paid", "payment_not_pending", "not_pending", "already_decided", "nothing_to_refund", "not_eligible"]);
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


// Fee policy of 3 Dec (subject to legal and provider confirmation), as outcomes: kept on the player's own cancellation;
// owed back for a club cancellation, a MatchSlot failure to provide the service, a late, duplicate or extra charge.
// A lost response after a valid confirmed booking is NOT a failure: the booking stands and nothing more is charged.
// Review of ed48ca8: money is per currency (never added across currencies); 'refund_due' is an obligation, 'refunded'
// a completed refund; a MatchSlot failure is owed back whoever pressed Cancel, once.
const money = async (who, booking) => { const r = await call(who, "select * from my_booking_money($1)", [booking]); return r.rows ?? r; };
const cur = (rows, c) => { const r = (rows ?? []).find((x) => x.currency === c); return r ? { kept: Number(r.kept), owed: Number(r.owed_back), refunded: Number(r.refunded) } : null; };
const PF = "select admin_platform_fault($1, $2) as r";
const REFUND = "select complete_fee_refund($1, $2, 'provider_portal', $3) as r";
let day = 3, slot = 0;
const nextSlot = async () => { const h = 8 + (slot++ % 12); if (slot % 12 === 0) day++; return [await at(`${String(h).padStart(2, "0")}:00`, day), await at(`${String(h + 1).padStart(2, "0")}:00`, day)]; };
async function paidBooking(p) {
  const court = await newCourt(); const [s, e] = await nextSlot();
  const x = await heldAndStarted(p, court, s, e);
  const r = await succeed(x.attempt, `ref-${randomUUID()}`);
  if (!r.rows || r.rows[0].r !== "confirmed") throw new Error(`not confirmed: ${JSON.stringify(r)}`);
  return x;
}
const extra = (x, cur, amount) => call("service", "select reconcile_provider_charge('whish', $1, $2, $3, $4) as r", [x.attempt, `ref-x-${randomUUID()}`, amount, cur]);
const decisions = async (b) => one("select count(*)::int from platform_fault_cancellations where booking_id = $1", [b]);
let pi = 0; const P = () => PLAYERS[pi++];

// T1 lost response after a valid confirmed booking: confirmed, fee kept, a retry charges nothing more
{
  const p = P(); const x = await paidBooking(p);
  const again = await call(p, START, [x.payment, randomUUID()]);
  const replay = await succeed(x.attempt, (await charges(x.payment))[0].provider_ref);
  const m = await money(p, x.booking);
  rep("T1 lost response after a confirmed booking: the booking stands, the fee is kept, Pay again starts nothing, the same success again changes nothing",
    (await bookingStatus(x.booking)) === "confirmed" && !again.rows && replay.rows?.[0]?.r === "already_recorded"
    && (await charges(x.payment)).length === 1 && m.length === 1 && cur(m, "USD").kept === 1 && cur(m, "USD").owed === 0, { again, replay, m });
}
// C: money per currency, never added together
{
  const p = P(); const x = await paidBooking(p);
  const lbp = await extra(x, "LBP", 90000);
  let m = await money(p, x.booking);
  rep("C1 a correct USD fee plus an erroneous LBP charge: two rows, USD kept 1, LBP 90000 owed back; nothing added across currencies",
    lbp.rows?.[0]?.r === "extra_charge" && m.length === 2 && cur(m, "USD").kept === 1 && cur(m, "USD").owed === 0
    && cur(m, "LBP").owed === 90000 && cur(m, "LBP").kept === 0, { lbp, m });
  const usd = await extra(x, "USD", 1);
  m = await money(p, x.booking);
  rep("C2 obligations in two currencies: USD 1 and LBP 90000 owed back, each in its own row",
    usd.rows?.[0]?.r === "extra_charge" && cur(m, "USD").owed === 1 && cur(m, "LBP").owed === 90000 && (await bookingStatus(x.booking)) === "confirmed", m);
  const due = await q("select id, amount::float as amount, currency from fee_charges where payment_id = $1 and disposition = 'refund_due' order by currency", [x.payment]);
  const r1 = await call(ADMIN, REFUND, [due.find((d) => d.currency === "LBP").id, 90000, `WR-L-${randomUUID()}`]);
  m = await money(p, x.booking);
  rep("C3a one refund completed (LBP): LBP refunded 90000; USD still owed 1 (an obligation, not refunded)", r1.rows && cur(m, "LBP").refunded === 90000 && cur(m, "LBP").owed === 0
    && cur(m, "USD").owed === 1 && cur(m, "USD").refunded === 0, { r1, m });
  const r2 = await call(ADMIN, REFUND, [due.find((d) => d.currency === "USD").id, 1, `WR-U-${randomUUID()}`]);
  m = await money(p, x.booking);
  rep("C3b both completed: refunded per currency (USD 1, LBP 90000), nothing owed; the booking and its kept fee untouched",
    r2.rows && cur(m, "USD").refunded === 1 && cur(m, "LBP").refunded === 90000 && cur(m, "USD").owed === 0 && cur(m, "USD").kept === 1
    && (await bookingStatus(x.booking)) === "confirmed" && (await payment(x.payment)).status === "paid", { r2, m });
  const c = new Client({ connectionString: DB }); await c.connect();
  const anon = await c.query("begin; set local role anon").then(() => c.query("select * from my_booking_money($1)", [x.booking])).then(() => "ok", (e) => e.message);
  await c.end();
  rep("C4 another player reads nothing; anonymous is refused", (await money(PLAYERS[29], x.booking)).length === 0 && /permission denied/.test(anon), anon);
}
// T2 MatchSlot failed to provide a confirmed booking: cancelled, the fee owed back, the player told
{
  const p = P(); const x = await paidBooking(p);
  const r = await call(ADMIN, PF, [x.booking, "Club never received the booking (sync defect)"]);
  const ch = await charges(x.payment); const m = await money(p, x.booking);
  const note = await q("select body from notifications where profile_id = $1 and kind = 'booking_cancelled_platform'", [p]);
  rep("T2 confirmed booking, MatchSlot fault: cancelled, the fee owed back (platform_fault), the player told in fixed words without the admin's note",
    r.rows?.[0]?.r?.cancelled_now === true && r.rows[0].r.refund_owed === true && (await bookingStatus(x.booking)) === "cancelled"
    && ch.length === 1 && ch[0].disposition === "refund_due" && ch[0].reason === "platform_fault" && (await payment(x.payment)).status === "refund_due"
    && cur(m, "USD").owed === 1 && note.length === 1 && /due back/.test(note[0].body) && !/sync|defect/i.test(note[0].body), { r, ch, m, note });
  rep("T2b recorded once (admin, note, state 'confirmed'), not changeable through ordinary access",
    (await one("select booking_was from platform_fault_cancellations where booking_id = $1 and admin_id = $2", [x.booking, ADMIN])) === "confirmed"
    && !(await call(ADMIN, "select * from platform_fault_cancellations")).rows
    && !(await q("delete from platform_fault_cancellations where booking_id = $1", [x.booking]).then(() => true, () => false)));
  const again = await call(ADMIN, PF, [x.booking, "again"]);
  rep("T2c a second decision is refused (already_decided): one record, one obligation", again.refused === "already_decided" && (await decisions(x.booking)) === 1
    && (await one("select count(*)::int from fee_charges where payment_id = $1 and disposition = 'refund_due'", [x.payment])) === 1, again);
}
// T3 the service was not provided and its time has passed
{
  const p = P(); const x = await paidBooking(p);
  await q("set session_replication_role = replica");
  await q("update bookings set start_at = now() - interval '3 hours', end_at = now() - interval '2 hours' where id = $1", [x.booking]);
  await q("set session_replication_role = origin");
  const r = await call(ADMIN, PF, [x.booking, "Court double-given by our defect"]);
  rep("T3 MatchSlot fault after the booked time: cancelled and owed back", r.rows && (await bookingStatus(x.booking)) === "cancelled" && cur(await money(p, x.booking), "USD").owed === 1, r);
}
// T4 only an admin, with a note
{
  const p = P(); const x = await paidBooking(p);
  const asPlayer = await call(p, PF, [x.booking, "mine"]); const asStaff = await call(STAFF[0], PF, [x.booking, "staff"]); const noNote = await call(ADMIN, PF, [x.booking, "  "]);
  rep("T4 a player or club staff cannot decide it (forbidden); an admin must give a reason (note_required); nothing changed",
    asPlayer.refused === "forbidden" && asStaff.refused === "forbidden" && noNote.refused === "note_required"
    && (await bookingStatus(x.booking)) === "confirmed" && (await charges(x.payment))[0].disposition === "kept", { asPlayer, asStaff, noNote });
}
// T5 the agreed outcomes side by side
{
  const p = P(); const x = await paidBooking(p);
  const c = await call(p, "select cancel_booking($1)", [x.booking]);
  rep("T5a the player's own cancellation: the fee is kept, nothing owed", !c.error && !c.refused && (await bookingStatus(x.booking)) === "cancelled"
    && cur(await money(p, x.booking), "USD").kept === 1 && cur(await money(p, x.booking), "USD").owed === 0, c);
  const p2 = P(); const y = await paidBooking(p2);
  const cc = await call(STAFF[0], "select club_cancel_booking($1, true)", [y.booking]);
  rep("T5b the club cancels: the fee is owed back (club_cancelled)", !cc.error && !cc.refused && cur(await money(p2, y.booking), "USD").owed === 1
    && (await charges(y.payment))[0].reason === "club_cancelled", cc);
  // P: who pressed Cancel does not decide who was responsible
  const r = await call(ADMIN, PF, [x.booking, "The court was unusable (our booking sync)"]);
  const ch = await charges(x.payment); const note = await q("select body from notifications where profile_id = $1 and kind = 'booking_cancelled_platform'", [p]);
  rep("P1 cancelled by the player, then a MatchSlot fault decided: still cancelled (never reopened), the kept fee now owed back (platform_fault), recorded as 'cancelled', the player told",
    r.rows?.[0]?.r?.cancelled_now === false && r.rows[0].r.refund_owed === true && (await bookingStatus(x.booking)) === "cancelled"
    && ch.length === 1 && ch[0].disposition === "refund_due" && ch[0].reason === "platform_fault" && (await payment(x.payment)).status === "refund_due"
    && (await one("select booking_was from platform_fault_cancellations where booking_id = $1", [x.booking])) === "cancelled" && note.length === 1, { r, ch, note });
  const again = await call(ADMIN, PF, [x.booking, "again"]);
  rep("P2 repeated: refused (already_decided); no second obligation", again.refused === "already_decided" && (await charges(x.payment)).filter((c) => c.disposition === "refund_due").length === 1, again);
  const club = await call(ADMIN, PF, [y.booking, "after the club's cancellation"]);
  rep("P3 already owed back (the club cancelled): refused (nothing_to_refund), nothing recorded, no second obligation",
    club.refused === "nothing_to_refund" && (await decisions(y.booking)) === 0 && (await charges(y.payment)).length === 1, club);
  const d = await q("select id from fee_charges where payment_id = $1", [x.payment]);
  const done = await call(ADMIN, REFUND, [d[0].id, 1, `WR-P-${randomUUID()}`]);
  rep("P1b completed: then 'refunded' (with its reference), not before", done.rows && cur(await money(p, x.booking), "USD").refunded === 1 && cur(await money(p, x.booking), "USD").owed === 0, done);
}
// P4 the player's cancellation and the MatchSlot-fault decision at once: the same end state whichever runs first
for (const k of [1, 2, 3, 4]) {
  const p = P(); const x = await paidBooking(p);
  const [ra, rb] = await herd([[ADMIN, PF, [x.booking, "race check"]], [p, "select cancel_booking($1)", [x.booking]]]);
  const ch = await charges(x.payment);
  const adminFirst = ra.rows?.[0]?.r?.cancelled_now === true;
  rep(`P4.${k} fault decision vs the player's cancel at once (${adminFirst ? "decision first" : "cancel first"}): cancelled, the fee owed back once (platform_fault), one record`,
    ra.rows && (adminFirst ? rb.refused === "not_confirmed" : !rb.error && !rb.refused) && (await bookingStatus(x.booking)) === "cancelled"
    && ch.length === 1 && ch[0].disposition === "refund_due" && ch[0].reason === "platform_fault" && (await decisions(x.booking)) === 1 && errorsIn([ra, rb]).length === 0, { ra, rb, ch });
}
// P5 two decisions at once: one recorded, the other already_decided
for (const k of [1, 2]) {
  const p = P(); const x = await paidBooking(p); await call(p, "select cancel_booking($1)", [x.booking]);
  const rs = await herd([[ADMIN, PF, [x.booking, "first"]], [ADMIN, PF, [x.booking, "second"]]]);
  rep(`P5.${k} two decisions at once: exactly one, the other already_decided; one obligation`, rs.filter((r) => r.rows).length === 1 && rs.some((r) => r.refused === "already_decided")
    && (await decisions(x.booking)) === 1 && (await charges(x.payment)).filter((c) => c.disposition === "refund_due").length === 1 && errorsIn(rs).length === 0, rs);
}
// P6 the decision and a refund completion on the same charge at once: never refunded without the obligation, never twice
for (const k of [1, 2, 3]) {
  const p = P(); const x = await paidBooking(p); await call(p, "select cancel_booking($1)", [x.booking]);
  const c = (await charges(x.payment))[0]; const id = await one("select id from fee_charges where payment_id = $1", [x.payment]);
  const [ra, rb] = await herd([[ADMIN, PF, [x.booking, "race with completion"]], [ADMIN, REFUND, [id, 1, `WR-R-${randomUUID()}`]]]);
  const after = (await charges(x.payment))[0];
  const ok = ra.rows && ((rb.refused === "not_refund_due" && after.disposition === "refund_due") || (rb.rows && after.disposition === "refunded"));
  rep(`P6.${k} decision vs refund completion at once: completed only if the obligation came first; one charge, one refund at most`,
    ok && c.disposition === "kept" && (await charges(x.payment)).length === 1 && errorsIn([ra, rb]).length === 0, { ra, rb, after });
}
// P7 Model 1 (demo club, court + fee online, simulated): the player cancels inside the cutoff (kept), then a MatchSlot fault
{
  const M1 = await one(`insert into clubs select (jsonb_populate_record(null::clubs, to_jsonb(c) || jsonb_build_object('id', gen_random_uuid(), 'slug', 'zz-model1',
    'name', 'zz Model 1', 'payment_mode', 'simulated', 'is_demo', true, 'cancel_cutoff_hours', 200))).* from clubs c where id = $1 returning id`, [CLUB]);
  await q(`insert into price_rules select (jsonb_populate_record(null::price_rules, to_jsonb(r) || jsonb_build_object('id', gen_random_uuid(), 'club_id', $2::uuid))).* from price_rules r where club_id = $1`, [CLUB, M1]);
  const court = await one("insert into courts (club_id, name, sport, sort) values ($1, 'zz-m1', 'padel', 960) returning id", [M1]);
  const p = P(); const [s, e] = await nextSlot();
  const h = await call(p, "select booking_id, payment_id, total_usd from t_hold_slot($1, $2, $3, $4, $5)", [M1, court, s, e, randomUUID()]);
  const b = h.rows?.[0];
  const conf = b && await call("service", "select confirm_payment($1, $2, $3) as r", [b.payment_id, `M1-${randomUUID()}`, b.total_usd]);
  const cx = b && await call(p, "select cancel_booking($1)", [b.booking_id]);
  const kept = b && (await payment(b.payment_id)).status;
  const r = b && await call(ADMIN, PF, [b.booking_id, "Model 1 fault"]);
  rep("P7 Model 1: cancelled by the player inside the cutoff (payment kept), then a MatchSlot fault: the court and fee owed back, never reopened",
    b && conf.rows && !cx.error && !cx.refused && kept === "paid" && r.rows?.[0]?.r?.refund_owed === true && (await payment(b.payment_id)).status === "refund_due"
    && (await bookingStatus(b.booking_id)) === "cancelled", { h, conf, cx, kept, r });
}

await admin.end();
console.log(`${oks} ok, ${fails} failed`);
console.log(fails ? "RESULT: FAIL" : "RESULT: PASS");
process.exit(fails ? 1 : 0);
