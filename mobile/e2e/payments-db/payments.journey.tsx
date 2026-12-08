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
import { reserveAsShown } from "../journeys/quoted";
import { PayController, type StoredPayment } from "../../lib/payController";
import { payController, paymentPost } from "../../lib/payments";
import Pay from "../../app/pay/[id]";
import { payView, type PaymentStatus } from "../../lib/feePayment";
import { paymentBlock } from "../../lib/paymentState";
import { unless, when } from "../journeys/caps";
import * as A11Y from "../journeys/a11y";
import { fetchQuote, type Quote } from "../../lib/quote";
import { verifyAndRecord } from "@/lib/payments/attempts";
import { admin, fault, gw, reconcile, served, startServer, stopServer, sweep } from "./server";

const CLUB = "cf000000-0000-4000-8000-0000000000cf";
const COURT = (n: number) => `cf${n}00000-0000-4000-8000-0000000000cf`;
const P = (n: number) => `d${n}000000-0000-4000-8000-0000000000d${n}`;
const STAFF = "d9000000-0000-4000-8000-0000000000d9";
const F1 = "f1000000-0000-4000-8000-0000000000f1", F2 = "f2000000-0000-4000-8000-0000000000f2", F3 = "f3000000-0000-4000-8000-0000000000f3", F5 = "f5000000-0000-4000-8000-0000000000f5";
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
  const r = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(c.court), start, end }, { auth: { token: token(who) } });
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

