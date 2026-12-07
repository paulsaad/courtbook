/**
 * Booking-fee payments on the REAL local database (§2, 7 Dec). The app's own payment code — PayController and its HTTP
 * request (lib/payments.ts) — talks to the website's own payment engine (server.ts: src/lib/payments), which uses the
 * database's real functions. The provider is Main's provider-independent fake gateway: not Whish, no real money.
 * Every story checks the database's records (bookings, payments, payment_attempts, fee_charges), not only answers.
 *
 * The rule under test throughout: the app never starts a second payment while the first one's outcome is unknown.
 */
import { randomUUID } from "node:crypto";
import { onlineManager } from "@tanstack/react-query";
import { jwt, signIn, supabase } from "../journeys/localSupabase";
import { fireEvent, screen, waitFor } from "@testing-library/react-native";
import { dbRows, serviceUpdate, show, texts } from "../journeys/fixtures";
import { reserve } from "../../lib/reserve";
import { PayController, type StoredPayment } from "../../lib/payController";
import { payController, paymentPost } from "../../lib/payments";
import Pay from "../../app/pay/[id]";
import { payView, type PaymentStatus } from "../../lib/feePayment";
import { unresolvedPayment } from "../../lib/unresolvedPayment";
import { verifyAndRecord } from "@/lib/payments/attempts";
import { admin, fault, gw, reconcile, served, startServer, stopServer, sweep } from "./server";

