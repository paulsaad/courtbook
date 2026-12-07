jest.mock("expo-crypto", () => ({ randomUUID: () => "tok-1" }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
import { supabase } from "../lib/supabase";
import { CALL_TIMEOUT_MS, findByToken, newAttempt, reserve } from "../lib/reserve";
import type { Quote } from "../lib/quote";

const rpc = supabase.rpc as jest.Mock;
const Q = (mode: string, fee = mode === "at_desk" ? 0 : 1): Quote => ({ v: 1, court_id: "court", start_at: "2026-11-14T16:30:00+00:00", end_at: "2026-11-14T18:00:00+00:00",
  payment_mode: mode as Quote["payment_mode"], currency: "USD", court_price: 20, platform_fee: fee,
  online_amount: mode === "simulated" ? 20 + fee : mode === "fee_online" ? fee : 0, at_club_amount: mode === "simulated" ? 0 : 20, total: 20 + fee });
const attempt = (mode: string) =>
  newAttempt({ mode, clubId: "club", courtId: "court", start: new Date("2026-11-14T16:30:00Z"), end: new Date("2026-11-14T18:00:00Z"), quote: Q(mode) });
const B = (n: number) => `b${n}000000-0000-4000-8000-000000000000`.slice(0, 36);
const P_ = (n: number) => `a${n}000000-0000-4000-8000-000000000000`.slice(0, 36);
const ans = (result: string, booking: string, payment: string | null = null, extra: object = {}) =>
  ({ data: { result, booking_id: booking, payment_id: payment, hold_expires_at: payment ? "t" : null, replayed: false, status: result === "held" ? "pending" : "confirmed", ...extra }, error: null });
const now = { waitMs: () => 0 };

beforeEach(() => rpc.mockReset());

describe("reserve", () => {
  it("sends one token on every retry, and returns the booking the first call made", async () => {
    rpc
      .mockRejectedValueOnce(new TypeError("Network request failed")) // response lost after the server committed
      .mockResolvedValueOnce(ans("held", B(1), P_(1), { replayed: true }));
    const r = await reserve(attempt("simulated"), now);
    expect(r).toEqual({ kind: "reserved", value: { bookingId: B(1), paymentId: P_(1), holdExpiresAt: "t", already: true, confirmed: false, recorded: null } });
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
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_token: "tok-1", p_court: "court", p_quote: Q("at_desk") });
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
    answer({ data: [{ id: "b9", status: "confirmed", player_id: "u-a" }], error: null });
    expect(await findByToken("tok-1", A)).toEqual({ kind: "found", bookingId: "b9", status: "confirmed" });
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
    const a = newAttempt({ mode: "at_desk", clubId: "c", courtId: "k", start: new Date("2030-01-01T10:00:00Z"), end: new Date("2030-01-01T11:00:00Z"), quote: { ...Q("at_desk"), court_id: "k", start_at: "2030-01-01T10:00:00Z", end_at: "2030-01-01T11:00:00Z" } });
    await reserve(a, { attempts: 3, waitMs: () => 0, auth: { token: "jwt-A" } });
    expect(headers).toEqual(["Authorization: Bearer jwt-A", "Authorization: Bearer jwt-A", "Authorization: Bearer jwt-A"]);
  });
});
