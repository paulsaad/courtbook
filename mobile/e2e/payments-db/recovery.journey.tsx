/**
 * WS2 (overnight 7→8 Dec): reservation recovery under concurrency and reconnection, on the REAL local database (Main's
 * #357 at stage 080i8) through the app's own code: lib/reserve.ts reserve() and findByToken() (what the reservation
 * store calls), lib/payController.ts (the payment screen's controller, one per phone), lib/feePayment.ts afterReserve()
 * and payView() (where the app navigates and what it offers). Two phones of one player are two independently signed
 * tokens (separate sessions) and two separate secure storages; "at the same time" is Promise.all against the database,
 * never mocked functions called one after the other. Time is moved deterministically on the server's own rows (the
 * hold's deadline), not by waiting. The store's own state machine (persistence, epochs, owner binding) is covered by
 * __tests__/pendingReservation.test.ts and reservation.test.tsx; here the question is what the database and the app's
 * real calls make of it.
 *
 * Invariants checked after each story, from the database itself: at most one booking per request token; never two
 * attempts unresolved on one payment; no payment action from a booking that is not pending and verified.
 */
import { randomUUID } from "node:crypto";
import { onlineManager } from "@tanstack/react-query";
import { jwt, realFetch, signIn, supabase } from "../journeys/localSupabase";
import { dbRows, serviceUpdate } from "../journeys/fixtures";
import { findByToken, reserve, type ReserveResult } from "../../lib/reserve";
import { fetchQuote, type Quote } from "../../lib/quote";
import { PayController } from "../../lib/payController";
import { paymentPost } from "../../lib/payments";
import { afterReserve, payView, type PaymentStatus } from "../../lib/feePayment";
import { when } from "../journeys/caps";
import { paymentBlock } from "../../lib/paymentState";
import { payGate } from "../../lib/payGate";
import { fetchMyBooking, fetchMyPayment } from "../../lib/myBookings";
import { admin, fault, gw, startServer, stopServer, sweep } from "./server";
import { verifyAndRecord } from "@/lib/payments/attempts";

const CLUB = "cf000000-0000-4000-8000-0000000000cf";
const COURT = (n: number) => `cf${n}00000-0000-4000-8000-0000000000cf`;
const E = (n: number) => `e${n}000000-0000-4000-8000-0000000000e${n}`;
const A = (n: number) => `aa000000-0000-4000-8000-0000000000a${n}`;
/** A client for one session's token (what that phone's supabase-js sends). */
const as = (token: string) => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createClient } = require("@supabase/supabase-js");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
};
const env = (globalThis as unknown as { __journeyEnv: Record<string, string> }).__journeyEnv;
/** One phone's session: its own signed token (a separate session id), as after signing in on that phone. */
const session = (id: string) => ({ userId: id, token: jwt({ sub: id, role: "authenticated", session_id: randomUUID(), amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] }) });
type Phone = ReturnType<typeof session> & { ctl: PayController };
function phone(id: string): Phone {
  const s = session(id), store = new Map<string, string>();
  const ctl = new PayController({
    storage: { getItem: async (k) => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); }, removeItem: async (k) => { store.delete(k); } },
    post: paymentPost, session: async () => ({ userId: s.userId, token: s.token }), newKey: () => randomUUID(),
    isOnline: () => onlineManager.isOnline(), now: () => Date.now(),
  });
  return { ...s, ctl };
}
const slot = (day: number, hh: number, court: number) => {
  const d = new Date(Date.now() + 2 * 3600_000 + day * 86400_000).toISOString().slice(0, 10);
  const start = new Date(`${d}T${String(hh).padStart(2, "0")}:00:00+02:00`);
  return { court: COURT(court), start, end: new Date(start.getTime() + 3600_000) };
};
async function quoteFor(s: ReturnType<typeof slot>): Promise<Quote> {
  const q = await fetchQuote(s.court, s.start, s.end);
  if (q.kind !== "ok") throw new Error(`quote ${q.kind}`);
  return q.quote;
}
const send = (p: Phone, s: ReturnType<typeof slot>, q: Quote, tok: string) =>
  reserve({ token: tok, mode: "fee_online", clubId: CLUB, courtId: s.court, start: s.start, end: s.end, quote: q }, { auth: { token: p.token }, attempts: 1, waitMs: () => 0 });
