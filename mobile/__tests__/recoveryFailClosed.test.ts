/**
 * Recovery records fail closed (review 10 Dec) — the candidate 8 qualification scenarios, on the successor fix. On
 * candidate 8 itself (56c55b2f) the same scenarios created a SECOND booking (missing chunk, malformed JSON, missing
 * header) and opened the payment gate for an unverified booking. Runs the real PendingReservations store: the real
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

describe("successor: damaged reservation recovery record → nothing new until checked", () => {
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

  test.each(damages)("%s: the record is KEPT, nothing new is sent until the player has checked; then it works", async (_name, damage) => {
    const w = world();
    const s1 = new PendingReservations(w.deps); await s1.setUser(U);
    expect(await s1.submit(A, U)).toBe("sent"); await settle();
    expect(w.db.size).toBe(1);                                   // 1. committed, answer lost
    s1.dispose();                                                // 2. terminated
    damage();                                                    // 3. damaged
    const s2 = new PendingReservations(w.deps); await s2.setUser(U); await settle();     // 4. restart
    expect(s2.getState().damaged).toBe(true);
    w.setLost(false);
    expect(await s2.submit(B, U)).toBe("blocked"); await settle();
    expect(w.sent.map((a) => a.token)).toEqual(["tok-1"]);      // nothing new sent
    expect(w.db.size).toBe(1);
    await s2.acknowledgeDamaged(U);                              // "I've checked my bookings"
    expect(await s2.submit(B, U)).toBe("sent"); await settle();
    expect(w.db.size).toBe(2);
  });

  test("a damaged record that READS again later is shown and checked, not cleared", async () => {
    const w = world();
    const s1 = new PendingReservations(w.deps); await s1.setUser(U);
    await s1.submit(A, U); await settle(); s1.dispose();
    const saved = new Map(mockKeystore);
    mockKeystore.delete(`${KEY}__0`);
    const s2 = new PendingReservations(w.deps); await s2.setUser(U); await settle();
    expect(s2.getState().damaged).toBe(true);
    for (const [k, v] of saved) mockKeystore.set(k, v);          // readable again (e.g. a transient keystore problem)
    await s2.acknowledgeDamaged(U);
    expect(s2.mine()?.token).toBe("tok-1");
    expect(s2.getState().damaged).toBe(false);
  });

  test("records written by candidate 8 itself still read (format unchanged)", async () => {
    const w = world();
    const s1 = new PendingReservations(w.deps); await s1.setUser(U);
    await s1.submit(A, U); await settle(); s1.dispose();
    expect(await ChunkedSecureStore.getItemChecked(storageKey(U))).toBe(await ChunkedSecureStore.getItem(storageKey(U)));
    const s2 = new PendingReservations(w.deps); await s2.setUser(U); await settle();
    expect(s2.mine()?.token).toBe("tok-1");
  });
});

describe("successor: a storage READ EXCEPTION on the reservation record fails closed", () => {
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

describe("successor: damaged unverified-booking record → the payment gate", () => {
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
  ])("%s: get() throws, so the payment screen reads 'unreadable' and the gate stays CLOSED", async (_n, damage) => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    damage();
    await expect(u.get(U, "bk-1")).rejects.toThrow();
    expect(payGate(booking as never, payment as never, { kind: "unreadable" })).toEqual({ ok: false, reason: "mark-unreadable" });
  });

  test("a read exception: get() throws and the gate stays closed (mark-unreadable)", async () => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    mockReadFails = (k) => k.startsWith(UK);
    await expect(u.get(U, "bk-1")).rejects.toThrow();
    expect(payGate(booking as never, payment as never, { kind: "unreadable" })).toEqual({ ok: false, reason: "mark-unreadable" });
  });

  test("a damaged record is NOT overwritten by the next mark (earlier marks are not lost)", async () => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    mockKeystore.set(`${UK}__0`, "{");
    await expect(u.mark(U, "bk-2", expect_)).rejects.toThrow();
    expect(mockKeystore.get(`${UK}__0`)).toBe("{");
  });

  test("marks written by candidate 8 itself still read (format unchanged)", async () => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    expect((await u.get(U, "bk-1"))?.bookingId).toBe("bk-1");
  });
});