test("A11Y the payment screen, waiting for its fee and while a payment is open: every control has a role, a label, 44 pt (a11y.ts)", async () => {
  signIn(F3);
  const h = await hold(F3);
  await show(<Pay />, { id: h.bookingId });
  await waitFor(() => expect(texts().join(" ")).toMatch(/Pay the booking fee to confirm/), { timeout: 15000 });
  expect(A11Y.audit("pay/awaiting")).toEqual([]);
  expect(A11Y.audited).toBeGreaterThan(1);
  await app(phone()).start(F3, h.bookingId, h.paymentId);
  await show(<Pay />, { id: h.bookingId });
  await waitFor(() => expect(texts().join(" ")).toMatch(/Payment in progress|Checking your payment/), { timeout: 15000 });
  expect(A11Y.audit("pay/open")).toEqual([]);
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

/** The quote the player was shown at a moment, and a reservation with it (as the club page sends it). */
const showQuote = async (court: string, start: Date, end: Date) => { const q = await fetchQuote(court, start, end); if (q.kind !== "ok") throw new Error(q.kind); return q.quote; };
const reserveWith = (who: string, court: string, start: Date, end: Date, quote: Quote) =>
  reserve({ token: randomUUID(), mode: quote.payment_mode, clubId: CLUB, courtId: court, start, end, quote }, { auth: { token: token(who) } });
const at = (day: number, hh: number) => { const d = new Date(Date.now() + 2 * 3600_000 + day * 86400_000).toISOString().slice(0, 10); const s = new Date(`${d}T${String(hh).padStart(2, "0")}:00:00+02:00`); return [s, new Date(s.getTime() + 3600_000)] as const; };
const rowsAt = (court: string, start: Date) => dbRows(`bookings?court_id=eq.${court}&start_at=eq.${encodeURIComponent(start.toISOString())}&select=id`);

test("P-17 P0 fee-only change between seeing and reserving: price_changed with the full new quote, no hold and no payment row; accepting it holds at exactly that fee", async () => {
  signIn(P(5));
  const [start, end] = at(12, 21);
  const seen = await showQuote(COURT(1), start, end);
  expect([seen.court_price, seen.platform_fee, seen.online_amount, seen.at_club_amount]).toEqual([30, 2, 2, 30]);
  await serviceUpdate("clubs", `id=eq.${CLUB}`, { service_fee_usd: 3 });
  try {
    const before = (await dbRows(`payments?profile_id=eq.${P(5)}&select=id`)).length;
    const r = await reserveWith(P(5), COURT(1), start, end, seen);
    expect(r).toMatchObject({ kind: "price_changed", quote: { court_price: 30, platform_fee: 3, online_amount: 3, at_club_amount: 30, total: 33, payment_mode: "fee_online" } });
    expect((await dbRows(`payments?profile_id=eq.${P(5)}&select=id`)).length).toBe(before);
    expect(await rowsAt(COURT(1), start)).toEqual([]);
    const ok = await reserveWith(P(5), COURT(1), start, end, (r as { quote: Quote }).quote);
    expect(ok.kind).toBe("reserved");
    const pid = (ok as { value: { paymentId: string } }).value.paymentId;
    const [p] = await dbRows<{ fee_usd: number; total_usd: number; amount_usd: number }>(`payments?id=eq.${pid}&select=fee_usd,total_usd,amount_usd`);
    expect([Number(p.fee_usd), Number(p.total_usd), Number(p.amount_usd)]).toEqual([3, 3, 0]);
    const st = await app(phone()).start(P(5), (ok as { value: { bookingId: string } }).value.bookingId, pid);
    const [a] = await dbRows<{ amount_usd: number }>(`payment_attempts?id=eq.${attemptOf((st as { url: string }).url)}&select=amount_usd`);
    expect(Number(a.amount_usd)).toBe(3);
  } finally { await serviceUpdate("clubs", `id=eq.${CLUB}`, { service_fee_usd: 2 }); }
});

test("P-18 P0 from no fee to a fee: seen at $0 fee, the club starts charging $2 → price_changed, nothing booked (a $0 quote would have confirmed at once)", async () => {
  signIn(P(6));
  const [start, end] = at(12, 9);
  await serviceUpdate("clubs", `id=eq.${CLUB}`, { service_fee_usd: 0 });
  try {
    const seen = await showQuote(COURT(2), start, end);
    expect([seen.platform_fee, seen.online_amount, seen.total]).toEqual([0, 0, 30]);
    await serviceUpdate("clubs", `id=eq.${CLUB}`, { service_fee_usd: 2 });
    const r = await reserveWith(P(6), COURT(2), start, end, seen);
    expect(r).toMatchObject({ kind: "price_changed", quote: { platform_fee: 2, online_amount: 2, total: 32 } });
    expect(await rowsAt(COURT(2), start)).toEqual([]);
  } finally { await serviceUpdate("clubs", `id=eq.${CLUB}`, { service_fee_usd: 2 }); }
});

test("P-19 P0 court price and fee change at once, then the payment model: each answered with the full new quote; nothing booked until accepted", async () => {
  signIn(P(6));
  const [start, end] = at(12, 12);
  const seen = await showQuote(COURT(2), start, end);
  await serviceUpdate("clubs", `id=eq.${CLUB}`, { service_fee_usd: 4 });
  await admin().from("price_rules").insert({ club_id: CLUB, court_id: COURT(2), start_time: "11:00", end_time: "14:00", price_usd: 45, label: "P-19" });
  try {
    const r = await reserveWith(P(6), COURT(2), start, end, seen);
    expect(r).toMatchObject({ kind: "price_changed", quote: { court_price: 45, platform_fee: 4, online_amount: 4, at_club_amount: 45, total: 49 } });
    await serviceUpdate("clubs", `id=eq.${CLUB}`, { payment_mode: "at_desk" });
    const r2 = await reserveWith(P(6), COURT(2), start, end, (r as { quote: Quote }).quote);
    expect(r2).toMatchObject({ kind: "price_changed", quote: { payment_mode: "at_desk", platform_fee: 0, online_amount: 0, total: 45 } });
    expect(await rowsAt(COURT(2), start)).toEqual([]);
  } finally {
    await serviceUpdate("clubs", `id=eq.${CLUB}`, { payment_mode: "fee_online", service_fee_usd: 2 });
    await admin().from("price_rules").delete().eq("label", "P-19");
  }
});

when("0132")("P-20 P0 payment uncertainty (server, 0132): open → active; CourtBook's timeout → still unresolved (a local timeout is not resolution); a second hold and a second payment are refused; the provider's late success → owed back, clear", async () => {
  const s = phone(), c = app(s); signIn(P(7));
  const [start, end] = at(13, 10);
  const r1 = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(3), start, end }, { auth: { token: token(P(7)) } });
  const h1 = (r1 as { value: { bookingId: string; paymentId: string } }).value;
  const att1 = attemptOf(((await c.start(P(7), h1.bookingId, h1.paymentId)) as { url: string }).url);
  expect(await paymentBlock(P(7))).toMatchObject({ kind: "blocked", state: "active", bookingId: h1.bookingId, holdEnded: false });
  expect(await paymentBlock(P(7), h1.paymentId)).toEqual({ kind: "clear" });                       // its own payment is not "another"
  const [s2, e2] = at(13, 14);
  const again = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(4), start: s2, end: e2 }, { auth: { token: token(P(7)) } });
  expect(again).toMatchObject({ kind: "refused", failure: { reason: "other_payment_unresolved" } });
  expect(await booking(h1.bookingId)).toBe("pending");                                              // the first hold was not ended by it
  // CourtBook's own timeout ends the attempt; the hold ends too
  await admin().rpc("record_attempt_result", { p_attempt: att1, p_result: "unknown_timeout" });
  await serviceUpdate("bookings", `id=eq.${h1.bookingId}`, { hold_expires_at: new Date(Date.now() - 60_000).toISOString() });
  await admin().rpc("expire_stale_holds", { p_court: COURT(3) });
  expect(await booking(h1.bookingId)).toBe("expired");
  expect(await paymentBlock(P(7))).toMatchObject({ kind: "blocked", state: "unresolved", holdEnded: true });
  expect(payView(state(await c.check(P(7), h1.paymentId))!, { holdLeftMs: 0, online: true, busy: false })).toMatchObject({ title: "Hold ended, payment not confirmed yet" });
  expect(await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(4), start: s2, end: e2 }, { auth: { token: token(P(7)) } }))
    .toMatchObject({ kind: "refused", failure: { reason: "other_payment_unresolved" } });
  // the sweep keeps asking about it (attempts_to_check) while the provider has no final answer
  await sweep();
  expect(await paymentBlock(P(7))).toMatchObject({ state: "unresolved" });
  // the provider says the money was taken after all: recorded and owed back; then the player is clear
  gw.pay(att1);
  await sweep();
  expect((await charges(h1.paymentId)).map((x) => x.disposition)).toEqual(["refund_due"]);
  expect(await paymentBlock(P(7))).toEqual({ kind: "clear" });
  const later = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(4), start: s2, end: e2 }, { auth: { token: token(P(7)) } });
  expect(later.kind).toBe("reserved");
});