const expectOf = (s: ReturnType<typeof slot>, q: Quote) => ({ clubId: CLUB, courtId: s.court, start: s.start.toISOString(), end: s.end.toISOString(), quote: q });
const proxyFault = (f: Record<string, unknown>) => realFetch(`${env.API_URL}/__fault`, { method: "POST", body: JSON.stringify(f) });
const byToken = (tok: string) => dbRows<{ id: string; status: string }>(`bookings?client_token=eq.${tok}&select=id,status`);
const attempts = (pay: string) => dbRows<{ id: string; status: string; provider_final_at: string | null }>(`payment_attempts?payment_id=eq.${pay}&select=id,status,provider_final_at`);
const paymentOf = async (booking: string) => (await dbRows<{ id: string }>(`payments?booking_id=eq.${booking}&select=id`))[0]?.id;
const live = (s: ReturnType<typeof slot>) => dbRows<{ id: string }>(`bookings?court_id=eq.${s.court}&start_at=eq.${encodeURIComponent(s.start.toISOString())}&status=in.(pending,confirmed)&select=id`);
const statusOf = (a: unknown) => ((a as { kind: string }).kind === "status" ? (a as { status: PaymentStatus }).status : null);
const endHold = async (booking: string, court: string) => {
  await serviceUpdate("bookings", `id=eq.${booking}`, { hold_expires_at: new Date(Date.now() - 1000).toISOString() });
  await admin().rpc("expire_stale_holds", { p_court: court });
};
/** Where the app goes from a recovery answer, and whether that can reach a payment. */
const route = (status: string) => afterReserve(status);
async function invariants(tok: string) {
  expect((await byToken(tok)).length).toBeLessThanOrEqual(1);
  const b = (await byToken(tok))[0];
  if (b) {
    const pay = await paymentOf(b.id);
    if (pay) expect((await attempts(pay)).filter((a) => a.provider_final_at === null).length).toBeLessThanOrEqual(1);
  }
}

beforeAll(async () => {
  await startServer();
  // provider references are unique in the database; each file's fake gateway numbers its own from a separate range
  // (payments.journey from 1, pilot-sim 1 000 000, commercial 2 000 000)
  (gw as unknown as { seq: number }).seq = 3_000_000;
});
afterAll(stopServer);
beforeEach(() => { onlineManager.setOnline(true); });
afterEach(() => signIn(null));

