/**
 * P0 price acceptance on Main's final 0130 (#350 6371def7): booking_quote / reserve_quoted. The unit level: parsing
 * fails closed, every reservation carries the accepted quote (none → nothing sent), a server without 0130 refuses (no
 * legacy fallback, nothing remembered), the full breakdown in the confirmation. Real answers: Main's contract fixtures.
 * The same against the real local database: e2e/journeys/price-acceptance.journey.tsx (stage 080c5).
 */
jest.mock("expo-crypto", () => ({ randomUUID: () => "tok-1" }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
import { supabase } from "../lib/supabase";
import { newAttempt, readAnswer, reserve } from "../lib/reserve";
import { fetchQuote, matchesShown, parseQuote, priceChangeText, quoteLines, sameQuote, type Quote } from "../lib/quote";
import FIX from "./fixtures/price-acceptance-0130.json";

const rpc = supabase.rpc as jest.Mock;
const fast = { waitMs: () => 0 };
const QS = FIX.quote as unknown as Record<"simulated" | "fee_online" | "at_desk", Quote>;
const attempt = (q: Quote | null) => newAttempt({ mode: q?.payment_mode ?? "", clubId: "club", courtId: q?.court_id ?? "c", start: new Date(q?.start_at ?? 0), end: new Date(q?.end_at ?? 0), quote: q });
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.reserve_quoted" } };
beforeEach(() => rpc.mockReset());

describe("the quote (Main's real answers)", () => {
  it("each model parses; amounts add up for its model", () => {
    for (const m of ["simulated", "fee_online", "at_desk"] as const) expect(parseQuote(QS[m])).toEqual(QS[m]);
    expect(quoteLines(QS.fee_online)).toEqual(["Court: $20.00, paid at the club", "Booking fee: $1.00, paid in the app", "Total: $21.00"]);
    expect(quoteLines(QS.at_desk)).toEqual(["Court: $20.00, paid at the club"]);
    expect(quoteLines(QS.simulated)).toEqual(["Court: $20.00", "Booking fee: $1.00", "Total: $21.00, paid in the app"]);
  });
  it.each([
    ["missing", null], ["an array", [QS.at_desk]], ["v 2", { ...QS.at_desk, v: 2 }], ["no currency", { ...QS.at_desk, currency: undefined }],
    ["amount as a string", { ...QS.at_desk, court_price: "20.00" }], ["negative", { ...QS.at_desk, court_price: -1, at_club_amount: -1, total: -1 }],
    ["three decimals", { ...QS.at_desk, court_price: 20.001 }], ["total ≠ price + fee", { ...QS.fee_online, total: 22 }],
    ["online + club ≠ total", { ...QS.fee_online, at_club_amount: 21 }], ["online amount wrong for the model", { ...QS.fee_online, online_amount: 21, at_club_amount: 0 }],
    ["unknown model", { ...QS.at_desk, payment_mode: "credit" }], ["a fee at a desk club", { ...QS.at_desk, platform_fee: 1, total: 21, at_club_amount: 21 }],
    ["bad date", { ...QS.at_desk, start_at: "soon" }],
    // WS3 (overnight 7→8 Dec)
    ["an unsupported currency", { ...QS.at_desk, currency: "LBP" }], ["a malformed court id", { ...QS.at_desk, court_id: "court-1" }],
  ])("a malformed quote (%s) is not a quote", (_n, q) => expect(parseQuote(q)).toBeNull());
  it("sameQuote compares money in cents, model and currency; matchesShown needs a known price", () => {
    expect(sameQuote(QS.fee_online, { ...QS.fee_online, court_price: 20.0 })).toBe(true);
    expect(sameQuote(QS.fee_online, { ...QS.fee_online, platform_fee: 2, online_amount: 2, total: 22 })).toBe(false);
    expect(sameQuote(QS.fee_online, { ...QS.fee_online, payment_mode: "simulated", online_amount: 21, at_club_amount: 0 })).toBe(false);
    expect(matchesShown(QS.fee_online, { price: 20, fee: 1, mode: "fee_online" })).toBe(true);
    expect(matchesShown(QS.fee_online, { price: 20, fee: 0, mode: "fee_online" })).toBe(false);
    expect(matchesShown(QS.at_desk, { price: null })).toBe(false);
    expect(matchesShown(QS.at_desk, { price: 20, mode: "fee_online" })).toBe(false);
  });
  it("fetchQuote: a server without booking_quote, or an answer that is not the quote asked for, is 'unavailable'", async () => {
    const q = QS.at_desk, s = new Date(q.start_at), e = new Date(q.end_at);
    rpc.mockResolvedValueOnce({ data: q, error: null });
    expect(await fetchQuote(q.court_id, s, e)).toEqual({ kind: "ok", quote: q });
    rpc.mockResolvedValueOnce(MISSING);
    expect(await fetchQuote(q.court_id, s, e)).toEqual({ kind: "unavailable" });
    rpc.mockResolvedValueOnce({ data: { ...q, court_id: "other" }, error: null });
    expect(await fetchQuote(q.court_id, s, e)).toEqual({ kind: "unavailable" });
    rpc.mockResolvedValueOnce({ data: { ...q, total: 99 }, error: null });
    expect(await fetchQuote(q.court_id, s, e)).toEqual({ kind: "unavailable" });
    rpc.mockRejectedValueOnce(new TypeError("Network request failed"));
    expect(await fetchQuote(q.court_id, s, e)).toMatchObject({ kind: "failed", failure: { kind: "network" } });
  });
});

describe("reserve_quoted", () => {
  it("Main's real answers: held, booked, replayed, price_changed", () => {
    const R = FIX.reserve;
    expect(readAnswer(R.held)).toMatchObject({ kind: "reserved", value: { bookingId: R.held.booking_id, paymentId: R.held.payment_id, confirmed: false, already: false, recorded: QS.simulated } });
    expect(readAnswer(R.booked_at_desk)).toMatchObject({ kind: "reserved", value: { paymentId: null, confirmed: true } });
    expect(readAnswer(R.replayed)).toMatchObject({ kind: "reserved", value: { already: true } });
    expect(readAnswer(R.price_changed)).toEqual({ kind: "price_changed", quote: R.price_changed.quote });
    expect(readAnswer({ result: "ended", booking_id: R.held.booking_id })).toEqual({ kind: "ended", bookingId: R.held.booking_id });
    for (const bad of [null, [], { result: "booked" }, { result: "booked", booking_id: "x" }, { result: "maybe", booking_id: R.held.booking_id }]) expect(readAnswer(bad)).toBeNull();
    expect(readAnswer({ result: "price_changed", quote: { court_price: 1 } })).toEqual({ kind: "unreadable_price" });
  });
  it("sends the accepted quote unchanged; the same token and quote on a retry after a lost answer", async () => {
    rpc.mockRejectedValueOnce(new TypeError("Network request failed")).mockResolvedValueOnce({ data: FIX.reserve.replayed, error: null });
    const r = await reserve(attempt(QS.simulated), fast);
    expect(r).toMatchObject({ kind: "reserved", value: { already: true } });
    expect(rpc.mock.calls.map((c) => [c[0], c[1].p_token, c[1].p_quote])).toEqual([["reserve_quoted", "tok-1", QS.simulated], ["reserve_quoted", "tok-1", QS.simulated]]);
  });
  it("no accepted quote, a malformed one, or one for another court: nothing is sent", async () => {
    expect(await reserve(attempt(null), fast)).toMatchObject({ kind: "refused", failure: { reason: "quote_required" } });
    expect(await reserve({ ...attempt(QS.at_desk), quote: { ...QS.at_desk, total: 5 } }, fast)).toMatchObject({ kind: "refused", failure: { reason: "quote_required" } });
    expect(await reserve({ ...attempt(QS.at_desk), courtId: "another" }, fast)).toMatchObject({ kind: "refused", failure: { reason: "quote_required" } });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("price_changed: final, nothing booked, the database's new quote returned; an unreadable new quote is a refusal", async () => {
    rpc.mockResolvedValueOnce({ data: FIX.reserve.price_changed, error: null });
    expect(await reserve(attempt(QS.simulated), fast)).toEqual({ kind: "price_changed", quote: FIX.reserve.price_changed.quote });
    expect(rpc).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValueOnce({ data: { result: "price_changed", quote: null }, error: null });
    expect(await reserve(attempt(QS.simulated), fast)).toMatchObject({ kind: "refused", failure: { reason: "price_changed" } });
  });
  it("a server without 0130: refused every time (no unquoted fallback, no remembered downgrade)", async () => {
    rpc.mockResolvedValueOnce(MISSING);
    expect(await reserve(attempt(QS.at_desk), fast)).toMatchObject({ kind: "refused", failure: { reason: "booking_unavailable" } });
    rpc.mockResolvedValueOnce({ data: FIX.reserve.booked_at_desk, error: null });      // the schema cache caught up
    expect(await reserve(attempt(QS.at_desk), fast)).toMatchObject({ kind: "reserved" });
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["reserve_quoted", "reserve_quoted"]);
    expect(rpc.mock.calls.some((c) => c[0] === "book_at_desk" || c[0] === "hold_slot")).toBe(false);
  });
  it("bad_quote, quote_mismatch, another payment unresolved: refused, not retried", async () => {
    for (const code of ["bad_quote", "quote_mismatch", "other_payment_unresolved"]) {
      rpc.mockReset().mockResolvedValue({ data: null, error: { code: "P0001", message: code } });
      expect(await reserve(attempt(QS.fee_online), fast)).toMatchObject({ kind: "refused", failure: { reason: code } });
      expect(rpc).toHaveBeenCalledTimes(1);
    }
  });
  it("'ended' (a replayed token whose booking has since ended) is never 'reserved'", async () => {
    rpc.mockResolvedValueOnce({ data: { result: "ended", booking_id: FIX.reserve.held.booking_id, replayed: true, status: "expired" }, error: null });
    expect(await reserve(attempt(QS.simulated), fast)).toEqual({ kind: "ended", bookingId: FIX.reserve.held.booking_id });
  });
});

describe("the confirmation: the complete breakdown, what changed, an explicit accept", () => {
  const now = (o: Partial<Quote>): Quote => ({ ...QS.fee_online, ...o });
  it("court price up", () => {
    const t = priceChangeText(QS.fee_online, now({ court_price: 30, at_club_amount: 30, total: 31 }), 60);
    expect(t.message).toContain("The court now costs $30.00 for 60 min (it was $20.00).");
    expect(t.message).toContain("Court: $30.00, paid at the club\nBooking fee: $1.00, paid in the app\nTotal: $31.00");
    expect(t.message).toContain("Nothing has been booked yet.");
    expect(t.accept).toBe("Accept $31.00 and reserve");
  });
  it("fee only", () => {
    const t = priceChangeText(QS.fee_online, now({ platform_fee: 2, online_amount: 2, total: 22 }), 60);
    expect(t.message).toContain("The booking fee is now $2.00 (it was $1.00).");
    expect(t.message).not.toContain("The court now costs");
  });
  it("from no fee to a fee (the club started charging one in the app)", () => {
    const before = { court_price: 20, platform_fee: 0, payment_mode: "fee_online" };
    const t = priceChangeText(before, now({}), 60);
    expect(t.message).toContain("There is now a booking fee of $1.00.");
    expect(t.message).toContain("Booking fee: $1.00, paid in the app");
  });
  it("court price and fee at once, and the payment model", () => {
    const t = priceChangeText(QS.at_desk, now({ court_price: 25, platform_fee: 2, online_amount: 2, at_club_amount: 25, total: 27 }), 90);
    expect(t.message).toContain("How you pay has changed: now the court is paid at the club and a booking fee in the app.");
    expect(t.message).toContain("The court now costs $25.00 for 90 min (it was $20.00).");
    expect(t.message).toContain("There is now a booking fee of $2.00.");
    expect(t.accept).toBe("Accept $27.00 and reserve");
  });
  it("a decrease is said too, and a fee that is gone", () => {
    const t = priceChangeText(QS.fee_online, now({ court_price: 15, platform_fee: 0, online_amount: 0, at_club_amount: 15, total: 15 }), 60);
    expect(t.message).toContain("(it was $20.00)");
    expect(t.message).toContain("There is no longer a booking fee (it was $1.00).");
  });
});
