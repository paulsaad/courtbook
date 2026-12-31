import { beforeEach, describe, expect, it, vi } from "vitest";

/** The website's reservation call (review of PR #34): every path sends the attempt's token, so a retry after a lost
 *  answer returns the same booking instead of taking a second one. The database side is tested through the API
 *  (supabase/tests/api/journey.mjs, BF13–BF15). */
const rpc = vi.fn();
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
const { reserve } = await import("./reserve");

const base = { clubId: "club", courtId: "court", start: new Date("2026-12-01T08:00:00Z"), end: new Date("2026-12-01T09:00:00Z"), token: "tok-1" };
beforeEach(() => rpc.mockReset());

describe("reserve (website)", () => {
  it.each(["simulated", "fee_online", null])("hold_slot gets the token (mode %s)", async (mode) => {
    rpc.mockResolvedValue({ data: [{ booking_id: "b1", payment_id: "p1" }], error: null });
    await reserve({ ...base, mode });
    expect(rpc).toHaveBeenCalledWith("hold_slot", expect.objectContaining({ p_token: "tok-1" }));
  });
  it("book_at_desk gets the token", async () => {
    rpc.mockResolvedValue({ data: [{ booking_id: "b1" }], error: null });
    await reserve({ ...base, mode: "at_desk" });
    expect(rpc).toHaveBeenCalledWith("book_at_desk", expect.objectContaining({ p_token: "tok-1" }));
  });
  it("the same token on a retry", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } }).mockResolvedValueOnce({ data: [{ booking_id: "b1", payment_id: "p1" }], error: null });
    expect((await reserve({ ...base, mode: "fee_online" })).ok).toBe(false);
    expect(await reserve({ ...base, mode: "fee_online" })).toEqual({ ok: true, value: { bookingId: "b1", href: "/pay/b1" } });
    expect(rpc.mock.calls.map((c) => c[1].p_token)).toEqual(["tok-1", "tok-1"]);
  });
  it("a hold with no payment ($0 fee, confirmed) goes to the booking, not to payment", async () => {
    rpc.mockResolvedValue({ data: [{ booking_id: "b2", payment_id: null }], error: null });
    expect(await reserve({ ...base, mode: "fee_online" })).toEqual({ ok: true, value: { bookingId: "b2", href: "/bookings/b2?new=1" } });
  });
});

/** 0130 price acceptance (P0, 7 Dec): the quote shown is the quote sent; a changed price books nothing and comes back
 *  as a new quote; a database without 0130 fails closed unless the rollback flag is set. */
describe("reserveQuoted / loadQuote (0130)", async () => {
  const { reserveQuoted, loadQuote, asQuote, priceChangedText, BOOKING_UPDATING } = await import("./reserve");
  const quote = { v: 1 as const, court_id: "court", start_at: "2026-12-01T08:00:00+00:00", end_at: "2026-12-01T09:00:00+00:00",
    payment_mode: "simulated" as const, currency: "USD", court_price: 20, platform_fee: 1, online_amount: 21, at_club_amount: 0, total: 21 };
  const higher = { ...quote, court_price: 40, online_amount: 41, total: 41 };
  const q = { ...base, quote };
  it("sends the quote object exactly as shown, with the token", async () => {
    rpc.mockResolvedValue({ data: { result: "held", booking_id: "b1", payment_id: "p1", status: "pending", quote }, error: null });
    expect(await reserveQuoted(q)).toEqual({ ok: true, value: { bookingId: "b1", href: "/pay/b1" } });
    expect(rpc).toHaveBeenCalledWith("reserve_quoted", { p_court: "court", p_start: base.start.toISOString(), p_end: base.end.toISOString(), p_token: "tok-1", p_quote: quote });
    expect(rpc.mock.calls[0][1].p_quote).toBe(quote);   // the same object: nothing recomputed or edited
  });
  it("booked (pay at the club, or a $0 fee) goes to the booking", async () => {
    rpc.mockResolvedValue({ data: { result: "booked", booking_id: "b2", payment_id: null, status: "confirmed" }, error: null });
    expect(await reserveQuoted(q)).toEqual({ ok: true, value: { bookingId: "b2", href: "/bookings/b2?new=1" } });
  });
  it("a replay of a hold that has since ended goes to the booking, not to payment", async () => {
    rpc.mockResolvedValue({ data: { result: "ended", booking_id: "b3", payment_id: "p3", status: "expired", replayed: true }, error: null });
    expect(await reserveQuoted(q)).toEqual({ ok: true, value: { bookingId: "b3", href: "/bookings/b3?new=1" } });
  });
  it("price_changed: nothing booked, the new quote comes back for the player to accept", async () => {
    rpc.mockResolvedValue({ data: { result: "price_changed", quote: higher }, error: null });
    expect(await reserveQuoted(q)).toEqual({ ok: false, priceChanged: higher });
    expect(priceChangedText(quote, higher)).toBe("The price changed to $41.00 (it was $21.00). Nothing was booked. Check the new price and tap Reserve to accept it.");
  });
  it("a price_changed answer without a readable quote is an error, never a booking", async () => {
    rpc.mockResolvedValue({ data: { result: "price_changed", quote: { total: "41" } }, error: null });
    expect(await reserveQuoted(q)).toMatchObject({ ok: false, message: "Could not load the price." });
  });
  it("a database without 0130 (PGRST202): fails closed, no unquoted booking", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.reserve_quoted" } });
    expect(await reserveQuoted(q)).toEqual({ ok: false, message: BOOKING_UPDATING, code: "quoted_booking_unavailable" });
    expect(rpc).toHaveBeenCalledTimes(1);
    rpc.mockReset(); rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.booking_quote" } });
    expect(await loadQuote({ clubId: "club", courtId: "court", start: base.start, end: base.end })).toEqual({ ok: false, message: BOOKING_UPDATING });
  });
  it("only with NEXT_PUBLIC_UNQUOTED_BOOKING=1 does it fall back to the pre-0130 call", async () => {
    vi.stubEnv("NEXT_PUBLIC_UNQUOTED_BOOKING", "1");
    try {
      rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "missing" } }).mockResolvedValueOnce({ data: [{ booking_id: "b1", payment_id: "p1" }], error: null });
      expect(await reserveQuoted(q)).toEqual({ ok: true, value: { bookingId: "b1", href: "/pay/b1" } });
      expect(rpc.mock.calls[1][0]).toBe("hold_slot");
    } finally { vi.unstubAllEnvs(); }
  });
  it("asQuote refuses anything that is not a complete quote", () => {
    expect(asQuote(quote)).toBe(quote);
    for (const bad of [null, [], "x", { ...quote, v: 2 }, { ...quote, total: "21" }, { ...quote, court_price: -1 }, { ...quote, payment_mode: "cash" },
      Object.fromEntries(Object.entries(quote).filter(([k]) => k !== "total")), { ...quote, online_amount: Number.NaN }]) expect(asQuote(bad)).toBeNull();
  });
});
