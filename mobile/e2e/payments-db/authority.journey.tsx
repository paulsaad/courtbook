/**
 * 8 Dec — the SERVER is the financial authorization boundary, not the phone (brief §3). Every check here runs with no
 * app-side record at all (no unverified-booking mark, no remembered payment): a fresh client, the website's own payment
 * engine (server.ts → src/lib/payments) and the database's real functions at the pinned stage. If the app's local
 * protections were removed, these still hold:
 *   SA-1 ownership: another account can neither start, read nor release this player's payment (route and RPC);
 *   SA-2 accepted quote: a reservation is recorded only at the server's current quote; a tampered price, fee, court or
 *        payment model books nothing;
 *   SA-3 amount: a provider success for another amount or currency never confirms the booking;
 *   SA-4 current payable state: a confirmed, released or expired booking cannot start a payment;
 *   SA-5 no client write: a player cannot change a booking's or payment's amount or status directly;
 *   SA-6 the club cancels the hold while the player's payment screen is open: the next Pay starts nothing;
 *   SA-7 the club cannot move a held (unpaid) booking (not_confirmed, 0099 staff moves): the hold and its payment
 *        stay exactly as accepted.
 */
import { randomUUID } from "node:crypto";
import { onlineManager } from "@tanstack/react-query";
import { jwt } from "../journeys/localSupabase";
import { dbRows, expireHolds, serviceUpdate } from "../journeys/fixtures";
import { reserve } from "../../lib/reserve";
import { reserveAsShown } from "../journeys/quoted";
import { paymentPost } from "../../lib/payments";
import { fetchQuote } from "../../lib/quote";
import { when } from "../journeys/caps";
import { verifyAndRecord } from "@/lib/payments/attempts";
import { admin, gw, startServer, stopServer } from "./server";

