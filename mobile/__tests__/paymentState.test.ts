/**
 * P0 payment uncertainty: the server's answer (my_payment_state, proposal 0132) decides; anything not exactly a
 * well-formed answer blocks (fail closed). The words separate an ended hold from a resolved payment and promise no
 * automatic refund. Real database: e2e/payments-db P-20–P-22 (stage 080c5x).
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
import { supabase } from "../lib/supabase";
import { blockedText, paymentBlock, readPaymentState } from "../lib/paymentState";
import { HOLD_ENDED_UNCERTAIN } from "../lib/feePayment";

const B = "b1000000-0000-4000-8000-000000000000", P = "a1000000-0000-4000-8000-000000000000";
const ans = (data: unknown, error: unknown = null) => async () => ({ data, error });

it("clear, active and unresolved are read; the booking and whether its hold ended come with them", () => {
  expect(readPaymentState({ v: 1, state: "clear" })).toEqual({ kind: "clear" });
  expect(readPaymentState({ v: 1, state: "active", payment_id: P, booking_id: B, hold_ended: false }))
    .toEqual({ kind: "blocked", state: "active", paymentId: P, bookingId: B, holdEnded: false });
  expect(readPaymentState({ v: 1, state: "unresolved", payment_id: P, booking_id: B, hold_ended: true })).toMatchObject({ state: "unresolved", holdEnded: true });
});

it.each([
  ["nothing", null], ["a list", [{ v: 1, state: "clear" }]], ["a string", "clear"], ["no version", { state: "clear" }], ["version 2", { v: 2, state: "clear" }],
  ["an unknown state", { v: 1, state: "maybe" }], ["blocked without hold_ended", { v: 1, state: "active", payment_id: P, booking_id: B }],
])("a malformed answer (%s) is unknown: nothing new starts", (_n, d) => expect(readPaymentState(d)).toEqual({ kind: "unknown" }));

it("an error or a throw: unknown (fail closed); the function missing is Main's contract (below)", async () => {
  expect(await paymentBlock("me", null, ans(null, { message: "network" }))).toEqual({ kind: "unknown" });
  expect(await paymentBlock("me", null, async () => { throw new Error("offline"); })).toEqual({ kind: "unknown" });
});

it("the payment being paid is left out by the server (p_except_payment), never by the app", async () => {
  (supabase.rpc as jest.Mock).mockResolvedValueOnce({ data: { v: 1, state: "clear" }, error: null });
  expect(await paymentBlock("me", P)).toEqual({ kind: "clear" });
  expect(supabase.rpc).toHaveBeenCalledWith("my_payment_state", { p_except_payment: P });
});

it("the words: an ended hold is not a resolved payment; no automatic refund is promised; no 'never charged twice' claim", () => {
  const u = blockedText("unresolved"), a = blockedText("active");
  expect(u.body).toMatch(/hold ended before the payment provider told us/);
  expect(HOLD_ENDED_UNCERTAIN).toMatch(/hold ended and the court was released/);
  expect(HOLD_ENDED_UNCERTAIN).toMatch(/waiting for the payment provider/);
  for (const t of [u.body, a.body, HOLD_ENDED_UNCERTAIN]) {
    expect(t).not.toMatch(/automatic/i);
    expect(t).not.toMatch(/never charged twice/i);
  }
});

describe("WS1 (7 Dec): Main's final backend has no my_payment_state; its own rules decide (#338 S25–S29)", () => {
  it("the function missing is 'server_rules' (the app adds no rule of its own); any other failure still blocks", async () => {
    expect(await paymentBlock("me", null, ans(null, { code: "PGRST202", message: "Could not find the function" }))).toEqual({ kind: "server_rules" });
    expect(await paymentBlock("me", null, ans(null, { code: "42501", message: "denied" }))).toEqual({ kind: "unknown" });
    expect(await paymentBlock("me", null, ans({ v: 1, state: "weird" }))).toEqual({ kind: "unknown" });
  });
});