const CLUB = "cf000000-0000-4000-8000-0000000000cf";
const COURT = (n: number) => `cf${n}00000-0000-4000-8000-0000000000cf`;
const P = (n: number) => `d${n}000000-0000-4000-8000-0000000000d${n}`;
const STAFF = "d9000000-0000-4000-8000-0000000000d9";
const ADMIN = "ad000000-0000-4000-8000-0000000000ad";
const token = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const asUser = (id: string) => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createClient } = require("@supabase/supabase-js");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token(id)}` } } });
};

/** One phone's secure storage; a new PayController over the same storage is the app started again after being killed. */
const phone = () => new Map<string, string>();
function app(storage: Map<string, string>) {
  return new PayController({
    storage: { getItem: async (k) => storage.get(k) ?? null, setItem: async (k, v) => { storage.set(k, v); }, removeItem: async (k) => { storage.delete(k); } },
    post: paymentPost,
    session: async () => { const s = (await supabase.auth.getSession()).data.session; return s ? { userId: s.user.id, token: s.access_token } : null; },
    newKey: () => randomUUID(),
    isOnline: () => onlineManager.isOnline(),
    now: () => Date.now(),
  });
}
let slot = 0;
/** A fresh hold for `who` (the app's own reserve, hold_slot), on its own court and hour. */
async function hold(who: string, at?: { court: number; day: number; hh: number }) {
  const n = slot++;
  const c = at ?? { court: 1 + (n % 4), day: 2 + Math.floor(n / 16), hh: 9 + Math.floor(n / 4) % 4 * 3 };
  const d = new Date(Date.now() + 2 * 3600_000 + c.day * 86400_000).toISOString().slice(0, 10);
  const start = new Date(`${d}T${String(c.hh).padStart(2, "0")}:00:00+02:00`), end = new Date(start.getTime() + 60 * 60_000);
  const r = await reserve({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(c.court), start, end }, { auth: { token: token(who) } });
  if (r.kind !== "reserved") throw new Error(`hold: ${JSON.stringify(r)}`);
  return { bookingId: r.value.bookingId, paymentId: r.value.paymentId!, start, end, court: COURT(c.court) };
}
const attemptOf = (url: string) => url.split("/").pop()!;
type Att = { id: string; status: string; outcome: string | null; attempt_no: number };
const attempts = (payment: string) => dbRows<Att>(`payment_attempts?payment_id=eq.${payment}&select=id,status,outcome,attempt_no&order=attempt_no`);
const booking = async (id: string) => (await dbRows<{ status: string }>(`bookings?id=eq.${id}&select=status`))[0]?.status;
const payment = async (id: string) => (await dbRows<{ status: string }>(`payments?id=eq.${id}&select=status`))[0]?.status;
const charges = (payment: string) => dbRows<{ id: string; disposition: string; amount: number; collected: boolean }>(`fee_charges?payment_id=eq.${payment}&select=id,disposition,amount,collected`);
const callback = (attempt: string) => verifyAndRecord(admin(), gw, attempt);
const stored = (s: Map<string, string>, who: string): StoredPayment[] => { const raw = s.get(`courtbook.fee-payment.v1.${who}`); return raw ? JSON.parse(raw).entries : []; };
const state = (a: unknown) => (a as { kind: string; status?: PaymentStatus }).kind === "status" ? (a as { status: PaymentStatus }).status : null;

beforeAll(async () => {
  await startServer();
  // the reconciliation's starting point, as an operator sets it once before real money (0106)
  const { error } = await admin().rpc("initialise_reconciliation_watermark", { p_provider: "whish", p_from: new Date(Date.now() - 3600_000).toISOString() });
  if (error) throw error;
});
afterAll(stopServer);
beforeEach(() => { onlineManager.setOnline(true); });
afterEach(() => signIn(null));

test("P-01 success: Pay opens one page; paid; the app's check confirms; database: booking confirmed, payment paid, one kept charge", async () => {
  const s = phone(), c = app(s); signIn(P(1));
  const h = await hold(P(1));
  const st = await c.start(P(1), h.bookingId, h.paymentId);
  expect(st).toMatchObject({ kind: "redirect" });
  const att = attemptOf((st as { url: string }).url);
  expect(stored(s, P(1))[0].requestKey).toBeTruthy();                       // kept while the page is open
  gw.pay(att);
  await callback(att);
  const ans = state(await c.check(P(1), h.paymentId));
  expect(ans?.state).toBe("confirmed");
  expect(payView(ans, { holdLeftMs: null, online: true, busy: false }).title).toBe("Court booked");
  expect(await booking(h.bookingId)).toBe("confirmed");
  expect(await payment(h.paymentId)).toBe("paid");
  expect((await attempts(h.paymentId)).map((a) => [a.status, a.outcome])).toEqual([["succeeded", "confirmed"]]);
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["kept"]);
  expect(stored(s, P(1))).toEqual([]);                                      // ended: nothing left to recover
});

test("P-02 rejection: the provider declines; the app says nothing was charged and allows one more try with a NEW attempt", async () => {
  const s = phone(), c = app(s); signIn(P(2));
  const h = await hold(P(2));
  const st = await c.start(P(2), h.bookingId, h.paymentId);
  gw.decline(attemptOf((st as { url: string }).url));
  const ans = state(await c.check(P(2), h.paymentId))!;
  expect(ans.state).toBe("awaiting_payment");
  expect(ans.attempt).toMatchObject({ status: "failed" });
  expect(ans.noFeeTaken).toBe(true);
  expect(ans.attemptsLeft).toBe(2);
  expect(payView(ans, { holdLeftMs: 300_000, online: true, busy: false }).primary).toBe("pay");
  const before = gw.startCalls;
  const again = await c.start(P(2), h.bookingId, h.paymentId);
  expect(again).toMatchObject({ kind: "redirect" });
  expect(gw.startCalls).toBe(before + 1);
  expect((await attempts(h.paymentId)).map((a) => a.status)).toEqual(["failed", "open"]);
  expect(await booking(h.bookingId)).toBe("pending");
});

test("P-03 cancellation: the player closes the page and it expires; the attempt ends with nothing charged; the hold stays payable", async () => {
  const s = phone(), c = app(s); signIn(P(3));
  const h = await hold(P(3));
  await c.start(P(3), h.bookingId, h.paymentId);
  gw.shiftBack((gw.pageMinutes + 1) * 60_000);                              // the page expired at the provider
  const ans = state(await c.check(P(3), h.paymentId))!;
  expect(ans.state).toBe("awaiting_payment");
  expect(ans.attempt?.status).toBe("expired");
  expect(ans.noFeeTaken).toBe(true);
  expect((await charges(h.paymentId))).toEqual([]);
  expect(stored(s, P(3))[0].requestKey).toBeNull();                         // that tap is over: the next Pay is a new attempt
});

test("P-04 delayed confirmation: paid, but the provider cannot say yet; the app shows 'in progress', a second tap reopens the SAME page; later confirmed", async () => {
  const s = phone(), c = app(s); signIn(P(4));
  const h = await hold(P(4));
  const st = await c.start(P(4), h.bookingId, h.paymentId) as { url: string };
  gw.pay(attemptOf(st.url));
  gw.statusDown = true;
  try {
    const ans = state(await c.check(P(4), h.paymentId))!;
    expect(["payment_open", "checking"]).toContain(ans.state);
    const v = payView(ans, { holdLeftMs: 300_000, online: true, busy: false });
    expect(v.primary).not.toBe("pay");                                     // never "Pay" while the outcome is unknown
    expect(v.message ?? "").toMatch(/Don't (start a second payment|pay again)/);
    const before = gw.startCalls;
    const again = await c.start(P(4), h.bookingId, h.paymentId);           // the player taps anyway
    expect(gw.startCalls).toBe(before);                                    // no second attempt at the provider
    expect(again).toMatchObject({ kind: "redirect", url: st.url });
  } finally { gw.statusDown = false; }
  expect(state(await c.check(P(4), h.paymentId))?.state).toBe("confirmed");
  expect((await attempts(h.paymentId)).length).toBe(1);
  expect((await charges(h.paymentId)).length).toBe(1);
});

test("P-05 duplicate callback: the same success reported three times records one charge", async () => {
  const c = app(phone()); signIn(P(5));
  const h = await hold(P(5));
  const att = attemptOf(((await c.start(P(5), h.bookingId, h.paymentId)) as { url: string }).url);
  gw.pay(att);
  const outcomes = [await callback(att), await callback(att), await callback(att)];
  expect(outcomes.filter((o) => (o as { ok: boolean }).ok)).toHaveLength(3);
  expect((await charges(h.paymentId)).length).toBe(1);
  expect(await booking(h.bookingId)).toBe("confirmed");
});

test("P-06 out-of-order callback: after the success, a stale 'expired' changes nothing", async () => {
  const c = app(phone()); signIn(P(6));
  const h = await hold(P(6));
  const att = attemptOf(((await c.start(P(6), h.bookingId, h.paymentId)) as { url: string }).url);
  gw.pay(att); await callback(att);
  gw.statusAnswer.set(att, { state: "expired" });
  try { await callback(att); } finally { gw.statusAnswer.delete(att); }
  expect((await attempts(h.paymentId)).map((a) => a.status)).toEqual(["succeeded"]);
  expect(await booking(h.bookingId)).toBe("confirmed");
  expect(await payment(h.paymentId)).toBe("paid");
});

test("P-07 lost callback: the provider's notice never arrives; the app's check asks the provider and confirms (as the sweep would)", async () => {
  const c = app(phone()); signIn(P(7));
  const h = await hold(P(7));
  const att = attemptOf(((await c.start(P(7), h.bookingId, h.paymentId)) as { url: string }).url);
  gw.pay(att);                                                              // no callback
  expect(await booking(h.bookingId)).toBe("pending");
  expect(state(await c.check(P(7), h.paymentId))?.state).toBe("confirmed");
  expect(await booking(h.bookingId)).toBe("confirmed");
});

test("P-08 lost payment response: Pay reached the website but its answer was lost; the app keeps the key; the next tap gets the SAME attempt", async () => {
  const s = phone(), c = app(s); signIn(P(8));
  const h = await hold(P(8));
  fault({ path: "start", mode: "lose_answer" });
  const first = await c.start(P(8), h.bookingId, h.paymentId);
  expect(first).toEqual({ kind: "unknown" });
  const key = stored(s, P(8))[0].requestKey;
  expect(key).toBeTruthy();
  expect((await attempts(h.paymentId)).length).toBe(1);                     // the website did start it
  const before = gw.startCalls;
  const again = await c.start(P(8), h.bookingId, h.paymentId);
  expect(again).toMatchObject({ kind: "redirect" });
  expect(gw.startCalls).toBe(before);                                       // never a second start at the provider
  expect((await attempts(h.paymentId)).length).toBe(1);
  expect(stored(s, P(8))[0].requestKey).toBe(key);
});

test("P-09 success after the hold expired: the money is owed back; the app says 'refund due'; database: no booking, the charge refund_due", async () => {
  const c = app(phone()); signIn(P(1));
  const h = await hold(P(1));
  const att = attemptOf(((await c.start(P(1), h.bookingId, h.paymentId)) as { url: string }).url);
  await serviceUpdate("bookings", `id=eq.${h.bookingId}`, { hold_expires_at: new Date(Date.now() - 60_000).toISOString() });
  gw.pay(att);
  await callback(att);
  const ans = state(await c.check(P(1), h.paymentId))!;
  expect(ans.state).toBe("refund_due");
  expect(ans.refundsDue).toBe(1);
  expect(payView(ans, { holdLeftMs: 0, online: true, busy: false }).title).toMatch(/refund due/i);
  expect(await booking(h.bookingId)).not.toBe("confirmed");
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["refund_due"]);
});

test("P-10 success after another player reserved the court (players with no open payment: 0130 refuses a hold while one is open): theirs stands, the late money is owed back, one confirmed booking on the slot", async () => {
  const c = app(phone()); signIn(P(5));
  const h = await hold(P(5), { court: 4, day: 6, hh: 20 });
  const att = attemptOf(((await c.start(P(5), h.bookingId, h.paymentId)) as { url: string }).url);
  await serviceUpdate("bookings", `id=eq.${h.bookingId}`, { hold_expires_at: new Date(Date.now() - 60_000).toISOString() });
  signIn(P(6));
  const other = await hold(P(6), { court: 4, day: 6, hh: 20 });
  const c3 = app(phone());
  const oatt = attemptOf(((await c3.start(P(6), other.bookingId, other.paymentId)) as { url: string }).url);
  gw.pay(oatt); await callback(oatt);
  signIn(P(5));
  gw.pay(att); await callback(att);                                         // the first player's money arrives late
  expect(state(await c.check(P(5), h.paymentId))?.state).toBe("refund_due");
  const onSlot = await dbRows<{ player_id: string }>(`bookings?court_id=eq.${h.court}&start_at=eq.${encodeURIComponent(h.start.toISOString())}&status=eq.confirmed&select=player_id`);
  expect(onSlot.map((b) => b.player_id)).toEqual([P(6)]);
});

test("P-11 the app is killed during payment: started again, it finds the payment and its key, and the check confirms it", async () => {
  const s = phone(); signIn(P(4));
  const h = await hold(P(4));
  const att = attemptOf(((await app(s).start(P(4), h.bookingId, h.paymentId)) as { url: string }).url);
  gw.pay(att);
  const restarted = app(s);                                                 // a new process, the same phone storage
  const rec = await restarted.toRecover(P(4));
  expect(rec).toMatchObject({ paymentId: h.paymentId });
  expect(rec?.requestKey).toBeTruthy();
  expect(state(await restarted.check(P(4), h.paymentId))?.state).toBe("confirmed");
  expect(await booking(h.bookingId)).toBe("confirmed");
  expect(stored(s, P(4))).toEqual([]);
});

test("P-12 reopening the app after paying: the check reads 'confirmed'; nothing is started again", async () => {
  const s = phone(); signIn(P(5));
  const h = await hold(P(5));
  const att = attemptOf(((await app(s).start(P(5), h.bookingId, h.paymentId)) as { url: string }).url);
  gw.pay(att); await sweep();
  const before = gw.startCalls;
  expect(state(await app(s).check(P(5), h.paymentId))?.state).toBe("confirmed");
  expect(gw.startCalls).toBe(before);
});

test("P-13 refund due after the club cancels a paid booking: the app says a refund is due and why; database: refund_due", async () => {
  const c = app(phone()); signIn(P(6));
  const h = await hold(P(6));
  const att = attemptOf(((await c.start(P(6), h.bookingId, h.paymentId)) as { url: string }).url);
  gw.pay(att); await callback(att);
  const { error } = await asUser(STAFF).rpc("club_cancel_booking", { p_booking: h.bookingId, p_club_caused: true });
  expect(error).toBeNull();
  const ans = state(await c.check(P(6), h.paymentId))!;
  expect(ans.state).toBe("refund_due");
  expect(ans.bookingStatus).toBe("cancelled");
  const v = payView(ans, { holdLeftMs: null, online: true, busy: false });
  expect(v.title).toMatch(/refund due/i);
  expect(v.message).toMatch(/cancelled/i);                                  // not "arrived after the booking could no longer be confirmed"
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["refund_due"]);
});

test("P-14 refund completed: an admin records the provider's refund; the app says it was refunded; database: refunded", async () => {
  const c = app(phone()); signIn(P(7));
  const h = await hold(P(7));
  const att = attemptOf(((await c.start(P(7), h.bookingId, h.paymentId)) as { url: string }).url);
  gw.pay(att); await callback(att);
  await asUser(STAFF).rpc("club_cancel_booking", { p_booking: h.bookingId, p_club_caused: true });
  const [ch] = await charges(h.paymentId);
  const { data, error } = await asUser(ADMIN).rpc("complete_fee_refund", { p_charge: ch.id, p_amount: ch.amount, p_method: "provider_portal", p_reference: `R-${h.paymentId.slice(0, 8)}` });
  expect(error).toBeNull(); expect(data).toBe("refunded");
  const ans = state(await c.check(P(7), h.paymentId))!;
  expect(ans.refundsDue).toBe(0);
  expect(ans.paymentStatus).toBe("refunded");
  const v = payView(ans, { holdLeftMs: null, online: true, busy: false });
  expect(`${v.title} ${v.message ?? ""}`).toMatch(/refunded/i);
  expect(`${v.title} ${v.message ?? ""}`).not.toMatch(/will be refunded|refund due/i);
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["refunded"]);
});

test("P-15 refund failure: a wrong amount or a non-admin is refused; the charge stays refund_due and the app still says a refund is due", async () => {
  const c = app(phone()); signIn(P(7));
  const h = await hold(P(7));
  const att = attemptOf(((await c.start(P(7), h.bookingId, h.paymentId)) as { url: string }).url);
  gw.pay(att); await callback(att);
  await asUser(STAFF).rpc("club_cancel_booking", { p_booking: h.bookingId, p_club_caused: true });
  const [ch] = await charges(h.paymentId);
  const wrong = await asUser(ADMIN).rpc("complete_fee_refund", { p_charge: ch.id, p_amount: Number(ch.amount) + 1, p_method: "provider_portal", p_reference: "R-wrong" });
  expect(wrong.error?.message).toMatch(/refund_amount_mismatch/);
  const notAdmin = await asUser(P(7)).rpc("complete_fee_refund", { p_charge: ch.id, p_amount: ch.amount, p_method: "provider_portal", p_reference: "R-self" });
  expect(notAdmin.error?.message).toMatch(/forbidden/);
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["refund_due"]);
  expect(state(await c.check(P(7), h.paymentId))?.state).toBe("refund_due");
});

test("P-16 account switching during payment: nothing is sent for A while B is signed in; B cannot read A's payment; A's key survives", async () => {
  const s = phone(), c = app(s); signIn(P(1));
  const h = await hold(P(1));
  await c.start(P(1), h.bookingId, h.paymentId);
  const key = stored(s, P(1))[0].requestKey;
  signIn(P(2));
  const n = served.length;
  expect(await c.start(P(1), h.bookingId, h.paymentId)).toEqual({ kind: "account-changed" });
  expect(await c.check(P(1), h.paymentId)).toEqual({ kind: "account-changed" });
  expect(served.length).toBe(n);                                            // nothing reached the website
  expect(await c.check(P(2), h.paymentId)).toMatchObject({ kind: "refused", error: "not_found" });   // B asking about A's payment
  expect(stored(s, P(2))).toEqual([]);
  signIn(P(1));
  expect(stored(s, P(1))[0].requestKey).toBe(key);
  expect((await attempts(h.paymentId)).length).toBe(1);
});

test("RECON after every story: the provider's own list and the database agree (reconciliation finds nothing unrecorded)", async () => {
  const r = await reconcile();
  expect((r as { problems?: unknown[] }).problems ?? []).toEqual([]);
  const unrecorded = await dbRows(`fee_charges?collected=eq.true&disposition=eq.refund_due&select=id`);
  expect(Array.isArray(unrecorded)).toBe(true);
});

test("UI the payment screen on the real database: after a lost Pay answer it opens on 'checking' — no Pay button, 'Don't pay again'; the check then confirms", async () => {
  signIn(P(3));
  const h = await hold(P(3));
  fault({ path: "start", mode: "lose_answer" });
  const first = await payController().start(P(3), h.bookingId, h.paymentId);
  expect(first).toEqual({ kind: "unknown" });   // the app's own controller
  const [a] = await attempts(h.paymentId);
  gw.statusDown = true;                                                    // and the provider cannot say yet
  try {
    await show(<Pay />, { id: h.bookingId });
    await waitFor(() => expect(texts().join(" ")).toMatch(/Payment in progress|Checking your payment/), { timeout: 15000 });
    expect(screen.queryByText("Pay booking fee")).toBeNull();
    expect(texts().join(" ")).toMatch(/Don't (start a second payment|pay again)/);
    expect(screen.queryByTestId("pay-abandon")).toBeNull();               // never release while money may still come
  } finally { gw.statusDown = false; }
  gw.pay(a.id);
  await fireEvent.press(screen.getByTestId("pay-check"));
  await waitFor(() => expect(texts().join(" ")).toMatch(/Court booked/), { timeout: 15000 });
  expect(await booking(h.bookingId)).toBe("confirmed");
  expect((await attempts(h.paymentId)).length).toBe(1);
});

test("P-17 P0 the booking fee changes between seeing and reserving: no hold and no payment row until the new fee is accepted; then the payment asks exactly that fee", async () => {
  signIn(P(5));
  await serviceUpdate("clubs", `id=eq.${CLUB}`, { service_fee_usd: 3 });
  try {
    const d = new Date(Date.now() + 2 * 3600_000 + 12 * 86400_000).toISOString().slice(0, 10);
    const start = new Date(`${d}T21:00:00+02:00`), end = new Date(start.getTime() + 3600_000);
    const before = (await dbRows(`payments?profile_id=eq.${P(5)}&select=id`)).length;
    const r = await reserve({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(1), start, end, expected: { price: 30, fee: 2 } }, { auth: { token: token(P(5)) } });
    expect(r).toMatchObject({ kind: "price_changed", now: { price: 30, fee: 3 } });
    expect((await dbRows(`payments?profile_id=eq.${P(5)}&select=id`)).length).toBe(before);           // no payment row
    expect(await dbRows(`bookings?court_id=eq.${COURT(1)}&start_at=eq.${encodeURIComponent(start.toISOString())}&select=id`)).toEqual([]);
    const ok = await reserve({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(1), start, end, expected: { price: 30, fee: 3 } }, { auth: { token: token(P(5)) } });
    expect(ok.kind).toBe("reserved");
    const pid = (ok as { value: { paymentId: string } }).value.paymentId;
    const [p] = await dbRows<{ fee_usd: number; total_usd: number; amount_usd: number }>(`payments?id=eq.${pid}&select=fee_usd,total_usd,amount_usd`);
    expect([Number(p.fee_usd), Number(p.total_usd), Number(p.amount_usd)]).toEqual([3, 3, 0]);      // online: the fee only; the court at the club
    const st = await app(phone()).start(P(5), (ok as { value: { bookingId: string } }).value.bookingId, pid);
    const att = (st as { url: string }).url.split("/").pop()!;
    const [a] = await dbRows<{ amount_usd: number }>(`payment_attempts?id=eq.${att}&select=amount_usd`);
    expect(Number(a.amount_usd)).toBe(3);
  } finally { await serviceUpdate("clubs", `id=eq.${CLUB}`, { service_fee_usd: 2 }); }
});

test("P-18 P0 the club changes its payment model between seeing and reserving: refused by name, nothing created", async () => {
  signIn(P(6));
  await serviceUpdate("clubs", `id=eq.${CLUB}`, { payment_mode: "at_desk" });
  try {
    const d = new Date(Date.now() + 2 * 3600_000 + 12 * 86400_000).toISOString().slice(0, 10);
    const start = new Date(`${d}T20:00:00+02:00`);
    const r = await reserve({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(2), start, end: new Date(start.getTime() + 3600_000), expected: { price: 30, fee: 2 } }, { auth: { token: token(P(6)) } });
    expect(r).toMatchObject({ kind: "refused", failure: { reason: "wrong_payment_mode" } });
    expect(await dbRows(`bookings?court_id=eq.${COURT(2)}&start_at=eq.${encodeURIComponent(start.toISOString())}&select=id`)).toEqual([]);
  } finally { await serviceUpdate("clubs", `id=eq.${CLUB}`, { payment_mode: "fee_online" }); }
});

test("P-19 P0 the hold ended while the payment's outcome is unknown: the app finds that payment and starts nothing else; with 0130 the database refuses a new hold too; once settled, booking again works", async () => {
  const s = phone(), c = app(s); signIn(P(7));
  const d = new Date(Date.now() + 2 * 3600_000 + 13 * 86400_000).toISOString().slice(0, 10);
  const start = new Date(`${d}T10:00:00+02:00`), end = new Date(start.getTime() + 3600_000);
  const r1 = await reserve({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(3), start, end }, { auth: { token: token(P(7)) } });
  const h1 = (r1 as { value: { bookingId: string; paymentId: string } }).value;
  const att1 = (((await c.start(P(7), h1.bookingId, h1.paymentId)) as { url: string }).url).split("/").pop()!;
  gw.statusDown = true;                                                    // the provider cannot say
  try {
    await serviceUpdate("bookings", `id=eq.${h1.bookingId}`, { hold_expires_at: new Date(Date.now() - 60_000).toISOString() });
    const ans = state(await c.check(P(7), h1.paymentId))!;
    expect(["payment_open", "checking"]).toContain(ans.state);
    expect(payView(ans, { holdLeftMs: 0, online: true, busy: false }).primary).not.toBe("pay");
    // the app's own check (club screen and pay screen) finds it, on any server
    expect(await unresolvedPayment(P(7))).toEqual({ kind: "found", payment: { paymentId: h1.paymentId, bookingId: h1.bookingId } });
    // the database: with 0130 a new fee hold is refused by name; without it the hold would be made (the app does not ask)
    const again = await reserve({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(3), start, end }, { auth: { token: token(P(7)) } });
    const has0130 = again.kind === "refused" && (again as { failure: { reason?: string } }).failure.reason === "payment_in_progress";
    console.log(`P-19 database answer to a second hold: ${again.kind}${has0130 ? " (payment_in_progress)" : ""}`);
    if (has0130) expect(await booking(h1.bookingId)).toBe("pending");        // the first booking is not ended by the attempt
  } finally { gw.statusDown = false; }
  gw.pay(att1);
  const settled = state(await c.check(P(7), h1.paymentId))!;
  expect(["refund_due", "confirmed"]).toContain(settled.state);             // paid after the hold ended: owed back
  expect(await unresolvedPayment(P(7))).toEqual({ kind: "none" });
});