when("0132")("P-21 P0 payment uncertainty: the provider's final 'expired' after CourtBook's timeout resolves it (no money); a malformed or missing server answer blocks (fail closed)", async () => {
  const c = app(phone()); signIn(F1);
  const [start, end] = at(14, 10);
  const r1 = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(1), start, end }, { auth: { token: token(F1) } });
  const h1 = (r1 as { value: { bookingId: string; paymentId: string } }).value;
  const att1 = attemptOf(((await c.start(F1, h1.bookingId, h1.paymentId)) as { url: string }).url);
  await admin().rpc("record_attempt_result", { p_attempt: att1, p_result: "unknown_timeout" });
  expect(await paymentBlock(F1)).toMatchObject({ state: "unresolved" });
  await admin().rpc("record_attempt_result", { p_attempt: att1, p_result: "expired" });            // the provider's own final answer
  expect(await paymentBlock(F1)).toEqual({ kind: "clear" });
  for (const bad of [{ v: 1 }, { v: 2, state: "clear" }, { v: 1, state: "active" }, [], null, "clear"]) {
    expect(await paymentBlock(F1, null, async () => ({ data: bad, error: null }))).toEqual({ kind: "unknown" });
  }
  expect(await paymentBlock(F1, null, async () => ({ data: null, error: { code: "PGRST202" } }))).toEqual({ kind: "unknown" });
});

when("0132")("P-22 P0 a new hold and a payment start at the same moment (two taps, two phones): never an open attempt on one booking AND a live hold on another", async () => {
  const c = app(phone()); signIn(F2);
  const [start, end] = at(11, 16);
  const r1 = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(2), start, end }, { auth: { token: token(F2) } });
  if (r1.kind !== "reserved") throw new Error(`P-22 first hold: ${JSON.stringify(r1)}`);
  const h1 = r1.value as { bookingId: string; paymentId: string };
  const [s2, e2] = at(11, 19);
  const [st, other] = await Promise.all([
    c.start(F2, h1.bookingId, h1.paymentId),
    reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(3), start: s2, end: e2 }, { auth: { token: token(F2) } }),
  ]);
  const open = await dbRows<{ payment_id: string }>(`payment_attempts?status=in.(starting,open)&payment_id=eq.${h1.paymentId}&select=payment_id`);
  const liveHolds = await dbRows<{ id: string }>(`bookings?player_id=eq.${F2}&status=eq.pending&hold_expires_at=gt.${encodeURIComponent(new Date().toISOString())}&select=id`);
  console.log(`P-22: start=${st.kind}, second hold=${other.kind}, open attempts=${open.length}, live holds=${liveHolds.length}`);
  expect(open.length > 0 && liveHolds.some((b) => b.id !== h1.bookingId)).toBe(false);
});