describe("two phones of one player", () => {
  when("0132")("R1 both phones recover the same request token at the same moment: the same booking, found twice, made once", async () => {
    const s = slot(21, 9, 1), a = phone(E(3)), b = phone(E(3)), tok = randomUUID();
    signIn(E(3));
    const q = await quoteFor(s);
    await proxyFault({ match: "rpc/reserve_quoted", mode: "lose_response", count: 1 });
    expect((await send(a, s, q, tok)).kind).not.toBe("reserved");          // committed, answer lost
    const [ra, rb] = await Promise.all([findByToken(tok, a, expectOf(s, q)), findByToken(tok, b, expectOf(s, q))]);
    expect(ra).toMatchObject({ kind: "found", status: "pending" });
    expect(rb).toEqual(ra);
    expect(await live(s)).toHaveLength(1);
    await invariants(tok);
  });

  when("0132")("R2 one phone recovers while the other retries the reservation with the same token: no second booking; both name the same one", async () => {
    const s = slot(21, 11, 1), a = phone(E(4)), b = phone(E(4)), tok = randomUUID();
    signIn(E(4));
    const q = await quoteFor(s);
    await proxyFault({ match: "rpc/reserve_quoted", mode: "lose_response", count: 1 });
    await send(a, s, q, tok);
    const [found, retried] = await Promise.all([findByToken(tok, a, expectOf(s, q)), send(b, s, q, tok)]);
    expect(found).toMatchObject({ kind: "found" });
    expect(retried).toMatchObject({ kind: "reserved", value: { already: true } });
    expect((retried as Extract<ReserveResult, { kind: "reserved" }>).value.bookingId).toBe((found as { bookingId: string }).bookingId);
    expect(await live(s)).toHaveLength(1);
    await invariants(tok);
  });

  when("0132")("R3 both phones open the held booking and tap Pay at the same moment: one attempt, one page; the other phone is sent to the same page or told a payment is in progress", async () => {
    const s = slot(21, 13, 2), a = phone(E(5)), b = phone(E(5)), tok = randomUUID();
    signIn(E(5));
    const q = await quoteFor(s);
    const r = await send(a, s, q, tok);
    if (r.kind !== "reserved") throw new Error(JSON.stringify(r));
    const { bookingId, paymentId } = r.value as { bookingId: string; paymentId: string };
    const [pa, pb] = await Promise.all([a.ctl.start(E(5), bookingId, paymentId), b.ctl.start(E(5), bookingId, paymentId)]);
    const pages = [pa, pb].filter((x) => x.kind === "redirect").map((x) => (x as { url: string }).url);
    expect(new Set(pages).size).toBeLessThanOrEqual(1);
    expect((await attempts(paymentId)).length).toBe(1);
    await invariants(tok);
  });

  when("0132")("R4 one phone releases the hold while the other recovers the lost reservation: the recovery finds a released booking and never routes to payment", async () => {
    const s = slot(21, 15, 2), a = phone(E(6)), b = phone(E(6)), tok = randomUUID();
    signIn(E(6));
    const q = await quoteFor(s);
    await proxyFault({ match: "rpc/reserve_quoted", mode: "lose_response", count: 1 });
    await send(a, s, q, tok);
    const id = (await byToken(tok))[0].id;
    const [rel, found] = await Promise.all([
      as(b.token).rpc("release_hold", { p_booking: id }),
      findByToken(tok, a, expectOf(s, q)),
    ]);
    expect(rel.error).toBeNull();
    const after = await findByToken(tok, a, expectOf(s, q));
    expect(after).toMatchObject({ kind: "found", bookingId: id });
    expect((after as { status: string }).status).not.toBe("pending");
    expect(route((after as { status: string }).status)).not.toBe("pay");
    expect(["found"]).toContain(found.kind);
    await invariants(tok);
  });

  when("0132")("R5 one phone pays while the other still shows the old 'Pay' screen: the stale phone's Pay does not start a second attempt; both converge on 'confirmed'", async () => {
    const s = slot(21, 17, 3), a = phone(E(7)), b = phone(E(7)), tok = randomUUID();
    signIn(E(7));
    const q = await quoteFor(s);
    const r = await send(a, s, q, tok);
    const { bookingId, paymentId } = (r as Extract<ReserveResult, { kind: "reserved" }>).value as { bookingId: string; paymentId: string };
    const stale = statusOf(await b.ctl.check(E(7), paymentId))!;            // b reads "awaiting payment" now
    expect(payView(stale, { holdLeftMs: 300_000, online: true, busy: false }).primary).toBe("pay");
    const page = await a.ctl.start(E(7), bookingId, paymentId);
    const att = (page as { url: string }).url.split("/").pop()!;
    const fromStale = await b.ctl.start(E(7), bookingId, paymentId);        // b's Pay, from the stale screen
    if (fromStale.kind === "redirect") expect(attemptIdOf(fromStale)).toBe(att);   // at most the SAME page again
    expect((await attempts(paymentId)).length).toBe(1);                     // the same attempt, never a second
    gw.pay(att); await verifyAndRecord(admin(), gw, att);
    const [ca, cb] = await Promise.all([a.ctl.check(E(7), paymentId), b.ctl.check(E(7), paymentId)]);
    expect([statusOf(ca)?.state, statusOf(cb)?.state]).toEqual(["confirmed", "confirmed"]);
    await invariants(tok);
  });

  when("0132")("R6 one phone gets the success, the other a network error on the same token: the second recovers the same booking (never a second one)", async () => {
    const s = slot(22, 9, 3), a = phone(E(8)), b = phone(E(8)), tok = randomUUID();
    signIn(E(8));
    const q = await quoteFor(s);
    await proxyFault({ match: "rpc/reserve_quoted", mode: "no_connection", count: 1 });
    const [ra, rb] = await Promise.all([send(a, s, q, tok), send(b, s, q, tok)]);
    const kinds = [ra.kind, rb.kind].sort();
    expect(kinds).toContain("reserved");
    const rec = await findByToken(tok, b, expectOf(s, q));
    expect(rec).toMatchObject({ kind: "found" });
    expect(await live(s)).toHaveLength(1);
    await invariants(tok);
  });

  when("0132")("R7 both phones ask for reconciliation of a paid attempt at the same moment: one charge, one confirmation, both phones agree", async () => {
    const s = slot(22, 11, 4), a = phone(E(9)), b = phone(E(9)), tok = randomUUID();
    signIn(E(9));
    const q = await quoteFor(s);
    const r = await send(a, s, q, tok);
    const { bookingId, paymentId } = (r as Extract<ReserveResult, { kind: "reserved" }>).value as { bookingId: string; paymentId: string };
    const att = ((await a.ctl.start(E(9), bookingId, paymentId)) as { url: string }).url.split("/").pop()!;
    gw.pay(att);                                                           // paid; no callback yet
    const [ca, cb] = await Promise.all([a.ctl.check(E(9), paymentId), b.ctl.check(E(9), paymentId), sweep()]);
    // while two checks and the sweep record the same success, a read may still see the page open; never a wrong state
    // the server's first answers may be inconsistent under this race (Main's status read: a booking read before the
    // success with attempts read after it -> "awaiting_payment"; reported on #357). What the APP offers from them must
    // never be Pay: payView treats "awaiting payment" with a succeeded attempt as Check.
    const seen = [ca, cb].map((x) => (x as { kind: string }).kind === "status" ? statusOf(x)!.state : `(${(x as { kind: string }).kind})`);
    console.log(`R7 first reads: ${JSON.stringify(seen)}`);
    for (const x of [ca, cb]) if ((x as { kind: string }).kind === "status") expect(payView(statusOf(x)!, { holdLeftMs: 300_000, online: true, busy: false }).primary).not.toBe("pay");
    const final = [statusOf(await a.ctl.check(E(9), paymentId))?.state, statusOf(await b.ctl.check(E(9), paymentId))?.state];
    expect(final).toEqual(["confirmed", "confirmed"]);
    expect((await dbRows(`fee_charges?payment_id=eq.${paymentId}&select=id`))).toHaveLength(1);
    await invariants(tok);
  });

  when("0132")("R8 the player signs out on one phone during recovery; another account on that phone never sees the booking; the other phone still recovers it", async () => {
    const s = slot(22, 13, 4), a = phone(A(1)), b = phone(A(1)), stranger = phone(A(2)), tok = randomUUID();
    signIn(A(1));
    const q = await quoteFor(s);
    await proxyFault({ match: "rpc/reserve_quoted", mode: "lose_response", count: 1 });
    await send(a, s, q, tok);
    // phone a now signed in as another player: its lookup for the same token is that player's, and finds nothing of E3
    expect(await findByToken(tok, stranger, expectOf(s, q))).toEqual({ kind: "absent" });
    // a forged session for E3 with a wrong signature: unreachable, never "absent" (never "not booked")
    const forged = { userId: A(1), token: a.token.slice(0, -4) + "AAAA" };
    expect((await findByToken(tok, forged, expectOf(s, q))).kind).toBe("unreachable");
    expect(await findByToken(tok, b, expectOf(s, q))).toMatchObject({ kind: "found", status: "pending" });
    await invariants(tok);
  });
});

