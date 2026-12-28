/**
 * Paul, 28 Dec (finding 1 on aux/132): PayController.unresolvedTaps reads the payment record STRICTLY. A damaged record
 * (a chunk count without all its chunks) must never read as "no unresolved payments".
 */
const mockKeystore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockKeystore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { mockKeystore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockKeystore.delete(k); },
}));
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "unused" }));

import { ChunkedSecureStore } from "../lib/secureStorage";
import { PayController, paymentStorageKey } from "../lib/payController";

const U = "user-a";
const ctl = (storage: ConstructorParameters<typeof PayController>[0]["storage"]) =>
  new PayController({ storage, post: async () => null, session: async () => null, newKey: () => "k", isOnline: () => true, now: () => 0 });
const record = JSON.stringify({ v: 2, userId: U, entries: [{ bookingId: "b1", paymentId: "p1", requestKey: "rk", savedAt: 1 }] });
const chunkKeys = () => [...mockKeystore.keys()].filter((k) => !k.endsWith("__n")).sort();

beforeEach(() => mockKeystore.clear());

describe("unresolvedTaps on the real chunked store", () => {
  it("an intact record: the tap", async () => {
    await ChunkedSecureStore.setItem(paymentStorageKey(U), record);
    expect(await ctl(ChunkedSecureStore).unresolvedTaps(U)).toEqual(["p1"]);
  });
  it("nothing stored: no taps", async () => {
    expect(await ctl(ChunkedSecureStore).unresolvedTaps(U)).toEqual([]);
  });
  it("a count whose first chunk is gone: getItem says null (the old fail-open), unresolvedTaps THROWS", async () => {
    await ChunkedSecureStore.setItem(paymentStorageKey(U), record);
    for (const k of chunkKeys()) mockKeystore.delete(k);
    expect(await ChunkedSecureStore.getItem(paymentStorageKey(U))).toBeNull();      // what the lenient read would have said
    await expect(ctl(ChunkedSecureStore).unresolvedTaps(U)).rejects.toThrow();
  });
  it("a long record missing a later chunk: throws", async () => {
    const long = JSON.stringify({ v: 2, userId: U, entries: Array.from({ length: 40 }, (_, i) => ({ bookingId: `b${i}`, paymentId: `p${i}-${"x".repeat(40)}`, requestKey: "rk", savedAt: i })) });
    await ChunkedSecureStore.setItem(paymentStorageKey(U), long);
    const ks = chunkKeys();
    expect(ks.length).toBeGreaterThan(1);
    mockKeystore.delete(ks[ks.length - 1]);
    await expect(ctl(ChunkedSecureStore).unresolvedTaps(U)).rejects.toThrow();
  });
  it("chunks without a count: throws", async () => {
    await ChunkedSecureStore.setItem(paymentStorageKey(U), record);
    for (const k of [...mockKeystore.keys()].filter((k) => k.endsWith("__n"))) mockKeystore.delete(k);
    await expect(ctl(ChunkedSecureStore).unresolvedTaps(U)).rejects.toThrow();
  });
  it("an invalid count: throws", async () => {
    await ChunkedSecureStore.setItem(paymentStorageKey(U), record);
    for (const k of [...mockKeystore.keys()].filter((k) => k.endsWith("__n"))) mockKeystore.set(k, "two");
    await expect(ctl(ChunkedSecureStore).unresolvedTaps(U)).rejects.toThrow();
  });
});

describe("no strict read → no answer", () => {
  it("a storage with only the lenient getItem: throws, never []", async () => {
    const lenient = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };
    await expect(ctl(lenient).unresolvedTaps(U)).rejects.toThrow("no strict read");
  });
  it("the strict read itself failing (keystore error): throws", async () => {
    const failing = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {}, getItemChecked: async () => { throw new Error("keystore"); } };
    await expect(ctl(failing).unresolvedTaps(U)).rejects.toThrow("keystore");
  });
});

describe("through payment recovery: a damaged payment record keeps payment blocked", () => {
  it("reconcile → failed (not certain), with the real store damaged", async () => {
    const { reconcile } = require("../lib/paymentRecovery") as typeof import("../lib/paymentRecovery");
    await ChunkedSecureStore.setItem(paymentStorageKey(U), record);
    for (const k of chunkKeys()) mockKeystore.delete(k);
    const c = ctl(ChunkedSecureStore);
    const r = await reconcile({
      session: async () => ({ userId: U, token: "t" }), isOnline: () => true, now: () => 0,
      readMyBookings: async () => [], readBooking: async () => null, readPayment: async () => null, readStatus: async () => ({ kind: "unknown" }),
      unresolvedTaps: (u) => c.unresolvedTaps(u),
    }, U);
    expect(r).toEqual({ kind: "failed" });
  });
});

describe("a record under this account's key that names another account (copied or restored)", () => {
  const copied = (who: unknown) => JSON.stringify({ v: 2, userId: who, entries: [{ bookingId: "b1", paymentId: "p1", requestKey: "rk", savedAt: 1 }] });
  it.each([["another account", "user-b"], ["no account", undefined], ["a non-string", 42], ["an empty string", ""]])("names %s → throws, never []", async (_n, who) => {
    await ChunkedSecureStore.setItem(paymentStorageKey(U), copied(who));
    await expect(ctl(ChunkedSecureStore).unresolvedTaps(U)).rejects.toThrow();
  });
  it("the version-1 shape naming another account → throws", async () => {
    await ChunkedSecureStore.setItem(paymentStorageKey(U), JSON.stringify({ v: 1, userId: "user-b", bookingId: "b1", paymentId: "p1", requestKey: null, savedAt: 1 }));
    await expect(ctl(ChunkedSecureStore).unresolvedTaps(U)).rejects.toThrow();
  });
  it("its own record (even with no unanswered tap) still reads", async () => {
    await ChunkedSecureStore.setItem(paymentStorageKey(U), JSON.stringify({ v: 2, userId: U, entries: [{ bookingId: "b1", paymentId: "p1", requestKey: null, savedAt: 1 }] }));
    expect(await ctl(ChunkedSecureStore).unresolvedTaps(U)).toEqual([]);
  });
  it("through recovery: a copied record keeps payment blocked (reconcile failed)", async () => {
    const { reconcile } = require("../lib/paymentRecovery") as typeof import("../lib/paymentRecovery");
    await ChunkedSecureStore.setItem(paymentStorageKey(U), copied("user-b"));
    const c = ctl(ChunkedSecureStore);
    const r = await reconcile({
      session: async () => ({ userId: U, token: "t" }), isOnline: () => true, now: () => 0,
      readMyBookings: async () => [], readBooking: async () => null, readPayment: async () => null, readStatus: async () => ({ kind: "unknown" }),
      unresolvedTaps: (u) => c.unresolvedTaps(u),
    }, U);
    expect(r).toEqual({ kind: "failed" });
  });
});
