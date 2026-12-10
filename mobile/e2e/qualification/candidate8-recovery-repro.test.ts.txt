/**
 * Candidate 8 booking-safety qualification (review 10 Dec). Runs the EXACT candidate 8 code (56c55b2f): the real
 * PendingReservations store, the real ChunkedSecureStore over an in-memory stand-in for the platform mockKeystore
 * (expo-secure-store), the real UnverifiedBookings and payGate. Only the network and the database are fakes.
 *
 *  1. a reservation commits but its answer is lost; 2. the app is terminated; 3. its recovery record is damaged
 *  (missing chunk, malformed JSON, missing header, read exception); 4. the player restarts and reserves again.
 */
const mockKeystore = new Map<string, string>();
let mockReadFails: ((k: string) => boolean) | null = null;
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => { if (mockReadFails?.(k)) throw new Error("mockKeystore read failed"); return mockKeystore.get(k) ?? null; },
  setItemAsync: async (k: string, v: string) => { mockKeystore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockKeystore.delete(k); },
}));
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "unused" }));
import { ChunkedSecureStore } from "../lib/secureStorage";
import { PendingReservations, storageKey, type Deps, type Selection } from "../lib/pendingReservation";
import { UnverifiedBookings } from "../lib/unverifiedBookings";
import { payGate } from "../lib/payGate";
import type { Attempt, Lookup, ReserveResult } from "../lib/reserve";

const U = "u1";
const sel = (key: string, start: string): Selection => ({
  key, mode: "at_desk", clubId: "club", clubName: "Batroun Padel", timezone: "Asia/Beirut", courtId: "court-1", courtName: "Padel 1",
  date: start.slice(0, 10), start, minutes: 60, price: 40,
  quote: { v: 1, court_id: "court-1", start_at: start, end_at: new Date(Date.parse(start) + 3600_000).toISOString(), payment_mode: "at_desk", currency: "USD",
    court_price: 40, platform_fee: 0, online_amount: 0, at_club_amount: 40, total: 40 },
});
const A = sel("court-1|16:00|60", "2026-12-11T14:00:00.000Z"), B = sel("court-1|19:00|60", "2026-12-11T17:00:00.000Z");   // not overlapping

function world() {
  const db = new Map<string, { id: string; start: string }>();   // token → booking: the database
  let n = 0;
  const sent: Attempt[] = [];
  const lookups: string[] = [];
  let answerLost = true;
  const deps: Deps = {
    storage: ChunkedSecureStore,
    reserve: async (a) => {
      sent.push(a);
      db.set(a.token, { id: `bk-${db.size + 1}`, start: a.start.toISOString() });         // COMMITTED
      return answerLost ? { kind: "uncertain", failure: { kind: "network", message: "Network request failed" } as never }
        : { kind: "reserved", value: { bookingId: db.get(a.token)!.id, paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } };
    },
    session: async () => ({ userId: U, token: "jwt" }),
    lookup: async (t): Promise<Lookup> => { lookups.push(t); return { kind: "unreachable" }; },    // offline at restart: cannot reconcile yet
    newAttempt: (a) => ({ ...a, token: `tok-${++n}` }),
    isOnline: () => true,
    now: () => 1_000_000,
    onAuthLost: () => undefined,
  };
  return { db, sent, lookups, deps, setLost: (v: boolean) => { answerLost = v; } };
}
const settle = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
const KEY = storageKey(U).replace(/[^A-Za-z0-9._-]/g, "_");

const damages: [string, () => void][] = [
  ["a missing chunk", () => { mockKeystore.delete(`${KEY}__0`); }],
  ["malformed JSON", () => { mockKeystore.set(`${KEY}__0`, "{\"v\":1,\"userId\":\"u1\",\"tok"); }],
  ["a missing header (chunk count)", () => { mockKeystore.delete(`${KEY}__n`); }],
];

