/**
 * Main's review of aux/132 (#517 8164558280), 28 Dec:
 *   P1-1 holds were looked for in my_agenda, which never lists a held booking → "certain, nothing waiting" without looking.
 *        Now: the player's own `bookings` rows (status pending, its token) + the screen's booking, always.
 *   P1-2 one failed storage read was taken as damage and a good record was removed. Now only a value read and found
 *        damaged counts; it is read again directly before removing; a storage error removes nothing ("failed").
 */
let mockFetch: jest.Mock;
jest.mock("../lib/supabase", () => {
  const { createClient } = jest.requireActual("@supabase/supabase-js");
  return { supabase: createClient("https://ref.supabase.co", "anon", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (...a: unknown[]) => mockFetch(...a) } }) };
});
jest.mock("../lib/connectivityLive", () => ({ connectivity: { reachableNow: () => true } }));
jest.mock("../lib/payments", () => ({ payController: () => ({ unresolvedTaps: async () => [] }), paymentPost: async () => null }));

import { UnverifiedBookings, UnreadableMarks } from "../lib/unverifiedBookings";
import { HELD_READ_LIMIT, confirmRecovery, reconcile, type ReconcileDeps, type Reconciliation } from "../lib/paymentRecovery";
import type { MyBooking, MyPayment } from "../lib/myBookings";
import type { StatusAnswer } from "../lib/feePayment";