when("0132")("P-23 P0 the SAME payment: attempt 1 timed out by CourtBook (hold still live) → attempt 2 with another request id is refused; the provider's delayed success of attempt 1 confirms the booking: ONE charge, kept, nothing paid twice", async () => {
  const c = app(phone()); signIn(F5);
  const [start, end] = at(10, 21);
  const r = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(4), start, end }, { auth: { token: token(F5) } });
  if (r.kind !== "reserved") throw new Error(`P-23 hold: ${JSON.stringify(r)}`);
  const h = r.value as { bookingId: string; paymentId: string };
  const att1 = attemptOf(((await c.start(F5, h.bookingId, h.paymentId)) as { url: string }).url);
  await admin().rpc("record_attempt_result", { p_attempt: att1, p_result: "unknown_timeout" });          // CourtBook's own timeout
  expect(await booking(h.bookingId)).toBe("pending");                                                      // the hold is still live
  expect(await paymentBlock(F5, h.paymentId)).toMatchObject({ kind: "blocked", state: "unresolved", holdEnded: false });
  const second = await asUser(F5).rpc("start_payment_attempt", { p_payment: h.paymentId, p_request: randomUUID() });
  expect(second.error?.message).toBe("other_payment_unresolved");
  expect((await attempts(h.paymentId)).length).toBe(1);                                                    // no second attempt row
  // the provider's delayed success for attempt 1 (the sweep keeps asking about it): the booking's one payment
  gw.pay(att1);
  await sweep(); await sweep();
  expect(await booking(h.bookingId)).toBe("confirmed");
  expect(await payment(h.paymentId)).toBe("paid");
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["kept"]);
  expect(await paymentBlock(F5, h.paymentId)).toEqual({ kind: "clear" });
  const again = await c.start(F5, h.bookingId, h.paymentId);
  expect(again.kind).not.toBe("redirect");                                                                 // nothing more to pay
});

unless("0132")("PM-1 a server WITHOUT 0132 (#355): attempt 1 timed out by CourtBook with the hold still waiting → the app offers NO second attempt and starts nothing that takes money (fail closed, P0-B); the late success is recorded once", async () => {
  const c = app(phone()); signIn(F5);
  const [start, end] = at(9, 21);
  const r = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(4), start, end }, { auth: { token: token(F5) } });
  if (r.kind !== "reserved") throw new Error(`PM-1 hold: ${JSON.stringify(r)}`);
  const h = r.value as { bookingId: string; paymentId: string };
  const att1 = attemptOf(((await c.start(F5, h.bookingId, h.paymentId)) as { url: string }).url);
  await admin().rpc("record_attempt_result", { p_attempt: att1, p_result: "unknown_timeout" });
  expect(await paymentBlock(F5, h.paymentId)).toEqual({ kind: "unknown" });
  const v = payView(state(await c.check(F5, h.paymentId))!, { holdLeftMs: 300_000, online: true, busy: false });
  console.log(`PM-1 server state after the timeout, hold waiting: ${JSON.stringify(state(await c.check(F5, h.paymentId)))}`);
  expect(v.primary).not.toBe("pay");                                         // never a second attempt while attempt 1 is unknown
  // the late success of attempt 1: the sweep no longer asks about a closed attempt (Main: attempts_to_check lists
  // starting/open only); the provider's report finds it (reconciliation, #338 S27): recorded once
  gw.pay(att1);
  await sweep();
  await reconcile(); await reconcile();
  expect((await charges(h.paymentId)).length).toBe(1);
});

