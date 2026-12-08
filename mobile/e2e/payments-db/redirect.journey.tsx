/**
 * WS1 (8 Dec): an unacceptable payment page address never ends a possibly chargeable attempt. The server asked the
 * provider to start a session; whatever address came back, the attempt stays unresolved until the provider's own
 * answer (status check, callback or reconciliation) decides it. Run through the app's real controller and the
 * website's real start route, on the real database.
 *   RD-1 the provider hands back http://… (the server's own check refuses it): payment_uncertain, not final; the app
 *        keeps its key, opens nothing, offers no new payment; the provider's late success confirms the live hold.
 *   RD-2 the provider hands back https:// on a host this build does not authorise (the server passes it today): the
 *        app opens nothing (unsafe-page), keeps its key; a second tap returns the SAME attempt; the late success
 *        confirms.
 *   RD-3 as RD-2 but the hold ends before the money arrives: never confirmed; the charge is owed back, once.
 */
import { randomUUID } from "node:crypto";
import { onlineManager } from "@tanstack/react-query";
import { jwt } from "../journeys/localSupabase";
import { dbRows, expireHolds, serviceUpdate } from "../journeys/fixtures";
import { reserveAsShown } from "../journeys/quoted";
import { PayController } from "../../lib/payController";
import { paymentPost } from "../../lib/payments";
import { payView, type PaymentStatus } from "../../lib/feePayment";
import { when } from "../journeys/caps";
import { verifyAndRecord } from "@/lib/payments/attempts";
import { admin, gw, startServer, stopServer, sweep } from "./server";

const CLUB = "cf000000-0000-4000-8000-0000000000cf";
const COURT = (n: number) => `cf${n}00000-0000-4000-8000-0000000000cf`;
const R = (n: number) => `ac000000-0000-4000-8000-0000000000c${n}`;
const token = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const at = (day: number, hh: number, court: number) => {
  const d = new Date(Date.now() + 2 * 3600_000 + day * 86400_000).toISOString().slice(0, 10);
  const start = new Date(`${d}T${String(hh).padStart(2, "0")}:00:00+02:00`);
  return { court: COURT(court), start, end: new Date(start.getTime() + 3600_000) };
};
async function hold(who: string, s: ReturnType<typeof at>) {
  const r = await reserveAsShown({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: s.court, start: s.start, end: s.end }, { auth: { token: token(who) } });
  if (r.kind !== "reserved") throw new Error(`hold: ${JSON.stringify(r)}`);
  return { bookingId: r.value.bookingId, paymentId: r.value.paymentId! };
}
function phone(who: string) {
  const store = new Map<string, string>();
  return new PayController({
    storage: { getItem: async (k) => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); }, removeItem: async (k) => { store.delete(k); } },
    post: paymentPost, session: async () => ({ userId: who, token: token(who) }), newKey: () => randomUUID(),
    isOnline: () => onlineManager.isOnline(), now: () => Date.now(),
  });
}
const attempts = (p: string) => dbRows<{ id: string; status: string; end_reason: string | null; provider_final_at: string | null }>(`payment_attempts?payment_id=eq.${p}&select=id,status,end_reason,provider_final_at&order=attempt_no`);
const bookingOf = async (id: string) => (await dbRows<{ status: string }>(`bookings?id=eq.${id}&select=status`))[0]?.status;
const charges = (p: string) => dbRows<{ disposition: string }>(`fee_charges?payment_id=eq.${p}&select=disposition`);
const stateOf = (a: unknown) => ((a as { kind: string }).kind === "status" ? (a as { status: PaymentStatus }).status : null);
/** The fake gateway hands back https on a host that is not authorised (what a compromised or misconfigured session would). */
function offHostOnce() {
  const g = gw as unknown as { startAttempt: (i: { attemptId: string }) => Promise<{ kind: string; url: string; session: string }> };
  const real = g.startAttempt.bind(gw);
  g.startAttempt = async (i) => { g.startAttempt = real; const r = await real(i); return { ...r, url: `https://gateway.example.evil.test/pay/${i.attemptId}` }; };
}

