/** WS13 (8 Dec): closing an account removes that account's own records from the phone, and only those. */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
import { accountKeys, forgetAccountOnPhone } from "../lib/forgetOnPhone";
import { storageKey } from "../lib/pendingReservation";
import { paymentStorageKey } from "../lib/payController";
import { unverifiedKey } from "../lib/unverifiedBookings";

it("removes exactly the account's reservation, payment, unverified and welcome records; nothing of another account or of the phone", async () => {
  const removed: string[] = [];
  await forgetAccountOnPhone("u-1", { chunked: async (k) => { removed.push(k); }, plain: async (k) => { removed.push(k); } });
  expect(removed).toEqual([storageKey("u-1"), paymentStorageKey("u-1"), unverifiedKey("u-1"), "welcome-done-u-1"]);
  expect(removed.some((k) => k.includes("u-2") || k.startsWith("push."))).toBe(false);
});

it("a failing removal does not stop the others (best effort; the record is readable by that account only)", async () => {
  const removed: string[] = [];
  await forgetAccountOnPhone("u-1", { chunked: async (k) => { if (k.includes("pending")) throw new Error("keychain"); removed.push(k); }, plain: async (k) => { removed.push(k); } });
  expect(removed).toHaveLength(3);
});

it("keys are per account", () => {
  expect(accountKeys("a").chunked.every((k) => k.endsWith("a"))).toBe(true);
});
