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
let mockGate: Promise<void> | null = null;          // while set, keystore reads wait for it (storage access held up)
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => { if (mockReadFails?.(k)) throw new Error("mockKeystore read failed"); return mockKeystore.get(k) ?? null; },
  setItemAsync: async (k: string, v: string) => { mockKeystore.set(k, v); },
  deleteItemAsync: async (k: string) => { mockKeystore.delete(k); },
}));
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "unused" }));
import { ChunkedSecureStore } from "../lib/secureStorage";
import { PendingReservations, QUIET_MS, REVIEW_FRESH_MS, SEND_WINDOW_MS, storageKey, type Deps, type Selection } from "../lib/pendingReservation";
import { UnverifiedBookings } from "../lib/unverifiedBookings";
import { payGate } from "../lib/payGate";
import type { Attempt, Lookup, ReserveResult } from "../lib/reserve";
import { unverifiedRecordKey } from "../lib/accountKeys";

// 15 Dec (Jest open-handle finding, WS16): every store this file makes is disposed after each test. A store holding an
// unresolved attempt re-checks every 30 s (lib/pendingReservation.ts schedule); the app keeps ONE store for its whole
// lifetime, but these tests make many, and an undisposed one kept the Jest process alive indefinitely.
const madeStores: PendingReservations[] = [];
class TrackedStore extends PendingReservations { constructor(d: ConstructorParameters<typeof PendingReservations>[0]) { super(d); madeStores.push(this); } }
afterEach(() => { for (const s of madeStores.splice(0)) s.dispose(); });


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
  let clock = 1_000_000, online = true, sessionUser: string | null = U;
  let bookingsRead: "ok" | "fail" = "ok";
  const reads: string[] = [];
  const deps: Deps = {
    storage: ChunkedSecureStore,
    reserve: async (a) => {
      sent.push(a);
      db.set(a.token, { id: `bk-${db.size + 1}`, start: a.start.toISOString() });         // COMMITTED
      return answerLost ? { kind: "uncertain", failure: { kind: "network", message: "Network request failed" } as never }
        : { kind: "reserved", value: { bookingId: db.get(a.token)!.id, paymentId: null, holdExpiresAt: null, already: false, confirmed: true, recorded: null as never } };
    },
    session: async () => (sessionUser ? { userId: sessionUser, token: `jwt-${sessionUser}` } : null),
    lookup: async (t): Promise<Lookup> => { lookups.push(t); return { kind: "unreachable" }; },    // offline at restart: cannot reconcile yet
    newAttempt: (a) => ({ ...a, token: `tok-${++n}` }),
    isOnline: () => online,
    now: () => clock,
    onAuthLost: () => undefined,
    // the server's list of this account's bookings, read with its token (the fake database above)
    readMyBookings: async (auth) => {
      reads.push(auth.token);
      if (bookingsRead === "fail") throw new Error("upstream request timeout");
      return [...db.values()].map((b) => ({ id: b.id, start_at: b.start, end_at: null, club_name: "Batroun Padel", status: "confirmed" }));
    },
  };
  return { db, sent, lookups, deps, reads, setLost: (v: boolean) => { answerLost = v; },
    tick: (ms: number) => { clock += ms; }, setOnline: (v: boolean) => { online = v; }, setRead: (v: "ok" | "fail") => { bookingsRead = v; },
    signIn: (u: string | null) => { sessionUser = u; } };
}
/** 28 Dec (aux-129 generations): the first chunk / the marker of the committed value of a stored key */
const active0 = (k: string) => { const h = mockKeystore.get(`${k}__h`); return h ? `${k}__${(JSON.parse(h) as { s: string }).s}0` : `${k}__0`; };
const marker = (k: string) => `${k}__h`;
const settle = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
const KEY = storageKey(U).replace(/[^A-Za-z0-9._-]/g, "_");

const damages: [string, () => void][] = [
  ["a missing chunk", () => { mockKeystore.delete(active0(KEY)); }],
  ["malformed JSON", () => { mockKeystore.set(active0(KEY), "{\"v\":1,\"userId\":\"u1\",\"tok"); }],
  ["a missing header (chunk count)", () => { mockKeystore.delete(marker(KEY)); }],
];