describe("candidate 8: damaged reservation recovery record → a second reservation before the first is reconciled", () => {
  beforeEach(() => { mockKeystore.clear(); mockReadFails = null; });

  test("control: an UNDAMAGED record blocks a second reservation after restart", async () => {
    const w = world();
    const s1 = new PendingReservations(w.deps); await s1.setUser(U);
    expect(await s1.submit(A, U)).toBe("sent"); await settle();
    expect(w.db.size).toBe(1);
    s1.dispose();
    const s2 = new PendingReservations(w.deps); await s2.setUser(U); await settle();     // restart
    expect(s2.mine()?.token).toBe("tok-1");
    w.setLost(false);
    expect(await s2.submit(B, U)).toBe("blocked");
    expect(w.db.size).toBe(1);
  });

  test.each(damages)("%s: the record is dropped and a SECOND booking is created with a new token", async (_name, damage) => {
    const w = world();
    const s1 = new PendingReservations(w.deps); await s1.setUser(U);
    expect(await s1.submit(A, U)).toBe("sent"); await settle();
    expect(w.db.size).toBe(1);                                   // 1. committed, answer lost
    expect(mockKeystore.has(`${KEY}__n`) || mockKeystore.has(`${KEY}__0`)).toBe(true);
    s1.dispose();                                                 // 2. terminated
    damage();                                                    // 3. damaged
    w.lookups.length = 0;                                        // only what the restarted app looks up
    const s2 = new PendingReservations(w.deps); await s2.setUser(U); await settle();     // 4. restart
    mockReadFails = null;
    w.setLost(false);
    const r = await s2.submit(B, U); await settle();
    // OBSERVED on candidate 8:
    expect(s2.mine() === null || s2.mine()?.token !== "tok-1").toBe(true);
    expect(r).toBe("sent");
    expect(w.sent.map((a) => a.token)).toEqual(["tok-1", "tok-2"]);
    expect(w.db.size).toBe(2);                                   // two bookings; the first was never reconciled
    expect(w.lookups).not.toContain("tok-1");                    // the restarted app never looked the first token up
  });
});

describe("candidate 8: a storage READ EXCEPTION on the reservation record fails closed", () => {
  beforeEach(() => { mockKeystore.clear(); mockReadFails = null; });
  test.each([
    ["transient (gone by the time of the tap)", false, "blocked"],
    ["persistent (still failing at the tap)", true, "not-saved"],
  ])("%s → %s, nothing sent", async (_n, persists, want) => {
    const w = world();
    const s1 = new PendingReservations(w.deps); await s1.setUser(U);
    await s1.submit(A, U); await settle();
    s1.dispose();
    mockReadFails = (k) => k.startsWith(KEY);
    const s2 = new PendingReservations(w.deps); await s2.setUser(U); await settle();
    expect(s2.mine()).toBeNull();                                // the screen shows no unresolved attempt meanwhile
    if (!persists) mockReadFails = null;
    w.setLost(false);
    expect(await s2.submit(B, U)).toBe(want);
    expect(w.db.size).toBe(1);
    expect(mockKeystore.has(`${KEY}__0`)).toBe(true);           // the record itself was not removed
  });
});

describe("candidate 8: damaged unverified-booking record → the payment gate", () => {
  const expect_ = { clubId: "club", courtId: "court-1", start: "2026-12-11T14:00:00.000Z", end: "2026-12-11T15:00:00.000Z", quote: A.quote! };
  // the recovered booking is NOT what was accepted (another court): with its mark, payment must stay closed
  const booking = { id: "bk-1", club_id: "club", court_id: "court-OTHER", status: "pending", start_at: expect_.start, end_at: expect_.end, price_usd: 40, fee_usd: 2,
    club: { name: "x", slug: "x", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_online" }, court: null };
  const payment = { id: "p1", status: "pending", total_usd: 2, kind: "fee_only", provider: "x" };
  const UK = "courtbook.unverified-bookings.v1.u1".replace(/[^A-Za-z0-9._-]/g, "_");
  beforeEach(() => { mockKeystore.clear(); mockReadFails = null; });

  test("control: the mark read correctly closes payment (not-verified)", async () => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    const mark = await u.get(U, "bk-1");
    expect(payGate(booking as never, payment as never, { kind: "read", mark })).toEqual({ ok: false, reason: "not-verified" });
  });

  test.each([
    ["a missing chunk", () => { mockKeystore.delete(`${UK}__0`); }],
    ["malformed JSON", () => { mockKeystore.set(`${UK}__0`, "{\"v\":1,\"marks\":[{"); }],
    ["a missing header", () => { mockKeystore.delete(`${UK}__n`); }],
  ])("%s: the mark reads as 'no mark' and the gate OPENS payment", async (_n, damage) => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    damage();
    const mark = await u.get(U, "bk-1");
    expect(mark).toBeNull();
    expect(payGate(booking as never, payment as never, { kind: "read", mark })).toEqual({ ok: true, clearMark: false });
  });

  test("a read exception: get() throws and the gate stays closed (mark-unreadable)", async () => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    mockReadFails = (k) => k.startsWith(UK);
    await expect(u.get(U, "bk-1")).rejects.toThrow();
    expect(payGate(booking as never, payment as never, { kind: "unreadable" })).toEqual({ ok: false, reason: "mark-unreadable" });
  });

  test("a damaged record is then OVERWRITTEN by the next mark: earlier marks are lost for good", async () => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    mockKeystore.set(`${UK}__0`, "{");
    await u.mark(U, "bk-2", expect_);
    expect(await u.get(U, "bk-1")).toBeNull();
    expect(await u.get(U, "bk-2")).not.toBeNull();
  });
});