beforeAll(async () => {
  await startServer();
  (gw as unknown as { seq: number }).seq = 800_000_000;   // this file's own provider-reference range
});
afterAll(stopServer);
beforeEach(() => { onlineManager.setOnline(true); });

/**
 * The unauthorised page is refused by the WEBSITE (Main #374 A2: the server's host contract answers payment_uncertain,
 * not final, and never hands the page over) or, on a server without that contract, by the APP (unsafe-page). Either
 * way the attempt stays open and nothing is opened; what follows is asserted the same for both.
 */
const pageRefused = (r: unknown) => {
  const x = r as { kind?: string; error?: string; final?: boolean };
  return x?.kind === "unsafe-page" || (x?.kind === "refused" && x.error === "payment_uncertain" && x.final === false);
};

when("0132")("RD-1 the provider hands back an http page: payment_uncertain (not final), nothing opened, key kept, no second attempt; the late success confirms", async () => {
  const h = await hold(R(1), at(29, 9, 3));
  const app = phone(R(1));
  (gw as unknown as { nextStart: string[] }).nextStart.push("unsafe_url");
  const first = await app.start(R(1), h.bookingId, h.paymentId);
  expect(first).toMatchObject({ kind: "refused", error: "payment_uncertain", final: false });
  const [a] = await attempts(h.paymentId);
  expect(a).toBeTruthy();
  expect(a.provider_final_at).toBeNull();                                // not decided: the provider has not answered
  const again = await app.start(R(1), h.bookingId, h.paymentId);        // a second tap: never a second attempt
  expect((again as { kind: string }).kind).not.toBe("redirect");
  expect((await attempts(h.paymentId)).length).toBe(1);
  const st = stateOf(await app.check(R(1), h.paymentId));
  if (st) expect(payView(st, { holdLeftMs: 300_000, online: true, busy: false }).primary).not.toBe("pay");
  gw.pay(a.id); await verifyAndRecord(admin(), gw, a.id);
  expect(await bookingOf(h.bookingId)).toBe("confirmed");
  expect(await charges(h.paymentId)).toHaveLength(1);
});

when("0132")("RD-2 the provider hands back https on an unauthorised host: the app opens nothing and keeps its key; the next tap returns the SAME attempt; the late success confirms", async () => {
  const h = await hold(R(2), at(29, 12, 3));
  const app = phone(R(2));
  offHostOnce();
  const first = await app.start(R(2), h.bookingId, h.paymentId);
  expect(pageRefused(first)).toBe(true);
  const [a] = await attempts(h.paymentId);
  expect(a.provider_final_at).toBeNull();
  const second = await app.start(R(2), h.bookingId, h.paymentId);       // the stored session page is the same unsafe one
  expect((second as { kind: string }).kind).not.toBe("redirect");
  expect((await attempts(h.paymentId)).length).toBe(1);
  gw.pay(a.id); await sweep();
  expect(await bookingOf(h.bookingId)).toBe("confirmed");
  expect(await charges(h.paymentId)).toHaveLength(1);
});

when("0132")("RD-3 the same, but the hold ends before the money arrives: never confirmed; the charge is recorded once and owed back", async () => {
  const h = await hold(R(3), at(29, 15, 3));
  const app = phone(R(3));
  offHostOnce();
  expect(pageRefused(await app.start(R(3), h.bookingId, h.paymentId))).toBe(true);
  const [a] = await attempts(h.paymentId);
  gw.pay(a.id);
  await serviceUpdate("bookings", `id=eq.${h.bookingId}`, { hold_expires_at: new Date(Date.now() - 60_000).toISOString() });
  expireHolds(at(29, 15, 3).court);
  await sweep(); await sweep();
  expect(await bookingOf(h.bookingId)).not.toBe("confirmed");
  const c = await charges(h.paymentId);
  expect(c).toHaveLength(1);
  expect(c[0].disposition).toBe("refund_due");
});