describe("successor: damaged reservation recovery record → nothing new until checked", () => {
  beforeEach(() => { mockKeystore.clear(); mockReadFails = null; });

  test("control: an UNDAMAGED record blocks a second reservation after restart", async () => {
    const w = world();
    const s1 = new TrackedStore(w.deps); await s1.setUser(U);
    expect(await s1.submit(A, U)).toBe("sent"); await settle();
    expect(w.db.size).toBe(1);
    s1.dispose();
    const s2 = new TrackedStore(w.deps); await s2.setUser(U); await settle();     // restart
    expect(s2.mine()?.token).toBe("tok-1");
    w.setLost(false);
    expect(await s2.submit(B, U)).toBe("blocked");
    expect(w.db.size).toBe(1);
  });

  test.each(damages)("%s: the record is KEPT, nothing new is sent until the player has checked; then it works", async (_name, damage) => {
    const w = world();
    const s1 = new TrackedStore(w.deps); await s1.setUser(U);
    expect(await s1.submit(A, U)).toBe("sent"); await settle();
    expect(w.db.size).toBe(1);                                   // 1. committed, answer lost
    s1.dispose();                                                // 2. terminated
    damage();                                                    // 3. damaged
    const s2 = new TrackedStore(w.deps); await s2.setUser(U); await settle();     // 4. restart
    expect(s2.getState().damaged).toBe(true);
    w.setLost(false);
    expect(await s2.submit(B, U)).toBe("blocked"); await settle();
    expect(w.sent.map((a) => a.token)).toEqual(["tok-1"]);      // nothing new sent
    expect(w.db.size).toBe(1);
    expect(await s2.acknowledgeDamaged(U)).toBe(false);          // nothing reviewed: nothing unlocked
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s2.reviewDamaged(U)).toBe("ready");             // a fresh server read, after the wait
    expect(s2.getState().damagedReview?.rows.map((r) => r.id)).toEqual(["bk-1"]);   // the first booking is shown
    expect(await s2.acknowledgeDamaged(U)).toBe(true);           // "I've reviewed my bookings"
    expect(await s2.submit(B, U)).toBe("sent"); await settle();
    expect(w.db.size).toBe(2);
  });

  test("a damaged record that READS again later is shown and checked, not cleared", async () => {
    const w = world();
    const s1 = new TrackedStore(w.deps); await s1.setUser(U);
    await s1.submit(A, U); await settle(); s1.dispose();
    const saved = new Map(mockKeystore);
    mockKeystore.delete(active0(KEY));
    const s2 = new TrackedStore(w.deps); await s2.setUser(U); await settle();
    expect(s2.getState().damaged).toBe(true);
    for (const [k, v] of saved) mockKeystore.set(k, v);          // readable again (e.g. a transient keystore problem)
    expect(await s2.reviewDamaged(U)).toBe("reconciled");
    expect(s2.mine()?.token).toBe("tok-1");
    expect(s2.getState().damaged).toBe(false);
  });

  test("records written by candidate 8 itself still read (format unchanged)", async () => {
    const w = world();
    const s1 = new TrackedStore(w.deps); await s1.setUser(U);
    await s1.submit(A, U); await settle(); s1.dispose();
    expect(await ChunkedSecureStore.getItemChecked(storageKey(U))).toBe(await ChunkedSecureStore.getItem(storageKey(U)));
    const s2 = new TrackedStore(w.deps); await s2.setUser(U); await settle();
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
    const s1 = new TrackedStore(w.deps); await s1.setUser(U);
    await s1.submit(A, U); await settle();
    s1.dispose();
    mockReadFails = (k) => k.startsWith(KEY);
    const s2 = new TrackedStore(w.deps); await s2.setUser(U); await settle();
    expect(s2.mine()).toBeNull();                                // the screen shows no unresolved attempt meanwhile
    if (!persists) mockReadFails = null;
    w.setLost(false);
    expect(await s2.submit(B, U)).toBe(want);
    expect(w.db.size).toBe(1);
    expect(mockKeystore.has(active0(KEY))).toBe(true);           // the record itself was not removed
  });
});

