/** WS13 (8 Dec): closing an account removes that account's own records from the phone, and only those. */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
import { accountKeys, forgetAccountOnPhone } from "../lib/forgetOnPhone";
import { storageKey } from "../lib/pendingReservation";
import { paymentStorageKey } from "../lib/payController";
import { unverifiedKey } from "../lib/unverifiedBookings";
import { welcomeKey } from "../lib/accountKeys";

it("removes exactly the account's reservation, payment, unverified and welcome records; nothing of another account or of the phone", async () => {
  const removed: string[] = [];
  await forgetAccountOnPhone("u-1", { chunked: async (k) => { removed.push(k); }, plain: async (k) => { removed.push(k); } });
  expect(removed).toEqual([storageKey("u-1"), paymentStorageKey("u-1"), unverifiedKey("u-1"), welcomeKey("u-1")]);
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

describe("final release gate 5 + review 8 Dec: per-account cleanup markers", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const F = require("../lib/forgetOnPhone") as typeof import("../lib/forgetOnPhone");
  const mem = () => { const m = new Map<string, string>(); return { m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, del: async (k: string) => { m.delete(k); } }; };
  const T0 = Date.parse("2026-12-08T18:00:00Z");
  const okForget = () => jest.fn(async (_id: string) => true);

  it("the marker is per account and survives a restart (phone storage)", async () => {
    const store = mem();
    await F.markClosing("A", T0, store);
    expect(await F.readClosing("A", store)).toEqual({ userId: "A", at: T0 });
    expect(store.m.has(F.closingKey("A"))).toBe(true);
  });
  it("finding 1: two consecutive deletions on one phone keep BOTH markers; each is settled on its own", async () => {
    const store = mem(); const forget = okForget();
    await F.markClosing("A", T0, store);
    await F.markClosing("B", T0 + 60_000, store);
    expect((await F.pendingClosings(null, store)).map((m) => m.userId).sort()).toEqual(["A", "B"]);
    const r = await F.settleClosing(null, async () => "unknown", { store, forget, now: T0 + F.STALE_MS + 120_000 });
    expect(r).toEqual({ A: "forgotten", B: "forgotten" });
    expect(forget.mock.calls.map((c) => c[0]).sort()).toEqual(["A", "B"]);
    expect(await F.pendingClosings(null, store)).toEqual([]);
  });
  it("finding 1: clearing one account's marker leaves the other's", async () => {
    const store = mem();
    await F.markClosing("A", T0, store); await F.markClosing("B", T0, store);
    await F.clearClosing("A", store);
    expect(await F.readClosing("A", store)).toBeNull();
    expect(await F.readClosing("B", store)).toEqual({ userId: "B", at: T0 });
  });
  it("finding 2: a failed removal keeps the marker; the next start retries and then clears it", async () => {
    const store = mem();
    await F.markClosing("A", T0, store);
    const failing = jest.fn(async () => false);
    expect(await F.settleClosing("A", async () => "closed", { store, forget: failing })).toEqual({ A: "retry" });
    expect(await F.readClosing("A", store)).not.toBeNull();
    const throwing = jest.fn(async (): Promise<boolean> => { throw new Error("keychain"); });
    expect(await F.settleClosing("A", async () => "closed", { store, forget: throwing })).toEqual({ A: "retry" });
    expect(await F.readClosing("A", store)).not.toBeNull();
    expect(await F.settleClosing("A", async () => "closed", { store, forget: okForget() })).toEqual({ A: "forgotten" });
    expect(await F.readClosing("A", store)).toBeNull();
  });
  it("finding 2: forgetAccountOnPhone reports a partial failure", async () => {
    await expect(F.forgetAccountOnPhone("u", { chunked: async () => {}, plain: async () => {} })).resolves.toBe(true);
    await expect(F.forgetAccountOnPhone("u", { chunked: async (k) => { if (k.includes("pending")) throw new Error("x"); }, plain: async () => {} })).resolves.toBe(false);
  });
  it("signed in and the server says OPEN: records KEPT, marker dropped; unreachable: wait", async () => {
    const store = mem(); const forget = okForget();
    await F.markClosing("A", T0, store);
    expect(await F.settleClosing("A", async () => "unknown", { store, forget })).toEqual({ A: "waiting" });
    expect(await F.settleClosing("A", async () => "open", { store, forget })).toEqual({ A: "kept" });
    expect(forget).not.toHaveBeenCalled();
    expect(await F.readClosing("A", store)).toBeNull();
  });
  it("another account signed in: A is never asked about with B's token; removed only after STALE_MS", async () => {
    const store = mem(); const forget = okForget(); const statusOf = jest.fn(async () => "closed" as const);
    await F.markClosing("A", T0, store);
    expect(await F.settleClosing("B", statusOf, { store, forget, now: T0 + F.STALE_MS - 1 })).toEqual({ A: "waiting" });
    expect(await F.settleClosing("B", statusOf, { store, forget, now: T0 + F.STALE_MS + 1 })).toEqual({ A: "forgotten" });
    expect(statusOf).not.toHaveBeenCalled();
    expect(forget.mock.calls).toEqual([["A"]]);
  });
  it("the index lost: the signed-in account's own marker is still found", async () => {
    const store = mem();
    await F.markClosing("A", T0, store);
    store.m.delete(F.CLOSING_INDEX);
    expect(await F.settleClosing("A", async () => "closed", { store, forget: okForget() })).toEqual({ A: "forgotten" });
  });
  it("same email registered again = a new account ID: never matches A's marker", async () => {
    const store = mem(); const forget = okForget();
    await F.markClosing("A", T0, store);
    await F.settleClosing("A-new", async () => "open", { store, forget, now: T0 + 60_000 });
    expect(forget).not.toHaveBeenCalled();
    expect(await F.readClosing("A", store)).not.toBeNull();
  });
  it("review 8 Dec night: concurrent index updates (several deletions and a cleanup at once, slow storage) lose no account", async () => {
    // storage that yields between a read and the write that follows it: an unqueued read-modify-write would drop entries
    const m = new Map<string, string>();
    const tick = () => new Promise((r) => setTimeout(r, Math.floor(Math.random() * 5)));
    const store = { get: async (k: string) => { await tick(); return m.get(k) ?? null; }, set: async (k: string, v: string) => { await tick(); m.set(k, v); }, del: async (k: string) => { await tick(); m.delete(k); } };
    for (let round = 0; round < 10; round++) {
      m.clear();
      await F.markClosing("Z", T0, store);
      await Promise.all([F.markClosing("A", T0, store), F.markClosing("B", T0, store), F.markClosing("C", T0, store), F.clearClosing("Z", store), F.markClosing("D", T0, store)]);
      expect((await F.pendingClosings(null, store)).map((x) => x.userId).sort()).toEqual(["A", "B", "C", "D"]);
      expect(JSON.parse(m.get(F.CLOSING_INDEX) ?? "[]").sort()).toEqual(["A", "B", "C", "D"]);
    }
  });
});
