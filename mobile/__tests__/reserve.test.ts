jest.mock("expo-crypto", () => ({ randomUUID: () => "tok-1" }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
import { supabase } from "../lib/supabase";
import { CALL_TIMEOUT_MS, findByToken, newAttempt, reserve } from "../lib/reserve";
import type { Quote } from "../lib/quote";

const rpc = supabase.rpc as jest.Mock;
const Q = (mode: string, fee = mode === "at_desk" ? 0 : 1): Quote => ({ v: 1, court_id: "c0000000-0000-4000-8000-00000000c0c0", start_at: "2026-11-14T16:30:00+00:00", end_at: "2026-11-14T18:00:00+00:00",
  payment_mode: mode as Quote["payment_mode"], currency: "USD", court_price: 20, platform_fee: fee,
  online_amount: mode === "simulated" ? 20 + fee : mode === "fee_online" ? fee : 0, at_club_amount: mode === "simulated" ? 0 : 20, total: 20 + fee });
let lastQ: Quote = Q("simulated");
const attempt = (mode: string) => (lastQ = Q(mode), 0) ||
  newAttempt({ mode, clubId: "club", courtId: "c0000000-0000-4000-8000-00000000c0c0", start: new Date("2026-11-14T16:30:00Z"), end: new Date("2026-11-14T18:00:00Z"), quote: Q(mode) });
const B = (n: number) => `b${n}000000-0000-4000-8000-000000000000`.slice(0, 36);
const P_ = (n: number) => `a${n}000000-0000-4000-8000-000000000000`.slice(0, 36);
const ans = (result: string, booking: string, payment: string | null = null, extra: object = {}) => {
  const data: Record<string, unknown> = { result, booking_id: booking, payment_id: payment, hold_expires_at: payment ? "t" : null, replayed: false, status: result === "held" ? "pending" : "confirmed" };
  // the quote of the attempt being sent, read when the answer is read (unless the test gives its own)
  if (!("quote" in extra)) Object.defineProperty(data, "quote", { get: () => lastQ, enumerable: true });
  return { data: Object.assign(data, extra), error: null };
};
const now = { waitMs: () => 0 };

beforeEach(() => rpc.mockReset());

describe("reserve", () => {
  it("sends one token on every retry, and returns the booking the first call made", async () => {
    rpc
      .mockRejectedValueOnce(new TypeError("Network request failed")) // response lost after the server committed
      .mockResolvedValueOnce(ans("held", B(1), P_(1), { replayed: true }));
    const r = await reserve(attempt("simulated"), now);
    expect(r).toEqual({ kind: "reserved", value: { bookingId: B(1), paymentId: P_(1), holdExpiresAt: "t", already: true, confirmed: false, recorded: Q("simulated") } });
    expect(rpc).toHaveBeenCalledTimes(2);
    const tokens = rpc.mock.calls.map((c) => c[1].p_token);
    expect(tokens).toEqual(["tok-1", "tok-1"]);
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["reserve_quoted", "reserve_quoted"]);
    expect(rpc.mock.calls[1][1].p_quote).toEqual(Q("simulated"));        // the same accepted quote on the retry
  });

  it("every model goes through reserve_quoted with its quote; 'booked' is confirmed", async () => {
    rpc.mockResolvedValueOnce(ans("booked", B(2)));
    const r = await reserve(attempt("at_desk"), now);
    expect(rpc.mock.calls[0][0]).toBe("reserve_quoted");
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_token: "tok-1", p_court: "c0000000-0000-4000-8000-00000000c0c0", p_quote: Q("at_desk") });
    expect(r).toMatchObject({ kind: "reserved", value: { bookingId: B(2), confirmed: true, already: false } });
  });

  it("'booked' at a fee_online club ($0 fee) is confirmed; 'held' waits for its payment; a 'held' without a payment is not an answer", async () => {
    rpc.mockResolvedValueOnce(ans("booked", B(3)));
    expect(await reserve(attempt("fee_online"), now)).toMatchObject({ kind: "reserved", value: { bookingId: B(3), paymentId: null, confirmed: true } });
    rpc.mockResolvedValueOnce(ans("held", B(4), P_(4)));
    expect(await reserve(attempt("fee_online"), now)).toMatchObject({ kind: "reserved", value: { bookingId: B(4), paymentId: P_(4), confirmed: false } });
    rpc.mockReset().mockResolvedValue(ans("held", B(5), null));
    expect(await reserve(attempt("fee_online"), now)).toMatchObject({ kind: "uncertain" });
  });

  it("does not retry a refusal; it is final", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "slot_taken", code: "P0001" } });
    const r = await reserve(attempt("simulated"), now);
    expect(r).toMatchObject({ kind: "refused", failure: { kind: "refused", reason: "slot_taken" } });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("says 'uncertain', never 'failed', when the network never comes back", async () => {
    rpc.mockRejectedValue(new TypeError("Network request failed"));
    const r = await reserve(attempt("simulated"), now);
    expect(r).toMatchObject({ kind: "uncertain", failure: { kind: "network" } });
    expect(rpc).toHaveBeenCalledTimes(3);
  });
});

