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
await q("update clubs set is_demo = false, payment_mode = 'fee_online', service_fee_usd = 1, cancel_cutoff_hours = 6, max_upcoming_bookings = 20, hold_minutes = 10 where id = $1", [CLUB]);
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
  "note_required", "already_paid", "payment_not_pending", "not_pending"]);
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
const HOLD = "select booking_id, payment_id, already from hold_slot($1, $2, $3, $4, $5)";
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
const money = async (who, booking) => { const r = await call(who, "select * from my_booking_money($1)", [booking]); return r.rows ? r.rows[0] ?? null : r; };
const n = (x) => (x == null ? null : Number(x));
const PF = "select admin_cancel_platform_fault($1, $2) as r";
let day = 3, slot = 0;
const nextSlot = async () => { const h = 8 + (slot++ % 12); if (slot % 12 === 0) day++; return [await at(`${String(h).padStart(2, "0")}:00`, day), await at(`${String(h + 1).padStart(2, "0")}:00`, day)]; };
async function paidBooking(p) {
  const court = await newCourt(); const [s, e] = await nextSlot();
  const x = await heldAndStarted(p, court, s, e);
  const r = await succeed(x.attempt, `ref-${randomUUID()}`);
  if (!r.rows || r.rows[0].r !== "confirmed") throw new Error(`not confirmed: ${JSON.stringify(r)}`);
  return x;
}