const CLUB = "cf000000-0000-4000-8000-0000000000cf";
const COURT = (n: number) => `cf${n}00000-0000-4000-8000-0000000000cf`;
const X = (n: number) => `ab000000-0000-4000-8000-0000000000b${n}`;
const X10 = "ab000000-0000-4000-8000-0000000000ba", X11 = "ab000000-0000-4000-8000-0000000000bb";
const STAFF = "d9000000-0000-4000-8000-0000000000d9";
const token = (id: string) => jwt({ sub: id, role: "authenticated", amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }] });
const asUser = (id: string) => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createClient } = require("@supabase/supabase-js");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token(id)}` } } });
};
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
const start = (who: string, paymentId: string) => paymentPost("/api/native/pay/start", { paymentId, requestKey: randomUUID() }, token(who));
const attemptsOf = (p: string) => dbRows<{ id: string; status: string; outcome: string | null }>(`payment_attempts?payment_id=eq.${p}&select=id,status,outcome`);
const bookingOf = async (id: string) => (await dbRows<{ status: string; fee_usd: number; price_usd: number }>(`bookings?id=eq.${id}&select=status,fee_usd,price_usd`))[0];
const paymentOf = async (id: string) => (await dbRows<{ status: string; total_usd: number }>(`payments?id=eq.${id}&select=status,total_usd`))[0];
const bodyOf = (r: unknown) => JSON.stringify((r as { body?: unknown } | null)?.body ?? r);

beforeAll(async () => {
  await startServer();
  // provider references are unique in the database: this file's fake gateway numbers its own from its own range
  // (payments 1, pilot-sim 1e6, commercial 2e6, recovery 3e6, stress 4e6 + seed × 1e4)
  (gw as unknown as { seq: number }).seq = 900_000_000;
});
afterAll(stopServer);
beforeEach(() => { onlineManager.setOnline(true); });

when("0132")("SA-1 ownership: another account cannot start, read or release this player's payment (website route and direct RPC); nothing is created", async () => {
  const h = await hold(X(1), at(26, 9, 1));
  const viaRoute = await start(X(2), h.paymentId);
  expect(bodyOf(viaRoute)).not.toMatch(/redirect/);
  const viaRpc = await asUser(X(2)).rpc("start_payment_attempt", { p_payment: h.paymentId, p_request: randomUUID() });
  expect(viaRpc.error).toBeTruthy();
  const read = await asUser(X(2)).rpc("my_booking_payment", { p_booking: h.bookingId });
  expect(read.data == null || (Array.isArray(read.data) && read.data.length === 0)).toBe(true);
  const status = await paymentPost("/api/native/pay/status", { paymentId: h.paymentId }, token(X(2)));
  expect(bodyOf(status)).not.toMatch(/awaiting_payment|payment_open|holdExpiresAt/);
  const rel = await asUser(X(2)).rpc("release_hold", { p_booking: h.bookingId });
  expect(rel.error || rel.data === null || JSON.stringify(rel.data).match(/not_found|forbidden|not_yours/)).toBeTruthy();
  expect(await attemptsOf(h.paymentId)).toEqual([]);
  expect((await bookingOf(h.bookingId)).status).toBe("pending");
});

when("0132")("SA-2 accepted quote: only the server's current quote books; a tampered price, fee, court or payment model books nothing", async () => {
  const s = at(26, 12, 2);
  const q = await fetchQuote(s.court, s.start, s.end, token(X(3)));
  if (q.kind !== "ok") throw new Error("no quote");
  const send = (quote: unknown) => reserve({ token: randomUUID(), mode: "fee_online", clubId: CLUB, courtId: s.court, start: s.start, end: s.end, quote: quote as typeof q.quote }, { auth: { token: token(X(3)) }, attempts: 1, waitMs: () => 0 });
  const tampered = [
    { ...q.quote, court_price: q.quote.court_price - 5, total: q.quote.total - 5, at_club_amount: q.quote.at_club_amount - 5 },
    { ...q.quote, platform_fee: 0, online_amount: 0, total: q.quote.court_price },
    { ...q.quote, court_id: COURT(3) },
    { ...q.quote, payment_mode: "at_desk" },
  ];
  for (const t of tampered) expect((await send(t)).kind).not.toBe("reserved");
  const live = await dbRows(`bookings?court_id=eq.${s.court}&start_at=eq.${encodeURIComponent(s.start.toISOString())}&status=in.(pending,confirmed)&select=id`);
  expect(live).toEqual([]);
  // the untampered quote books, at exactly its amounts (positive control)
  const ok = await send(q.quote);
  expect(ok.kind).toBe("reserved");
  const b = await bookingOf((ok as { value: { bookingId: string } }).value.bookingId);
  expect([Number(b.price_usd), Number(b.fee_usd)]).toEqual([q.quote.court_price, q.quote.platform_fee]);
});

when("0132")("SA-3 amount: a provider success for another amount or currency never confirms; the right amount does (control)", async () => {
  for (const [who, amount, currency] of [[X(4), 0.5, "USD"], [X(5), null, "LBP"]] as const) {
    const h = await hold(who, at(27, who === X(4) ? 9 : 12, 1));
    const fee = Number((await paymentOf(h.paymentId)).total_usd);
    const att = ((await start(who, h.paymentId)) as { body: { redirect: string } }).body.redirect.split("/").pop()!;
    const r = await admin().rpc("record_attempt_result", { p_attempt: att, p_result: "succeeded", p_provider_ref: `sa3-${randomUUID()}`, p_amount: amount ?? fee, p_currency: currency });
    expect(r.error).toBeNull();
    expect((await bookingOf(h.bookingId)).status).toBe("pending");
    expect((await paymentOf(h.paymentId)).status).not.toBe("paid");
  }
  const h = await hold(X(6), at(27, 15, 1));
  const att = ((await start(X(6), h.paymentId)) as { body: { redirect: string } }).body.redirect.split("/").pop()!;
  gw.pay(att); await verifyAndRecord(admin(), gw, att);
  expect((await bookingOf(h.bookingId)).status).toBe("confirmed");
});

when("0132")("SA-4 current payable state: a confirmed, released or expired booking cannot start a payment (route and RPC)", async () => {
  // confirmed (paid)
  const c = await hold(X(7), at(28, 9, 2));
  const att = ((await start(X(7), c.paymentId)) as { body: { redirect: string } }).body.redirect.split("/").pop()!;
  gw.pay(att); await verifyAndRecord(admin(), gw, att);
  expect((await bookingOf(c.bookingId)).status).toBe("confirmed");
  expect(bodyOf(await start(X(7), c.paymentId))).not.toMatch(/"redirect"/);
  expect((await asUser(X(7)).rpc("start_payment_attempt", { p_payment: c.paymentId, p_request: randomUUID() })).error).toBeTruthy();
  // released
  const r = await hold(X(8), at(28, 12, 2));
  expect((await asUser(X(8)).rpc("release_hold", { p_booking: r.bookingId })).error).toBeNull();
  expect(bodyOf(await start(X(8), r.paymentId))).not.toMatch(/"redirect"/);
  expect(await attemptsOf(r.paymentId)).toEqual([]);
  // expired
  const e = await hold(X(9), at(28, 15, 2));
  await serviceUpdate("bookings", `id=eq.${e.bookingId}`, { hold_expires_at: new Date(Date.now() - 60_000).toISOString() });
  expireHolds(at(28, 15, 2).court);
  expect(bodyOf(await start(X(9), e.paymentId))).not.toMatch(/"redirect"/);
  expect(await attemptsOf(e.paymentId)).toEqual([]);
});

when("0132")("SA-5 no client write: a player cannot change a booking's or payment's amount or status directly", async () => {
  const h = await dbRows<{ id: string; booking_id: string; profile_id: string }>(`payments?profile_id=eq.${X(1)}&select=id,booking_id,profile_id&limit=1`);
  const me = asUser(X(1));
  const before = [await bookingOf(h[0].booking_id), await paymentOf(h[0].id)];
  const w1 = await me.from("payments").update({ total_usd: 0, status: "paid" }).eq("id", h[0].id).select();
  const w2 = await me.from("bookings").update({ status: "confirmed", fee_usd: 0 }).eq("id", h[0].booking_id).select();
  const w3 = await me.from("payment_attempts").insert({ payment_id: h[0].id, status: "succeeded" }).select();
  for (const w of [w1, w2, w3]) expect(w.error !== null || (Array.isArray(w.data) && w.data.length === 0)).toBe(true);
  expect([await bookingOf(h[0].booking_id), await paymentOf(h[0].id)]).toEqual(before);
});

when("0132")("SA-6 the club cancels the hold while the payment screen is open: Pay then starts nothing (route and RPC)", async () => {
  const h = await hold(X10, at(26, 15, 4));
  const { error } = await asUser(STAFF).rpc("club_cancel_booking", { p_booking: h.bookingId, p_club_caused: true });
  expect(error).toBeNull();
  expect((await bookingOf(h.bookingId)).status).toBe("cancelled");
  expect(bodyOf(await start(X10, h.paymentId))).not.toMatch(/"redirect"/);
  expect((await asUser(X10).rpc("start_payment_attempt", { p_payment: h.paymentId, p_request: randomUUID() })).error).toBeTruthy();
  expect(await attemptsOf(h.paymentId)).toEqual([]);
});

when("0132")("SA-7 the club cannot move a held booking (not_confirmed): the hold and its payment stay as accepted", async () => {
  const s = at(27, 18, 4), to = at(28, 18, 4);
  const h = await hold(X11, s);
  const before = await bookingOf(h.bookingId);
  const mv = await asUser(STAFF).rpc("move_booking_priced", { p_booking: h.bookingId, p_court: to.court, p_start: to.start.toISOString(), p_end: to.end.toISOString(),
    p_expected_price: Number(before.price_usd), p_seen_court: s.court, p_seen_start: s.start.toISOString(), p_seen_end: s.end.toISOString() });
  expect(mv.error?.message).toMatch(/not_confirmed/);
  const b = await bookingOf(h.bookingId), p = await paymentOf(h.paymentId);
  expect(Math.round(Number(p.total_usd) * 100)).toBe(Math.round(Number(b.fee_usd) * 100));   // whatever happened, fee = payment
  expect(b.status).toBe("pending");
});