describe("successor: damaged unverified-booking record → the payment gate", () => {
  const expect_ = { clubId: "club", courtId: "court-1", start: "2026-12-11T14:00:00.000Z", end: "2026-12-11T15:00:00.000Z", quote: A.quote! };
  // the recovered booking is NOT what was accepted (another court): with its mark, payment must stay closed
  const booking = { id: "bk-1", club_id: "club", court_id: "court-OTHER", status: "pending", start_at: expect_.start, end_at: expect_.end, price_usd: 40, fee_usd: 2,
    club: { name: "x", slug: "x", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_online" }, court: null };
  const payment = { id: "p1", status: "pending", total_usd: 2, kind: "fee_only", provider: "x" };
  const UK = unverifiedRecordKey("u1").replace(/[^A-Za-z0-9._-]/g, "_");
  beforeEach(() => { mockKeystore.clear(); mockReadFails = null; });

  test("control: the mark read correctly closes payment (not-verified)", async () => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    const mark = await u.get(U, "bk-1");
    expect(payGate(booking as never, payment as never, { kind: "read", mark })).toEqual({ ok: false, reason: "not-verified" });
  });

  test.each([
    ["a missing chunk", () => { mockKeystore.delete(active0(UK)); }],
    ["malformed JSON", () => { mockKeystore.set(active0(UK), "{\"v\":1,\"marks\":[{"); }],
    ["a missing header", () => { mockKeystore.delete(marker(UK)); }],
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
    const first = active0(UK);
    mockKeystore.set(first, "{");
    await expect(u.mark(U, "bk-2", expect_)).rejects.toThrow();
    expect(mockKeystore.get(first)).toBe("{");
  });

  test("marks written by candidate 8 itself still read (format unchanged)", async () => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", expect_);
    expect((await u.get(U, "bk-1"))?.bookingId).toBe("bk-1");
  });
});


/**
 * Review 10 Dec (round 2 of #405): unlocking after damage needs a conservative wait, a FRESH, successful, authenticated
 * server read of the player's bookings, and an explicit confirmation after reviewing them.
 */