describe("reserve — answers that are not a refusal", () => {
  it("retries a gateway error with the same token; it may have committed", async () => {
    rpc
      .mockResolvedValueOnce({ data: null, error: { message: "Bad Gateway", code: "" } })
      .mockResolvedValueOnce(ans("booked", B(3), null, { replayed: true }));
    const r = await reserve(attempt("at_desk"), now);
    expect(r).toMatchObject({ kind: "reserved", value: { bookingId: B(3), already: true } });
    expect(rpc.mock.calls.map((c) => c[1].p_token)).toEqual(["tok-1", "tok-1"]);
  });

  it("gives up waiting after the time limit and treats it as no answer, not a failure", async () => {
    jest.useFakeTimers();
    try {
      // a request that hangs until it is aborted, as supabase-js reports an abort
      rpc.mockImplementation(() => {
        let signal: AbortSignal | undefined;
        const p = new Promise((resolve) => {
          const wait = () => (signal ? signal.addEventListener("abort", () => resolve({ data: null, error: { message: "AbortError: Aborted", code: "" } })) : setTimeout(wait, 0));
          wait();
        });
        return Object.assign(p, { abortSignal: (s: AbortSignal) => { signal = s; return p; } });
      });
      const pending = reserve(attempt("at_desk"), { attempts: 1, waitMs: () => 0 });
      await jest.advanceTimersByTimeAsync(CALL_TIMEOUT_MS + 10);
      expect(await pending).toMatchObject({ kind: "uncertain", failure: { kind: "network" } });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("findByToken (M1: my_booking_by_token, CONTRACT-080 §1)", () => {
  const A = { userId: "u-a", token: "jwt-a" };
  /** rpc answers once with a builder whose setHeader records the token, then resolves (or rejects) with `result`. */
  const answer = (result: unknown) => {
    const setHeader = jest.fn(() => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result)));
    rpc.mockReturnValueOnce({ setHeader });
    return setHeader;
  };
  it("finds the booking the token made", async () => {
    answer({ data: [{ id: "00000000-0000-4000-8000-0000000000b9", status: "confirmed", player_id: "u-a" }], error: null });
    expect(await findByToken("tok-1", A)).toEqual({ kind: "found", bookingId: "00000000-0000-4000-8000-0000000000b9", status: "confirmed" });
    expect(rpc).toHaveBeenCalledWith("my_booking_by_token", { p_token: "tok-1" });
  });
  it("review of #197 (round 4): the read is the owner's own — its token, never the shared session; the answer's owner is checked", async () => {
    const h = answer({ data: [], error: null });
    await findByToken("tok-1", A);
    expect(h).toHaveBeenCalledWith("Authorization", "Bearer jwt-a");
    answer({ data: [{ id: "b9", status: "confirmed", player_id: "u-b" }], error: null });
    expect(await findByToken("tok-1", A)).toEqual({ kind: "unreachable" });   // another account's row: never "found", never "absent"
  });
  it("'absent' only when the database answered", async () => {
    answer({ data: [], error: null });
    expect(await findByToken("t", A)).toEqual({ kind: "absent" });
    answer({ data: null, error: { message: "TypeError: Network request failed", code: "" } });
    expect(await findByToken("t", A)).toEqual({ kind: "unreachable" });
    answer(new TypeError("Network request failed"));
    expect(await findByToken("t", A)).toEqual({ kind: "unreachable" });
    answer({ data: null, error: { message: "JWT expired", code: "PGRST301" } });
    expect(await findByToken("t", A)).toEqual({ kind: "unreachable", auth: true }); // never "absent"
    answer({ data: null, error: { message: "Could not find the function public.my_booking_by_token", code: "PGRST202" } });
    expect(await findByToken("t", A)).toEqual({ kind: "unreachable" });   // a database before 0125: never "absent"
  });
});

describe("a rejected session (review correction, 2026-11-14)", () => {
  it("on the first call is final: the database never ran it", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "JWT expired", code: "PGRST301" } });
    const r = await reserve(attempt("at_desk"), { waitMs: () => 0 });
    expect(r.kind).toBe("refused");
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("on a retry after no answer proves nothing: uncertain, same token, not retried further", async () => {
    rpc
      .mockResolvedValueOnce({ data: null, error: { message: "TypeError: Network request failed", code: "" } })
      .mockResolvedValueOnce({ data: null, error: { message: "JWT expired", code: "PGRST301" } });
    const r = await reserve(attempt("at_desk"), { waitMs: () => 0 });
    expect(r.kind).toBe("uncertain");
    if (r.kind === "uncertain") expect(r.failure.kind).toBe("auth");
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(new Set(rpc.mock.calls.map((c) => c[1].p_token)).size).toBe(1);
  });
});

describe("review of #197 (3 Dec): every call, retries included, carries the reserving account's token", () => {
  test("each call sets Authorization to that token, not the stored session's", async () => {
    const headers: string[] = [];
    rpc.mockImplementation(() => {
      const b = {
        setHeader: (n: string, v: string) => { headers.push(`${n}: ${v}`); return b; },
        then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "fetch failed" } }).then(ok),
      };
      return b;
    });
    const a = newAttempt({ mode: "at_desk", clubId: "c", courtId: "c0000000-0000-4000-8000-00000000c0c0", start: new Date("2030-01-01T10:00:00Z"), end: new Date("2030-01-01T11:00:00Z"), quote: { ...Q("at_desk"), court_id: "c0000000-0000-4000-8000-00000000c0c0", start_at: "2030-01-01T10:00:00Z", end_at: "2030-01-01T11:00:00Z" } });
    await reserve(a, { attempts: 3, waitMs: () => 0, auth: { token: "jwt-A" } });
    expect(headers).toEqual(["Authorization: Bearer jwt-A", "Authorization: Bearer jwt-A", "Authorization: Bearer jwt-A"]);
  });
});

