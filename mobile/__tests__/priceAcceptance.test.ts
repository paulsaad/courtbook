/**
 * P0 price acceptance (7 Dec): the price the player accepted travels with the reservation and is checked by the
 * database inside the reservation transaction (proposal 0130); a refusal names the price now in force and nothing is
 * booked. Older servers (no parameter): the price is read again just before sending, and an unreadable price books
 * nothing. The same on the real local database: e2e/journeys/price-acceptance.journey.tsx.
 */
jest.mock("expo-crypto", () => ({ randomUUID: () => "tok-1" }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
import { supabase } from "../lib/supabase";
import { __resetPriceParam, newAttempt, priceChangedFrom, reserve } from "../lib/reserve";
import { priceChangeText } from "../lib/priceChange";

const rpc = supabase.rpc as jest.Mock;
const from = supabase.from as jest.Mock;
const fast = { waitMs: () => 0 };
const attempt = (mode: string, expected?: { price: number; fee: number | null }) =>
  newAttempt({ mode, clubId: "club", courtId: "court", start: new Date("2030-01-14T16:00:00Z"), end: new Date("2030-01-14T17:00:00Z"), ...(expected ? { expected } : {}) });
const changed = (price: number, fee: number) => ({ data: null, error: { code: "P0001", message: "price_changed", details: JSON.stringify({ price, fee, total_online: fee }) } });
const MISSING = { data: null, error: { code: "PGRST202", message: "Could not find the function public.book_at_desk(p_court, p_end, p_expected_price, p_start, p_token)" } };
beforeEach(() => { rpc.mockReset(); from.mockReset(); __resetPriceParam(); });

describe("the expected price goes with the reservation", () => {
  it("pay at the club: book_at_desk gets p_expected_price; a hold gets the price and the fee", async () => {
    rpc.mockResolvedValue({ data: [{ booking_id: "b1", already: false }], error: null });
    await reserve(attempt("at_desk", { price: 25, fee: null }), fast);
    expect(rpc.mock.calls[0]).toEqual(["book_at_desk", expect.objectContaining({ p_expected_price: 25, p_token: "tok-1" })]);
    expect(rpc.mock.calls[0][1]).not.toHaveProperty("p_expected_fee");
    rpc.mockResolvedValue({ data: [{ booking_id: "b2", payment_id: "p2", hold_expires_at: "t", already: false }], error: null });
    await reserve(attempt("fee_online", { price: 25, fee: 2 }), fast);
    expect(rpc.mock.calls[1]).toEqual(["hold_slot", expect.objectContaining({ p_expected_price: 25, p_expected_fee: 2 })]);
  });
  it("a lost answer: the retry sends the same token AND the same accepted price (the database returns the booking made)", async () => {
    rpc.mockRejectedValueOnce(new TypeError("Network request failed")).mockResolvedValueOnce({ data: [{ booking_id: "b1", already: true }], error: null });
    const r = await reserve(attempt("at_desk", { price: 25, fee: null }), fast);
    expect(r).toMatchObject({ kind: "reserved", value: { bookingId: "b1", already: true } });
    expect(rpc.mock.calls.map((c) => [c[1].p_token, c[1].p_expected_price])).toEqual([["tok-1", 25], ["tok-1", 25]]);
  });
});

describe("the database refuses: price_changed", () => {
  it.each([["increase", 40, 0], ["decrease", 20, 0]])("%s: nothing booked, the new price named, no retry", async (_n, price, fee) => {
    rpc.mockResolvedValueOnce(changed(price, fee));
    const r = await reserve(attempt("at_desk", { price: 25, fee: null }), fast);
    expect(r).toEqual({ kind: "price_changed", now: { price, fee }, checkedBy: "database" });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("a fee change on a hold is named too", async () => {
    rpc.mockResolvedValueOnce(changed(25, 3));
    expect(await reserve(attempt("fee_online", { price: 25, fee: 2 }), fast)).toEqual({ kind: "price_changed", now: { price: 25, fee: 3 }, checkedBy: "database" });
  });
  it("a refusal whose detail cannot be read is not taken as a price (never guessed)", () => {
    expect(priceChangedFrom({ message: "price_changed", details: "not json" })).toBeNull();
    expect(priceChangedFrom({ message: "price_changed", details: JSON.stringify({ price: "abc" }) })).toBeNull();
    expect(priceChangedFrom({ message: "slot_taken" })).toBeNull();
  });
});

describe("an older server (no expected-price parameter)", () => {
  const club = (fee: number | null, ok = true) => from.mockImplementation(() => { const c = { select: () => c, eq: () => c, single: async () => (ok ? { data: { service_fee_usd: fee }, error: null } : { data: null, error: { message: "x" } }) }; return c; });
  it("the price read again matches: booked without the parameter, which is not sent again", async () => {
    rpc.mockImplementation(async (fn: string, a: Record<string, unknown>) => fn === "quote_price" ? { data: 25, error: null } : "p_expected_price" in a ? MISSING : { data: [{ booking_id: "b1", already: false }], error: null });
    expect(await reserve(attempt("at_desk", { price: 25, fee: null }), fast)).toMatchObject({ kind: "reserved" });
    rpc.mockClear();
    await reserve(attempt("at_desk", { price: 25, fee: null }), fast);
    expect(rpc.mock.calls.every((c) => !("p_expected_price" in c[1]))).toBe(true);
  });
  it("EVERY later reservation is re-checked once the server is known to lack the parameter (found on the local database, PA-2)", async () => {
    let price = 25;
    rpc.mockImplementation(async (fn: string, a: Record<string, unknown>) => fn === "quote_price" ? { data: price, error: null } : "p_expected_price" in a ? MISSING : { data: [{ booking_id: "b1", already: false }], error: null });
    expect(await reserve(attempt("at_desk", { price: 25, fee: null }), fast)).toMatchObject({ kind: "reserved" });
    price = 18;                                                           // the club lowers it before the next reservation
    rpc.mockClear();
    expect(await reserve(attempt("at_desk", { price: 25, fee: null }), fast)).toEqual({ kind: "price_changed", now: { price: 18, fee: null }, checkedBy: "quote" });
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["quote_price"]);  // nothing sent to book_at_desk
  });
  it("the price read again differs: price_changed (by quote), nothing sent", async () => {
    rpc.mockImplementation(async (fn: string, a: Record<string, unknown>) => fn === "quote_price" ? { data: 40, error: null } : "p_expected_price" in a ? MISSING : { data: [{ booking_id: "bX" }], error: null });
    expect(await reserve(attempt("at_desk", { price: 25, fee: null }), fast)).toEqual({ kind: "price_changed", now: { price: 40, fee: null }, checkedBy: "quote" });
    expect(rpc.mock.calls.filter((c) => c[0] === "book_at_desk" && !("p_expected_price" in c[1]))).toEqual([]);
  });
  it("a hold whose fee changed: price_changed (by quote)", async () => {
    club(3);
    rpc.mockImplementation(async (fn: string, a: Record<string, unknown>) => fn === "quote_price" ? { data: 25, error: null } : "p_expected_price" in a ? MISSING : { data: [{ booking_id: "bX" }], error: null });
    expect(await reserve(attempt("fee_online", { price: 25, fee: 2 }), fast)).toEqual({ kind: "price_changed", now: { price: 25, fee: 3 }, checkedBy: "quote" });
  });
  it("the price cannot be read again: nothing booked (refused price_unchecked)", async () => {
    rpc.mockImplementation(async (fn: string, a: Record<string, unknown>) => fn === "quote_price" ? { data: null, error: { message: "timeout" } } : "p_expected_price" in a ? MISSING : { data: [{ booking_id: "bX" }], error: null });
    expect(await reserve(attempt("at_desk", { price: 25, fee: null }), fast)).toMatchObject({ kind: "refused", failure: { reason: "price_unchecked" } });
    expect(rpc.mock.calls.filter((c) => c[0] === "book_at_desk")).toHaveLength(1);    // only the refused first call
  });
});

describe("what the player is asked", () => {
  it("increase and decrease name both amounts and say nothing is booked", () => {
    expect(priceChangeText({ price: 25, minutes: 60 }, { price: 40, fee: null })).toEqual({ title: "The price has changed", message: "The court now costs $40 for 60 min (it was $25). Nothing has been booked yet.", accept: "Book at $40" });
    expect(priceChangeText({ price: 25, minutes: 90 }, { price: 20, fee: null }).message).toMatch(/\$20 for 90 min \(it was \$25\)/);
  });
  it("a fee change is said, with cents", () => {
    expect(priceChangeText({ price: 25, fee: 2, minutes: 60 }, { price: 25, fee: 2.5 }).message).toBe("The booking fee is now $2.50 (it was $2). Nothing has been booked yet.");
  });
});