describe("successor: the check before unlocking a damaged record", () => {
  beforeEach(() => { mockKeystore.clear(); mockReadFails = null; mockGate = null; });
  async function damagedStore(w: ReturnType<typeof world>) {
    const s1 = new TrackedStore(w.deps); await s1.setUser(U);
    await s1.submit(A, U); await settle(); s1.dispose();
    mockKeystore.delete(active0(KEY));
    const s2 = new TrackedStore(w.deps); await s2.setUser(U); await settle();
    expect(s2.getState().damaged).toBe(true);
    return s2;
  }

  test("immediate confirmation: refused; reviewing before the wait: 'wait', no server read", async () => {
    const w = world(); const s = await damagedStore(w);
    expect(await s.acknowledgeDamaged(U)).toBe(false);
    expect(await s.reviewDamaged(U)).toBe("wait");
    expect(w.reads).toEqual([]);
    expect(await s.submit(B, U)).toBe("blocked");
  });

  test("offline: nothing read, nothing unlocked", async () => {
    const w = world(); const s = await damagedStore(w);
    w.tick(SEND_WINDOW_MS + QUIET_MS); w.setOnline(false);
    expect(await s.reviewDamaged(U)).toBe("offline");
    expect(await s.acknowledgeDamaged(U)).toBe(false);
    expect(s.getState().damaged).toBe(true);
  });

  test("a failed server read: nothing unlocked", async () => {
    const w = world(); const s = await damagedStore(w);
    w.tick(SEND_WINDOW_MS + QUIET_MS); w.setRead("fail");
    expect(await s.reviewDamaged(U)).toBe("failed");
    expect(s.getState().damagedReview).toBeNull();
    expect(await s.acknowledgeDamaged(U)).toBe(false);
  });

  test("a stale review (older than REVIEW_FRESH_MS) is not accepted; reading again is", async () => {
    const w = world(); const s = await damagedStore(w);
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s.reviewDamaged(U)).toBe("ready");
    w.tick(REVIEW_FRESH_MS + 1);
    expect(await s.acknowledgeDamaged(U)).toBe(false);
    expect(s.getState().damagedReview).toBeNull();
    expect(await s.reviewDamaged(U)).toBe("ready");
    expect(await s.acknowledgeDamaged(U)).toBe(true);
  });

  test("a delayed commit (the damaged attempt lands during the wait) is in the list the player reviews", async () => {
    const w = world(); const s = await damagedStore(w);
    w.db.set("tok-late", { id: "bk-late", start: "2026-12-11T20:00:00.000Z" });          // committed late, server side
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s.reviewDamaged(U)).toBe("ready");
    expect(s.getState().damagedReview?.rows.map((r) => r.id)).toEqual(["bk-1", "bk-late"]);
  });

  test("the read uses this account's token; another account's session reads nothing and unlocks nothing", async () => {
    const w = world(); const s = await damagedStore(w);
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    w.signIn("u2");                                               // the stored session belongs to someone else
    expect(await s.reviewDamaged(U)).toBe("failed");
    expect(w.reads).toEqual([]);
    w.signIn(U);
    expect(await s.reviewDamaged(U)).toBe("ready");
    expect(w.reads).toEqual(["jwt-u1"]);
  });

  test("restart: the wait starts again and no earlier review survives", async () => {
    const w = world(); const s = await damagedStore(w);
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s.reviewDamaged(U)).toBe("ready");
    s.dispose();
    const s3 = new TrackedStore(w.deps); await s3.setUser(U); await settle();
    expect(s3.getState().damaged).toBe(true);
    expect(s3.getState().damagedReview ?? null).toBeNull();
    expect(await s3.acknowledgeDamaged(U)).toBe(false);
    expect(await s3.reviewDamaged(U)).toBe("wait");
  });

  test("account switching: a review made for one account never unlocks after a switch away and back", async () => {
    const w = world(); const s = await damagedStore(w);
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s.reviewDamaged(U)).toBe("ready");
    await s.setUser("u2"); await settle();
    expect(s.getState().damaged).toBe(false);                    // u2 has no record
    expect(await s.acknowledgeDamaged(U)).toBe(false);
    await s.setUser(U); await settle();
    expect(s.getState().damaged).toBe(true);
    expect(await s.acknowledgeDamaged(U)).toBe(false);
  });

  test("automatic reconciliation: on reconnect, a record that reads again becomes the unresolved attempt", async () => {
    const w = world();
    const s1 = new TrackedStore(w.deps); await s1.setUser(U);
    await s1.submit(A, U); await settle(); s1.dispose();
    const saved = new Map(mockKeystore);
    mockKeystore.delete(active0(KEY));
    const s2 = new TrackedStore(w.deps); await s2.setUser(U); await settle();
    for (const [k, v] of saved) mockKeystore.set(k, v);
    s2.recheckIfWaiting(); await settle();
    expect(s2.getState().damaged).toBe(false);
    expect(s2.mine()?.token).toBe("tok-1");
  });

  // review of #405 (round 3): the confirmation re-checks everything INSIDE the queue, just before clearing
  async function readyToConfirm(w: ReturnType<typeof world>) {
    const s = await damagedStore(w);
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s.reviewDamaged(U)).toBe("ready");
    return s;
  }
  const hold = () => { let open!: () => void; mockGate = new Promise<void>((r) => { open = () => { mockGate = null; r(); }; }); return open; };

  test("account switched while the confirmation waits for storage: nothing is cleared", async () => {
    const w = world(); const s = await readyToConfirm(w);
    const release = hold();
    const confirming = s.acknowledgeDamaged(U);
    void s.setUser("u2");                                         // the switch happens while storage is held
    release();
    expect(await confirming).toBe(false);
    expect(mockKeystore.has(marker(KEY))).toBe(true);             // the damaged record is still there
    await s.setUser(U); await settle();
    expect(s.getState().damaged).toBe(true);
  });

  test("the review expires while the confirmation waits for storage: nothing is cleared, the review is dropped", async () => {
    const w = world(); const s = await readyToConfirm(w);
    const release = hold();
    const confirming = s.acknowledgeDamaged(U);
    w.tick(REVIEW_FRESH_MS + 1);
    release();
    expect(await confirming).toBe(false);
    expect(mockKeystore.has(marker(KEY))).toBe(true);
    expect(s.getState().damaged).toBe(true);
    expect(s.getState().damagedReview).toBeNull();
  });

  test("the damage was resolved meanwhile (record readable again): it is checked, not cleared", async () => {
    const w = world();
    const s1 = new TrackedStore(w.deps); await s1.setUser(U);
    await s1.submit(A, U); await settle(); s1.dispose();
    const saved = new Map(mockKeystore);
    mockKeystore.delete(active0(KEY));
    const s = new TrackedStore(w.deps); await s.setUser(U); await settle();
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s.reviewDamaged(U)).toBe("ready");
    for (const [k, v] of saved) mockKeystore.set(k, v);
    expect(await s.acknowledgeDamaged(U)).toBe(false);
    expect(s.mine()?.token).toBe("tok-1");
    expect(mockKeystore.has(active0(KEY))).toBe(true);
  });
});

/**
 * aux-129 (Paul, 28 Dec): recovery from a damaged reservation recovery record, for every kind of damage the new storage
 * format can produce — including a rollback to the released code that changed or removed the record. Each is
 * reported DAMAGED (nothing new is sent), the player's check (wait, server read, review, confirm) unlocks it, the
 * record is then removed completely, and the next reservation is stored and read back whole — here and by the
 * released code.
 */