// T1 lost response after a valid confirmed booking: confirmed, fee kept, a retry charges nothing more
{
  const p = PLAYERS[0]; const x = await paidBooking(p);
  const again = await call(p, START, [x.payment, randomUUID()]);
  const replay = await succeed(x.attempt, (await charges(x.payment))[0].provider_ref);   // the same success delivered again
  const m = await money(p, x.booking);
  rep("T1 lost response after a confirmed booking: the booking stands, the fee is kept, Pay again starts nothing, the same success again changes nothing",
    (await bookingStatus(x.booking)) === "confirmed" && !again.rows && replay.rows?.[0]?.r === "already_recorded"
    && (await charges(x.payment)).length === 1 && n(m.fee_kept_usd) === 1 && n(m.owed_back_usd) === 0, { again, replay, m });
}
// V1 a confirmed booking with a duplicate charge: both facts visible to the player
{
  const p = PLAYERS[1]; const x = await paidBooking(p);
  const extra = await call("service", "select reconcile_provider_charge('whish', $1, $2, 1, 'USD') as r", [x.attempt, `ref-extra-${randomUUID()}`]);
  const m = await money(p, x.booking);
  rep("V1 confirmed booking + a second charge: the booking stays confirmed AND $1 is owed back to the player",
    (await bookingStatus(x.booking)) === "confirmed" && extra.rows?.[0]?.r === "extra_charge" && n(m.fee_kept_usd) === 1 && n(m.owed_back_usd) === 1 && n(m.refunded_usd) === 0, { extra, m });
  const c = await one("select id from fee_charges where payment_id = $1 and disposition = 'refund_due'", [x.payment]);
  const done = await call(ADMIN, "select complete_fee_refund($1, 1, 'provider_portal', $2)", [c, `WR-${randomUUID()}`]);
  const m2 = await money(p, x.booking);
  rep("V2 once refunded: still confirmed, nothing owed, $1 shown as refunded", done.rows && (await bookingStatus(x.booking)) === "confirmed"
    && n(m2.owed_back_usd) === 0 && n(m2.refunded_usd) === 1 && n(m2.fee_kept_usd) === 1, { done, m2 });
  const other = await money(PLAYERS[2], x.booking);
  rep("V3 another player reads nothing about this booking's money", other === null, other);
  const c2 = new Client({ connectionString: DB }); await c2.connect();
  const anon = await c2.query("begin; set local role anon").then(() => c2.query("select * from my_booking_money($1)", [x.booking])).then(() => "ok", (e) => e.message);
  await c2.end();
  rep("V4 anonymous: permission denied", /permission denied/.test(anon), anon);
}
// T2 MatchSlot failed to provide the booked service: an admin cancels; the fee is owed back; the player is told
{
  const p = PLAYERS[3]; const x = await paidBooking(p);
  const r = await call(ADMIN, PF, [x.booking, "Club never received the booking (sync defect)"]);
  const ch = await charges(x.payment); const m = await money(p, x.booking);
  const note = await q("select kind, body from notifications where profile_id = $1 and kind = 'booking_cancelled_platform'", [p]);
  rep("T2 platform fault: cancelled, the fee owed back (platform_fault), the player told in fixed words without the admin's note",
    r.rows?.[0]?.r?.refund_owed === true && (await bookingStatus(x.booking)) === "cancelled" && ch.length === 1 && ch[0].disposition === "refund_due" && ch[0].reason === "platform_fault"
    && (await payment(x.payment)).status === "refund_due" && n(m.owed_back_usd) === 1 && note.length === 1 && !/sync|defect/i.test(note[0].body), { r, ch, m, note });
  rep("T2b the decision is recorded (admin, note, time) and cannot be changed through ordinary access",
    (await one("select count(*)::int from platform_fault_cancellations where booking_id = $1 and admin_id = $2", [x.booking, ADMIN])) === 1
    && !(await call(ADMIN, "select * from platform_fault_cancellations")).rows
    && !(await q("delete from platform_fault_cancellations where booking_id = $1", [x.booking]).then(() => true, () => false)));
  const again = await call(ADMIN, PF, [x.booking, "again"]);
  rep("T2c a second decision is refused (not_confirmed); one record, one refund", again.refused === "not_confirmed"
    && (await one("select count(*)::int from fee_charges where payment_id = $1 and disposition = 'refund_due'", [x.payment])) === 1, again);
}
// T3 the service was not provided and the time has passed: still the admin's decision, still owed back
{
  const p = PLAYERS[4]; const x = await paidBooking(p);
  await q("set session_replication_role = replica");
  await q("update bookings set start_at = now() - interval '3 hours', end_at = now() - interval '2 hours' where id = $1", [x.booking]);
  await q("set session_replication_role = origin");
  const r = await call(ADMIN, PF, [x.booking, "Court double-given by our defect"]);
  rep("T3 platform fault after the booked time: cancelled and owed back", r.rows && (await bookingStatus(x.booking)) === "cancelled" && n((await money(p, x.booking)).owed_back_usd) === 1, r);
}
// T4 only an admin, with a note
{
  const p = PLAYERS[5]; const x = await paidBooking(p);
  const asPlayer = await call(p, PF, [x.booking, "mine"]); const asStaff = await call(STAFF[0], PF, [x.booking, "staff"]);
  const noNote = await call(ADMIN, PF, [x.booking, "  "]);
  rep("T4 a player or club staff cannot use it (forbidden); an admin must give a reason (note_required); nothing changed",
    asPlayer.refused === "forbidden" && asStaff.refused === "forbidden" && noNote.refused === "note_required"
    && (await bookingStatus(x.booking)) === "confirmed" && (await charges(x.payment))[0].disposition === "kept", { asPlayer, asStaff, noNote });
}
// T5 the agreed outcomes side by side: the player's own cancellation keeps the fee; the club's owes it back
{
  const p = PLAYERS[6]; const x = await paidBooking(p);
  const c = await call(p, "select cancel_booking($1)", [x.booking]);
  const m = await money(p, x.booking);
  rep("T5a the player's own cancellation: the fee is kept, nothing owed", !c.error && !c.refused && (await bookingStatus(x.booking)) === "cancelled" && n(m.fee_kept_usd) === 1 && n(m.owed_back_usd) === 0, { c, m });
  const p2 = PLAYERS[7]; const y = await paidBooking(p2);
  const cc = await call(STAFF[0], "select cancel_booking($1, true)", [y.booking]);
  const m2 = await money(p2, y.booking);
  rep("T5b the club cancels: the fee is owed back (club_cancelled)", !cc.error && !cc.refused && n(m2.owed_back_usd) === 1
    && (await charges(y.payment))[0].reason === "club_cancelled", { cc, m2 });
}
// T6 races: the platform-fault decision against the player's own cancellation and against the club's
for (const mode of ["a", "b", "c", "d"]) {
  const p = PLAYERS[10 + ["a", "b", "c", "d"].indexOf(mode)]; const x = await paidBooking(p);
  const other = mode === "a" || mode === "c" ? [p, "select cancel_booking($1)", [x.booking]] : [STAFF[1], "select cancel_booking($1, true)", [x.booking]];
  const [ra, rb] = await herd([[ADMIN, PF, [x.booking, "race check"]], other]);
  const ch = await charges(x.payment);
  const won = ra.rows ? "platform" : rb.error || rb.refused ? "?" : (mode === "a" || mode === "c" ? "player" : "club");
  const want = { platform: ["refund_due", "platform_fault"], player: ["kept", null], club: ["refund_due", "club_cancelled"] }[won];
  rep(`T6${mode} platform fault vs the ${mode === "a" || mode === "c" ? "player's" : "club's"} cancellation at once: exactly one cancels; the money follows the one that did`,
    [ra, rb].filter((r) => r.rows || (!r.error && !r.refused)).length === 1 && [ra, rb].some((r) => r.refused === "not_confirmed")
    && want && ch.length === 1 && ch[0].disposition === want[0] && ch[0].reason === want[1] && errorsIn([ra, rb]).length === 0, { ra, rb, ch });
}

await admin.end();
console.log(`${oks} ok, ${fails} failed`);
console.log(fails ? "RESULT: FAIL" : "RESULT: PASS");
process.exit(fails ? 1 : 0);