describe("uncertainty is never undone by a later refusal (review of #353, item 1)", () => {
  const lost = () => Promise.reject(new TypeError("Network request failed"));
  it.each([
    ["the function missing on the retry (PGRST202)", { data: null, error: { code: "PGRST202", message: "Could not find the function public.reserve_quoted" } }],
    ["a named refusal on the retry (slot_taken: the original call may hold it)", { data: null, error: { code: "P0001", message: "slot_taken" } }],
    ["bad_quote on the retry", { data: null, error: { code: "P0001", message: "bad_quote" } }],
    ["price_changed on the retry", { data: { result: "price_changed", quote: { ...Q("at_desk"), court_price: 30, at_club_amount: 30, total: 30 } }, error: null }],
  ])("a lost first answer, then %s: uncertain (the token is reconciled), never 'refused'", async (_n, second) => {
    rpc.mockImplementationOnce(lost).mockResolvedValueOnce(second);
    const r = await reserve(attempt("at_desk"), now);
    expect(r.kind).toBe("uncertain");
    expect(rpc.mock.calls.map((c) => c[1].p_token)).toEqual(["tok-1", "tok-1"]);
    expect(rpc).toHaveBeenCalledTimes(2);                                    // a definitive answer ends the retries
  });
  it("the same refusal on the FIRST call is final: nothing was sent before it", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "x" } });
    expect(await reserve(attempt("at_desk"), now)).toMatchObject({ kind: "refused", failure: { reason: "booking_unavailable" } });
  });
  it("a lost first answer, then the replay of the committed booking: reserved (already)", async () => {
    rpc.mockImplementationOnce(lost).mockResolvedValueOnce(ans("booked", B(7), null, { replayed: true }));
    expect(await reserve(attempt("at_desk"), now)).toMatchObject({ kind: "reserved", value: { bookingId: B(7), already: true } });
  });
});

describe("a success is verified by the amounts it was recorded at (review of #353, item 2)", () => {
  it.each([
    ["no quote", { quote: undefined }], ["a malformed quote", { quote: { court_price: 20 } }],
    ["amounts other than the accepted ones", { quote: { ...Q("simulated"), court_price: 25, total: 26, online_amount: 26 } }],
  ])("a 'held' answer with %s is not continued to payment: asked again with the same token", async (_n, extra) => {
    rpc.mockResolvedValueOnce(ans("held", B(8), P_(8), extra)).mockResolvedValueOnce(ans("held", B(8), P_(8), { replayed: true }));
    const r = await reserve(attempt("simulated"), now);
    expect(r).toMatchObject({ kind: "reserved", value: { bookingId: B(8), paymentId: P_(8), recorded: Q("simulated") } });
    expect(rpc.mock.calls.map((c) => c[1].p_token)).toEqual(["tok-1", "tok-1"]);
  });
  it("never verified (every answer unreadable): uncertain, so the booking is recovered by its token, not trusted", async () => {
    rpc.mockResolvedValue(ans("held", B(9), P_(9), { quote: null }));
    expect(await reserve(attempt("simulated"), now)).toMatchObject({ kind: "uncertain" });
    expect(rpc).toHaveBeenCalledTimes(3);
  });
  it("a lost answer, then an unverifiable success, then a refusal: still uncertain", async () => {
    rpc.mockImplementationOnce(() => Promise.reject(new TypeError("Network request failed")))
      .mockResolvedValueOnce(ans("held", B(9), P_(9), { quote: "?" }))
      .mockResolvedValueOnce({ data: null, error: { code: "P0001", message: "slot_taken" } });
    expect(await reserve(attempt("simulated"), now)).toMatchObject({ kind: "uncertain" });
  });
  it("a $0 fee at a fee_online club replayed without a payment row reads back as pay-at-club: the same money, accepted", async () => {
    const zero = { ...Q("fee_online", 0) };
    rpc.mockResolvedValueOnce(ans("booked", B(6), null, { replayed: true, quote: { ...zero, payment_mode: "at_desk" } }));
    const a = newAttempt({ mode: "fee_online", clubId: "club", courtId: "c0000000-0000-4000-8000-00000000c0c0", start: new Date("2026-11-14T16:30:00Z"), end: new Date("2026-11-14T18:00:00Z"), quote: zero });
    expect(await reserve(a, now)).toMatchObject({ kind: "reserved", value: { bookingId: B(6), confirmed: true } });
  });
});