describe("reconnecting after the hold has expired (time moved on the server's own rows)", () => {
  when("0132")("X1 connection lost BEFORE the reservation reached the server: nothing exists; after the hold time nothing is found; the app never says booked", async () => {
    const s = slot(22, 15, 1), a = phone(A(3)), tok = randomUUID();
    signIn(A(3));
    const q = await quoteFor(s);
    await proxyFault({ match: "rpc/reserve_quoted", mode: "no_connection", count: 1 });
    const r = await reserve({ token: tok, mode: "fee_online", clubId: CLUB, courtId: s.court, start: s.start, end: s.end, quote: q }, { auth: { token: a.token }, attempts: 1, waitMs: () => 0 });
    expect(r.kind).not.toBe("reserved");
    expect(await findByToken(tok, a, expectOf(s, q))).toEqual({ kind: "absent" });
    expect(await byToken(tok)).toEqual([]);
  });

  when("0132")("X2 committed, answer lost, and the hold ends before the phone reconnects: recovered as 'expired', routed to the booking (never payment); the payment screen offers no Pay", async () => {
    const s = slot(22, 17, 1), a = phone(A(4)), tok = randomUUID();
    signIn(A(4));
    const q = await quoteFor(s);
    await proxyFault({ match: "rpc/reserve_quoted", mode: "lose_response", count: 1 });
    await send(a, s, q, tok);
    const id = (await byToken(tok))[0].id;
    await endHold(id, s.court);
    const rec = await findByToken(tok, a, expectOf(s, q));
    expect(rec).toMatchObject({ kind: "found", bookingId: id, status: "expired" });
    expect(route("expired")).toBe("booking");
    const pay = await paymentOf(id);
    const v = payView(statusOf(await a.ctl.check(A(4), pay))!, { holdLeftMs: 0, online: true, busy: false });
    expect(v.primary).not.toBe("pay");
    expect((await a.ctl.start(A(4), id, pay)).kind).not.toBe("redirect");
    expect(await attempts(pay)).toEqual([]);
  });

  when("0132")("X3 seconds before the hold ends the phone reconnects and pays: allowed (the hold is live); seconds after: refused by the server, no attempt, no page", async () => {
    const s = slot(22, 19, 2), a = phone(A(5)), tok = randomUUID();
    signIn(A(5));
    const q = await quoteFor(s);
    const r = await send(a, s, q, tok);
    const { bookingId, paymentId } = (r as Extract<ReserveResult, { kind: "reserved" }>).value as { bookingId: string; paymentId: string };
    await serviceUpdate("bookings", `id=eq.${bookingId}`, { hold_expires_at: new Date(Date.now() + 20_000).toISOString() });
    expect((await a.ctl.start(A(5), bookingId, paymentId)).kind).toBe("redirect");
    // the other side of the edge: a second hold, its deadline just passed while cached data still said "pending"
    const s2 = slot(22, 19, 3), tok2 = randomUUID();
    const att1 = (await attempts(paymentId))[0].id;
    gw.decline(att1); await verifyAndRecord(admin(), gw, att1);            // resolve the first story's attempt
    const q2 = await quoteFor(s2);
    const r2 = await send(a, s2, q2, tok2);
    if (r2.kind !== "reserved") throw new Error(JSON.stringify(r2));
    const v2 = r2.value as { bookingId: string; paymentId: string };
    const cached = statusOf(await a.ctl.check(A(5), v2.paymentId))!;        // what the phone cached: payable
    expect(cached.state).toBe("awaiting_payment");
    await serviceUpdate("bookings", `id=eq.${v2.bookingId}`, { hold_expires_at: new Date(Date.now() - 1000).toISOString() });
    const late = await a.ctl.start(A(5), v2.bookingId, v2.paymentId);       // Pay tapped from the cached screen
    expect(late.kind).not.toBe("redirect");
    expect(await attempts(v2.paymentId)).toEqual([]);
    const fresh = statusOf(await a.ctl.check(A(5), v2.paymentId))!;
    expect(payView(fresh, { holdLeftMs: 0, online: true, busy: false }).primary).not.toBe("pay");
  });

  when("0132")("X4 connection lost DURING payment initiation (the start's answer lost), then the hold ends: no second page; the server's state reads the attempt; nothing is called paid", async () => {
    const s = slot(23, 9, 4), a = phone(A(6)), tok = randomUUID();
    signIn(A(6));
    const q = await quoteFor(s);
    const r = await send(a, s, q, tok);
    const { bookingId, paymentId } = (r as Extract<ReserveResult, { kind: "reserved" }>).value as { bookingId: string; paymentId: string };
    fault({ path: "start", mode: "lose_answer" });
    const first = await a.ctl.start(A(6), bookingId, paymentId);
    expect(first.kind).not.toBe("redirect");
    expect((await attempts(paymentId)).length).toBe(1);                     // the server acted
    await endHold(bookingId, s.court);
    const again = await a.ctl.start(A(6), bookingId, paymentId);            // reconnect, tap again
    expect((await attempts(paymentId)).length).toBe(1);
    const st = statusOf(await a.ctl.check(A(6), paymentId))!;
    expect(["checking", "hold_expired", "payment_open"]).toContain(st.state);
    expect(st.state).not.toBe("confirmed");
    if (again.kind === "redirect") expect(attemptIdOf(again)).toBe((await attempts(paymentId))[0].id);
  });

  when("0132")("X5 connection lost DURING reconciliation (the provider's status API down), the hold ends, then the provider says paid: owed back once, never confirmed", async () => {
    const s = slot(23, 11, 4), a = phone(A(7)), tok = randomUUID();
    signIn(A(7));
    const q = await quoteFor(s);
    const r = await send(a, s, q, tok);
    const { bookingId, paymentId } = (r as Extract<ReserveResult, { kind: "reserved" }>).value as { bookingId: string; paymentId: string };
    const att = ((await a.ctl.start(A(7), bookingId, paymentId)) as { url: string }).url.split("/").pop()!;
    gw.pay(att); gw.statusDown = true;
    await sweep();
    expect(statusOf(await a.ctl.check(A(7), paymentId))?.state).not.toBe("confirmed");
    await endHold(bookingId, s.court);
    gw.statusDown = false;
    await sweep(); await sweep();
    expect((await dbRows<{ status: string }>(`bookings?id=eq.${bookingId}&select=status`))[0].status).not.toBe("confirmed");
    expect((await dbRows<{ disposition: string }>(`fee_charges?payment_id=eq.${paymentId}&select=disposition`)).map((c) => c.disposition)).toEqual(["refund_due"]);
    expect(statusOf(await a.ctl.check(A(7), paymentId))?.state).toBe("refund_due");
  });
});