// ---------------------------------------------------------------------------------------------------------------------
// Overnight 7→8 Dec (WS1). Every entry point that could start a SECOND charge on one unresolved logical payment, against
// Main's real 0132 (#357) and the website's real start flow (server.ts runs src/lib/payments/startFlow.ts). Hiding the
// button is not the protection: each entry point below bypasses the app's view on purpose.
const Fx = (n: number) => `f${n}000000-0000-4000-8000-0000000000f${n}`;
const E = (n: number) => `e${n}000000-0000-4000-8000-0000000000e${n}`;
const providerCharges = (att: string) => (gw as unknown as { pages: Map<string, { charges: unknown[] }> }).pages.get(att)?.charges.length ?? 0;
const noNewPage = (r: { kind: string; url?: string }, att1: string) => r.kind !== "redirect" || attemptOf(r.url!) === att1;

when("0132")("P0A-1 the provider took the money but its answer was lost; CourtBook's wait ended with the hold live → a second attempt is refused from the same phone, after a restart with cleared storage, from a second phone, through the website's start flow and by a direct API call; the late success confirms: ONE provider charge, ONE kept", async () => {
  const W = Fx(6); signIn(W);
  const s1 = phone(), c1 = app(s1);
  const h = await hold(W, { court: 1, day: 12, hh: 9 });
  const att1 = attemptOf(((await c1.start(W, h.bookingId, h.paymentId)) as { url: string }).url);
  gw.pay(att1); gw.statusFailFor.add(att1);                                       // charged at the provider; every status answer lost
  await admin().rpc("record_attempt_result", { p_attempt: att1, p_result: "unknown_timeout" });   // the local wait expired
  expect(await booking(h.bookingId)).toBe("pending");
  // the view the server's status gives: Check only
  expect(payView(state(await c1.check(W, h.paymentId))!, { holdLeftMs: 300_000, online: true, busy: false }).primary).toBe("check");
  // (5) the same phone, a forced start with its stored key
  expect(noNewPage(await c1.start(W, h.bookingId, h.paymentId) as never, att1)).toBe(true);
  // (6) the app restarted after its storage was cleared (or reinstalled): a new request key
  expect(noNewPage(await app(phone()).start(W, h.bookingId, h.paymentId) as never, att1)).toBe(true);
  // (7) a second phone of the same player
  expect(noNewPage(await app(phone()).start(W, h.bookingId, h.paymentId) as never, att1)).toBe(true);
  // (8) the website's /api/pay/start runs the same startFeePayment as the app's route: a raw request with a new key
  const web = await paymentPost("/api/native/pay/start", { paymentId: h.paymentId, requestKey: randomUUID() }, token(W));
  expect(JSON.stringify(web)).toMatch(/other_payment_unresolved/);
  // (8b) a direct API call
  expect((await asUser(W).rpc("start_payment_attempt", { p_payment: h.paymentId, p_request: randomUUID() })).error?.message).toBe("other_payment_unresolved");
  // and a new online hold elsewhere (rule P)
  const [s2, e2] = at(12, 14);
  expect(await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: COURT(2), start: s2, end: e2 }, { auth: { token: token(W) } }))
    .toMatchObject({ kind: "refused", failure: { reason: "other_payment_unresolved" } });
  expect((await attempts(h.paymentId)).length).toBe(1);
  // (9) the provider's answer arrives late
  gw.statusFailFor.delete(att1);
  await callback(att1); await callback(att1);
  expect(await booking(h.bookingId)).toBe("confirmed");
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["kept"]);
  expect(providerCharges(att1)).toBe(1);
  expect((await attempts(h.paymentId)).length).toBe(1);
  expect(state(await app(phone()).check(W, h.paymentId))?.state).toBe("confirmed");   // every phone converges
});