const U = "user-a";
const EX = { clubId: "c1", courtId: "k", start: "2027-01-05T16:00:00Z", end: "2027-01-05T17:00:00Z", quote: null };
const booking = (id: string, status = "pending"): MyBooking => ({ id, club_id: "c1", status, start_at: "2027-01-05T16:00:00Z", end_at: "2027-01-05T17:00:00Z", price_usd: 20, fee_usd: 1,
  club: { name: "Club One", slug: "one", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_only" }, court: { name: "Court 2", sport: "padel" } });
const payment = (bid: string): MyPayment => ({ id: `p-${bid}`, status: "pending", total_usd: 1, kind: "fee_only", provider: "test" });
const st = (o: Record<string, unknown> = {}): StatusAnswer => ({ kind: "status", status: { state: "awaiting_payment", bookingStatus: "pending", paymentStatus: "pending", holdExpiresAt: null, attempt: null, attemptsLeft: 3, refundsDue: 0, noFeeTaken: false, ...o } as never });
const done = (r: Reconciliation) => { if (r.kind !== "done") throw new Error(r.kind); return r; };

function deps(o: { holds?: string[]; bookings?: Record<string, MyBooking | null>; statuses?: Record<string, StatusAnswer> } = {}): ReconcileDeps {
  const holds = o.holds ?? ["b1"];
  const bookings = o.bookings ?? { b1: booking("b1") };
  return {
    session: async () => ({ userId: U, token: "tok-a" }), isOnline: () => true, now: () => 1000,
    readMyHolds: async () => holds.map((id) => ({ id, status: "pending", start_at: "2027-01-05T16:00:00Z", end_at: null })),
    readBooking: async (_a, id) => bookings[id] ?? null,
    readPayment: async (_a, id) => (bookings[id] ? payment(id) : null),
    readStatus: async (_a, pid) => o.statuses?.[pid] ?? st(),
    unresolvedTaps: async () => [],
  };
}

let mem: Record<string, string>;
const storage = { getItem: async (k: string) => mem[k] ?? null, setItem: async (k: string, v: string) => { mem[k] = v; }, removeItem: async (k: string) => { delete mem[k]; } };
let store: UnverifiedBookings;
async function keyOf() { await store.mark(U, "seed", EX); const k = Object.keys(mem)[0]; return k; }
beforeEach(() => { mem = {}; store = new UnverifiedBookings(storage); });

describe("P1-1: holds come from the player's own bookings, and the screen's booking is always read", () => {
  it("Main's reproduction: the list is empty (as my_agenda was) but the screen's booking is held with a payment page open → uncertain, record kept", async () => {
    const k = await keyOf(); mem[k] = "{bad";
    const d = deps({ holds: [], statuses: { "p-b1": st({ state: "payment_open", attempt: { status: "open", outcome: null, attemptNo: 1 } }) } });
    const r = done(await reconcile(d, U, "b1"));
    expect(r.certain).toBe(false);
    expect(r.rows.map((x) => x.why)).toEqual(["held-but-not-listed"]);
    expect(await confirmRecovery(d, store, r)).toBe("uncertain");
    expect(mem[k]).toBe("{bad");
  });
  it("the screen's booking held but missing from the list → uncertain even with no attempt (the list can't be trusted)", async () => {
    expect(done(await reconcile(deps({ holds: [] }), U, "b1")).certain).toBe(false);
  });
  it("the screen's booking unreadable → uncertain", async () => {
    expect(done(await reconcile(deps({ holds: [], bookings: {} }), U, "b1")).certain).toBe(false);
  });
  it("the screen's booking no longer held (confirmed) and not listed → nothing in the way", async () => {
    expect(done(await reconcile(deps({ holds: [], bookings: { b1: booking("b1", "confirmed") } }), U, "b1"))).toMatchObject({ certain: true, rows: [] });
  });
  it("the screen's booking listed: read once, certain when nothing is open", async () => {
    const r = done(await reconcile(deps(), U, "b1"));
    expect(r).toMatchObject({ certain: true, screen: "b1" });
    expect(r.rows.map((x) => x.bookingId)).toEqual(["b1"]);
  });
  it("the confirm re-runs with the same screen booking (it leaving the list between review and confirm is caught)", async () => {
    const k = await keyOf(); mem[k] = "{bad";
    let holds = ["b1"];
    const d = { ...deps(), readMyHolds: async () => holds.map((id) => ({ id, status: "pending", start_at: "2027-01-05T16:00:00Z", end_at: null })) };
    const r = done(await reconcile(d, U, "b1"));
    holds = [];
    expect(await confirmRecovery(d, store, r)).toBe("uncertain");
    expect(mem[k]).toBe("{bad");
  });
  it(`more than ${HELD_READ_LIMIT} rows (maybe cut off) → failed, never believed`, async () => {
    const many = Array.from({ length: HELD_READ_LIMIT + 1 }, (_, i) => `b${i}`);
    expect(await reconcile(deps({ holds: many }), U, null)).toEqual({ kind: "failed" });
  });

  it("live: no owner-bound list exists yet → the read fails, so recovery fails closed (payment stays paused); no table read", async () => {
    mockFetch = jest.fn();
    const { liveReconcileDeps, HOLDS_READ_UNAVAILABLE } = require("../lib/paymentRecoveryLive") as typeof import("../lib/paymentRecoveryLive");
    await expect(liveReconcileDeps.readMyHolds({ userId: U, token: "t" })).rejects.toThrow(HOLDS_READ_UNAVAILABLE);
    expect(await reconcile({ ...deps(), readMyHolds: liveReconcileDeps.readMyHolds }, U, "b1")).toEqual({ kind: "failed" });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("P1-2: a storage error is never damage", () => {
  const yes = async () => true;
  it("a GOOD record and one 'keychain busy' read → failed, the record is intact", async () => {
    await store.mark(U, "b1", EX);
    const k = Object.keys(mem)[0]; const before = mem[k];
    let busy = true;
    const flaky = new UnverifiedBookings({ ...storage, getItem: async (key: string) => { if (busy) { busy = false; throw new Error("keychain busy"); } return storage.getItem(key); } });
    const check = jest.fn(yes);
    expect(await flaky.resetDamaged(U, check)).toBe("failed");
    expect(check).not.toHaveBeenCalled();
    expect(mem[k]).toBe(before);
  });
  it("through confirmRecovery: 'failed', and the mark is still there", async () => {
    await store.mark(U, "b1", EX);
    const flaky = new UnverifiedBookings({ ...storage, getItem: async () => { throw new Error("keychain busy"); } });
    const d = deps();
    expect(await confirmRecovery(d, flaky, done(await reconcile(d, U, "b1")))).toBe("failed");
    expect(await store.get(U, "b1")).not.toBeNull();
  });
  it("damaged, check passes, then the read before removing fails → failed, nothing removed", async () => {
    const k = await keyOf(); mem[k] = "{bad";
    let n = 0;
    const s2 = new UnverifiedBookings({ ...storage, getItem: async (key: string) => { if (++n === 2) throw new Error("keychain busy"); return storage.getItem(key); } });
    expect(await s2.resetDamaged(U, yes)).toBe("failed");
    expect(mem[k]).toBe("{bad");
  });
  it("damaged, and readable again by the time of removal (repaired outside the queue) → not-damaged, kept", async () => {
    const k = await keyOf(); mem[k] = "{bad";
    const good = JSON.stringify({ v: 1, marks: [{ v: 1, bookingId: "b1", expect: EX, at: Date.now() }] });
    expect(await store.resetDamaged(U, async () => { mem[k] = good; return true; })).toBe("not-damaged");
    expect(mem[k]).toBe(good);
  });
  it("the strict store's DamagedValue is damage → reset after the check", async () => {
    const k = await keyOf(); mem[k] = "x";
    const damaged = Object.assign(new Error("stored value damaged: chunk 2 of 3 missing"), { name: "DamagedValue" });
    const strict = new UnverifiedBookings({ ...storage, getItemChecked: async () => { throw damaged; } });
    expect(await strict.resetDamaged(U, yes)).toBe("reset");
    expect(mem[k]).toBeUndefined();
  });
  it("UnreadableMarks (bad JSON) is damage → reset after the check", async () => {
    const k = await keyOf(); mem[k] = "{bad";
    expect(await store.resetDamaged(U, yes)).toBe("reset");
    expect(mem[k]).toBeUndefined();
    expect(new UnreadableMarks("x")).toBeInstanceOf(Error);
  });
});