function attemptIdOf(r: unknown) { return ((r as { url?: string }).url ?? "").split("/").pop() ?? null; }
void supabase;

describe("WS1/WS2 (8 Dec): what the phone forgets, the server still knows", () => {
  when("0132")("R9 the app's storage is cleared (or reinstalled) during a payment: the fresh install reopens the SAME attempt, the server blocks a second fee hold, and nothing is started twice", async () => {
    const s = slot(23, 13, 2), s2 = slot(23, 15, 2), a = phone(A(8)), tok = randomUUID();
    signIn(A(8));
    const q = await quoteFor(s);
    const r = await send(a, s, q, tok);
    const { bookingId, paymentId } = (r as Extract<ReserveResult, { kind: "reserved" }>).value as { bookingId: string; paymentId: string };
    const att = attemptIdOf(await a.ctl.start(A(8), bookingId, paymentId))!;
    const fresh = phone(A(8));                                               // new session, EMPTY secure storage
    const seen = statusOf(await fresh.ctl.check(A(8), paymentId))!;
    expect(seen.state).toBe("payment_open");
    expect(payView(seen, { holdLeftMs: 300_000, online: true, busy: false }).primary).toBe("continue");   // never a new Pay
    const again = await fresh.ctl.start(A(8), bookingId, paymentId);
    if (again.kind === "redirect") expect(attemptIdOf(again)).toBe(att);
    expect((await attempts(paymentId)).length).toBe(1);
    // the app's own check for another fee (my_payment_state), with nothing remembered on the phone: not clear
    expect((await paymentBlock(A(8))).kind).not.toBe("clear");
    // and the server refuses the second fee hold itself (rule P), whatever the app does
    const q2 = await quoteFor(s2);
    expect(await send(fresh, s2, q2, randomUUID())).toMatchObject({ kind: "refused", failure: { reason: "other_payment_unresolved" } });
    expect(await live(s2)).toHaveLength(0);
    await invariants(tok);
  });

  when("0132")("R10 a recovered booking that differs from what was accepted is refused payment by the payment screen's own gate, on the real rows (any route)", async () => {
    const s = slot(23, 17, 2), a = phone(A(9)), tok = randomUUID();
    signIn(A(9));
    const q = await quoteFor(s);
    const r = await send(a, s, q, tok);
    const { bookingId } = (r as Extract<ReserveResult, { kind: "reserved" }>).value as { bookingId: string };
    const rpcAs = (fn: string) => (args: Record<string, string>) => as(a.token).rpc(fn, args);
    const b = (await fetchMyBooking(rpcAs("my_booking"), A(9), bookingId))!;
    const p = (await fetchMyPayment(rpcAs("my_booking_payment"), A(9), bookingId))!;
    // as recorded by recovery: what was accepted. The real booking matches it: open.
    expect(payGate(b, p, { kind: "read", mark: { v: 1, bookingId, at: Date.now(), expect: expectOf(s, q) } })).toEqual({ ok: true, clearMark: true });
    // accepted on another court (or at another price): the same real booking is refused payment
    expect(payGate(b, p, { kind: "read", mark: { v: 1, bookingId, at: Date.now(), expect: { ...expectOf(s, q), courtId: COURT(1) } } })).toEqual({ ok: false, reason: "not-verified" });
    expect(payGate(b, p, { kind: "read", mark: { v: 1, bookingId, at: Date.now(), expect: expectOf(s, { ...q, court_price: q.court_price + 5 }) } })).toEqual({ ok: false, reason: "not-verified" });
    // the real fee and its payment agree, in cents (the server creates them equal)
    expect(Math.round((p.total_usd ?? -1) * 100)).toBe(Math.round((b.fee_usd ?? -2) * 100));
    await invariants(tok);
  });
});