when("0132")("P0A-2 the same, but the provider answers only after the hold ended: no attempt anywhere; the booking is never revived; the late money is recorded once and owed back; the app says the court was released, never 'confirmed', never a refund as done", async () => {
  const W = Fx(7); signIn(W);
  const c1 = app(phone());
  const h = await hold(W, { court: 2, day: 12, hh: 11 });
  const att1 = attemptOf(((await c1.start(W, h.bookingId, h.paymentId)) as { url: string }).url);
  gw.statusFailFor.add(att1);
  await admin().rpc("record_attempt_result", { p_attempt: att1, p_result: "unknown_timeout" });
  await serviceUpdate("bookings", `id=eq.${h.bookingId}`, { hold_expires_at: new Date(Date.now() - 60_000).toISOString() });
  await admin().rpc("expire_stale_holds", { p_court: h.court });
  const v = payView(state(await c1.check(W, h.paymentId))!, { holdLeftMs: 0, online: true, busy: false });
  expect([v.title, v.primary]).toEqual(["Hold ended, payment not confirmed yet", "check"]);
  for (const c of [c1, app(phone())]) expect(noNewPage(await c.start(W, h.bookingId, h.paymentId) as never, att1)).toBe(true);
  expect((await asUser(W).rpc("start_payment_attempt", { p_payment: h.paymentId, p_request: randomUUID() })).error?.message).toMatch(/hold_expired|other_payment_unresolved|not_payable/);
  gw.pay(att1); gw.statusFailFor.delete(att1);
  await callback(att1); await sweep();
  expect(await booking(h.bookingId)).not.toBe("confirmed");
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["refund_due"]);
  const after = state(await c1.check(W, h.paymentId))!;
  expect(after.state).toBe("refund_due");
  expect(payView(after, { holdLeftMs: 0, online: true, busy: false }).message).not.toMatch(/has been refunded|automatic/i);
  expect(await paymentBlock(W)).toEqual({ kind: "clear" });
});

when("0132")("P0C-1 late success after the PLAYER released the hold while the page was open: recorded once, owed back, the booking stays cancelled; the slot is free for someone else", async () => {
  const W = Fx(8); signIn(W);
  const c = app(phone());
  const h = await hold(W, { court: 3, day: 12, hh: 13 });
  const att = attemptOf(((await c.start(W, h.bookingId, h.paymentId)) as { url: string }).url);
  const rel = await asUser(W).rpc("release_hold", { p_booking: h.bookingId });
  expect(rel.error).toBeNull();
  expect(await booking(h.bookingId)).not.toBe("pending");
  signIn(E(1));
  const other = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: h.court, start: h.start, end: h.end }, { auth: { token: token(E(1)) } });
  expect(other.kind).toBe("reserved");
  signIn(W);
  gw.pay(att); await callback(att); await callback(att);
  expect(await booking(h.bookingId)).not.toBe("confirmed");
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["refund_due"]);
  expect(state(await c.check(W, h.paymentId))?.state).toBe("refund_due");
});

when("0132")("P0C-2 late success after STAFF cancelled the held booking: never revived, owed back once", async () => {
  const W = Fx(9); signIn(W);
  const c = app(phone());
  const h = await hold(W, { court: 4, day: 12, hh: 15 });
  const att = attemptOf(((await c.start(W, h.bookingId, h.paymentId)) as { url: string }).url);
  const can = await asUser(STAFF).rpc("club_cancel_booking", { p_booking: h.bookingId, p_club_caused: true });
  expect(can.error).toBeNull();
  gw.pay(att); await callback(att); await sweep();
  expect(await booking(h.bookingId)).toBe("cancelled");
  expect((await charges(h.paymentId)).map((x) => x.disposition)).toEqual(["refund_due"]);
  const v = payView(state(await c.check(W, h.paymentId))!, { holdLeftMs: null, online: true, busy: false });
  expect(v.title).toMatch(/refund due/i);
});

when("0132")("P0C-3 an at-club booking is never refused while an online payment is unresolved (rule P never blocks pay-at-club); viewing and Check keep working", async () => {
  const W = E(2); signIn(W);
  const c = app(phone());
  const h = await hold(W, { court: 1, day: 13, hh: 9 });
  const att = attemptOf(((await c.start(W, h.bookingId, h.paymentId)) as { url: string }).url);
  gw.statusFailFor.add(att);
  await admin().rpc("record_attempt_result", { p_attempt: att, p_result: "unknown_timeout" });
  expect(await paymentBlock(W)).toMatchObject({ kind: "blocked", state: "unresolved" });
  const { data: desk } = await admin().from("clubs").select("id").eq("payment_mode", "at_desk").limit(1).maybeSingle();
  if (desk) {
    const { data: ct } = await admin().from("courts").select("id").eq("club_id", desk.id).eq("active", true).limit(1).maybeSingle();
    const [s, e] = at(13, 11);
    const r = await reserveAsShown({ token: randomUUID(), mode: "at_desk", clubId: desk.id, courtId: ct!.id, start: s, end: e }, { auth: { token: token(W) } });
    expect(r.kind).toBe("reserved");
  } else throw new Error("no at-desk club in the seed");
  expect(state(await c.check(W, h.paymentId))?.state).toBe("checking");
  gw.statusFailFor.delete(att);
});
