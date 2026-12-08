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

describe("final release gate 5 (8 Dec evening): the app dies between the server's close and the phone's confirmation", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { markClosing, readClosing, settleClosing, STALE_MS } = require("../lib/forgetOnPhone") as typeof import("../lib/forgetOnPhone");
  const mem = () => { const m = new Map<string, string>(); return { m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, del: async (k: string) => { m.delete(k); } }; };
  const T0 = Date.parse("2026-12-08T18:00:00Z");

  it("the marker is written before the close and survives a restart (phone storage)", async () => {
    const store = mem();
    await markClosing("A", T0, store);
    expect(await readClosing(store)).toEqual({ userId: "A", at: T0 });
  });
  it("A still signed in at the next start and the server says closed: A's records removed, marker gone", async () => {
    const store = mem(); const forget = jest.fn(async () => {});
    await markClosing("A", T0, store);
    await expect(settleClosing("A", async () => "closed", { store, forget, now: T0 + 1000 })).resolves.toBe("forgotten");
    expect(forget).toHaveBeenCalledWith("A");
    expect(await readClosing(store)).toBeNull();
  });
  it("A still signed in and the server says OPEN (the close never committed): records KEPT, marker dropped", async () => {
    const store = mem(); const forget = jest.fn(async () => {});
    await markClosing("A", T0, store);
    await expect(settleClosing("A", async () => "open", { store, forget })).resolves.toBe("kept");
    expect(forget).not.toHaveBeenCalled();
    expect(await readClosing(store)).toBeNull();
  });
  it("A signed in but the server cannot be reached: nothing removed, marker kept for the next start", async () => {
    const store = mem(); const forget = jest.fn(async () => {});
    await markClosing("A", T0, store);
    await expect(settleClosing("A", async () => "unknown", { store, forget })).resolves.toBe("waiting");
    expect(forget).not.toHaveBeenCalled();
    expect(await readClosing(store)).not.toBeNull();
  });
  it("A's session is gone (revoked by the close) or B signed in: never asked about A; removed only after STALE_MS", async () => {
    for (const current of [null, "B"]) {
      const store = mem(); const forget = jest.fn(async () => {}); const statusOf = jest.fn(async () => "closed" as const);
      await markClosing("A", T0, store);
      await expect(settleClosing(current, statusOf, { store, forget, now: T0 + STALE_MS - 1 })).resolves.toBe("waiting");
      expect(forget).not.toHaveBeenCalled();
      await expect(settleClosing(current, statusOf, { store, forget, now: T0 + STALE_MS + 1 })).resolves.toBe("forgotten");
      expect(forget.mock.calls).toEqual([["A"]]);           // A's records, never the signed-in B's
      expect(statusOf).not.toHaveBeenCalled();              // B's token never answers for A
    }
  });
  it("re-registering the same email is a new account ID: its records never match A's marker", async () => {
    const store = mem(); const forget = jest.fn(async () => {});
    await markClosing("A", T0, store);
    await settleClosing("A-new", async () => "open", { store, forget, now: T0 + 60_000 });
    expect(forget).not.toHaveBeenCalled();
  });
  it("no marker: nothing happens", async () => {
    await expect(settleClosing("A", async () => "closed", { store: mem(), forget: jest.fn() })).resolves.toBe("none");
  });
});
