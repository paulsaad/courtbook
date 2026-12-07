/** P0 payment uncertainty: reading the player's own unresolved payment attempts (starting/open), owner checked again. */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { unresolvedPayment } from "../lib/unresolvedPayment";

const rows = (data: unknown, error: unknown = null) => async () => ({ data, error });
const r = (payment_id: string, status: string, booking_id = "bk", profile_id = "me") => ({ payment_id, status, payments: { booking_id, profile_id } });

it("an open or starting attempt is found, with the booking to open", async () => {
  expect(await unresolvedPayment("me", null, rows([r("p1", "open", "b1")]))).toEqual({ kind: "found", payment: { paymentId: "p1", bookingId: "b1" } });
  expect(await unresolvedPayment("me", null, rows([r("p2", "starting", "b2")]))).toMatchObject({ kind: "found" });
});
it("none, or only this payment's own attempt (Continue payment), or another account's row: none", async () => {
  expect(await unresolvedPayment("me", null, rows([]))).toEqual({ kind: "none" });
  expect(await unresolvedPayment("me", "p1", rows([r("p1", "open")]))).toEqual({ kind: "none" });
  expect(await unresolvedPayment("me", null, rows([r("p9", "open", "b9", "someone-else")]))).toEqual({ kind: "none" });
  expect(await unresolvedPayment("me", null, rows([r("p3", "failed")]))).toEqual({ kind: "none" });
});
it("a failed or unreadable read is 'unknown' (the caller starts nothing), never 'none'", async () => {
  expect(await unresolvedPayment("me", null, rows(null, { message: "network" }))).toEqual({ kind: "unknown" });
  expect(await unresolvedPayment("me", null, async () => { throw new Error("offline"); })).toEqual({ kind: "unknown" });
  expect(await unresolvedPayment("me", null, rows({ not: "a list" }))).toEqual({ kind: "unknown" });
});