describe("aux-129: recovery from every kind of damaged recovery record", () => {
  beforeEach(() => { mockKeystore.clear(); mockReadFails = null; mockGate = null; });
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ChunkedSecureStore: Released } = require("./fixtures/secureStorageReleased") as typeof import("./fixtures/secureStorageReleased");
  const head = () => JSON.parse(mockKeystore.get(`${KEY}__h`)!) as { s: string; n: number };
  const damages: [string, () => void][] = [
    ["the released code changed it after a rollback (copy differs)", () => { const k = `${KEY}__0`; mockKeystore.set(k, mockKeystore.get(k)!.replace("tok-1", "tok-9")); }],
    ["the released code removed it after a rollback (copy gone)", () => { const n = Number(mockKeystore.get(`${KEY}__n`)); for (let i = 0; i < n; i++) mockKeystore.delete(`${KEY}__${i}`); mockKeystore.delete(`${KEY}__n`); }],
    ["a write stopped while updating the copy (count missing)", () => { mockKeystore.delete(`${KEY}__n`); }],
    ["the commit marker is unreadable", () => { mockKeystore.set(`${KEY}__h`, "{"); }],
    ["a chunk of the committed generation was altered", () => { const k = `${KEY}__${head().s}0`; mockKeystore.set(k, mockKeystore.get(k)!.replace("tok-1", "tok-9")); }],
    ["a generation without its marker (a first write stopped)", () => { mockKeystore.delete(`${KEY}__h`); mockKeystore.delete(`${KEY}__n`); }],
  ];
  test.each(damages)("%s: DAMAGED → checked → confirmed → removed → the next reservation is whole", async (_w, damage) => {
    const w = world();
    const s1 = new TrackedStore(w.deps); await s1.setUser(U);
    expect(await s1.submit(A, U)).toBe("sent"); await settle(); s1.dispose();
    damage();
    await expect(ChunkedSecureStore.getItemChecked(storageKey(U))).rejects.toMatchObject({ name: "DamagedValue" });
    const s2 = new TrackedStore(w.deps); await s2.setUser(U); await settle();
    expect(s2.getState().damaged).toBe(true);
    expect(await s2.submit(B, U)).toBe("blocked");              // nothing new is sent while it is damaged
    w.tick(SEND_WINDOW_MS + QUIET_MS);
    expect(await s2.reviewDamaged(U)).toBe("ready");
    expect(await s2.acknowledgeDamaged(U)).toBe(true);
    expect([...mockKeystore.keys()].filter((k) => k.startsWith(`${KEY}__`))).toEqual([]);   // removed completely
    expect(s2.getState().damaged).toBe(false);
    w.setLost(false);
    expect(await s2.submit(B, U)).toBe("sent"); await settle();      // confirmed: its record is cleared
    await expect(ChunkedSecureStore.getItemChecked(storageKey(U))).resolves.toBeNull();
    w.setLost(true);
    const C = sel("court-1|21:00|60", "2026-12-11T19:00:00.000Z");
    expect(await s2.submit(C, U)).toBe("sent"); await settle();      // its answer is lost: this record is kept
    const now = await ChunkedSecureStore.getItemChecked(storageKey(U));
    expect(now).not.toBeNull();
    expect(await Released.getItemChecked(storageKey(U))).toBe(now);   // and the released code reads the same record
  });
});

/**
 * aux-129 FINDING (28 Dec, for Paul and Main): a damaged unverified-booking record (the payment gate's marks) fails
 * closed — correct — but has no recovery path short of deleting the account. Every booking of the account then shows
 * "payment is paused" for good. This pins today's behaviour; the recovery rule is a decision, not invented here.
 */
describe("aux-129 finding: a damaged unverified-booking record has no recovery path", () => {
  beforeEach(() => { mockKeystore.clear(); mockReadFails = null; mockGate = null; });
  const UK = unverifiedRecordKey("u1").replace(/[^A-Za-z0-9._-]/g, "_");
  const exp = { clubId: "club", courtId: "court-1", start: "2026-12-11T14:00:00.000Z", end: "2026-12-11T15:00:00.000Z", quote: A.quote! };
  test("damaged by a rollback (copy differs): every read, mark and clear throws, so payment stays paused; only forgetAccount clears it", async () => {
    const u = new UnverifiedBookings(ChunkedSecureStore);
    await u.mark(U, "bk-1", exp);
    mockKeystore.set(`${UK}__0`, mockKeystore.get(`${UK}__0`)!.replace("bk-1", "bk-9"));
    await expect(u.get(U, "bk-1")).rejects.toThrow();
    await expect(u.get(U, "bk-other")).rejects.toThrow();          // any booking of the account
    await expect(u.mark(U, "bk-2", exp)).rejects.toThrow();
    await expect(u.clear(U, "bk-1")).rejects.toThrow();
    await u.forgetAccount(U);
    await expect(u.get(U, "bk-1")).resolves.toBeNull();
  });
});
