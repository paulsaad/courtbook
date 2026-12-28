/**
 * Paul's overnight brief §5 (28–29 Dec): payment recovery against the proposed my_held_bookings v1 contract
 * (docs/payments/MY-HELD-BOOKINGS.md). The live read still fails closed (no such function yet): these tests drive the
 * strict reader and reconcile with the contract's answers. Missing, cut-off, failed or contradictory → blocked.
 */
import { UnverifiedBookings } from "../lib/unverifiedBookings";
import { confirmRecovery, parseHeldBookings, reconcile, type HeldList, type ReconcileDeps, type Reconciliation } from "../lib/paymentRecovery";
import type { MyBooking, MyPayment } from "../lib/myBookings";
import type { StatusAnswer } from "../lib/feePayment";

const U = "user-a", V = "user-b";
const EX = { clubId: "c1", courtId: "k", start: "2027-01-05T16:00:00Z", end: "2027-01-05T17:00:00Z", quote: null };
const row = (id: string, o: Record<string, unknown> = {}) => ({
  booking_id: id, profile_id: U, status: "pending", start_at: "2027-01-05T16:00:00Z", end_at: "2027-01-05T17:00:00Z", hold_expires_at: "2027-01-05T15:10:00Z",
  payment: { id: `p-${id}`, status: "pending", kind: "fee_only", total_usd: 1, currency: "USD" },
  attempts: { total: 0, unresolved: 0, no_fee_taken: true, latest: null }, refunds_due: 0, ...o,
});
const answer = (rows: unknown[], o: Record<string, unknown> = {}) => ({ v: 1, complete: true, profile_id: U, as_of: "2026-12-29T01:00:00Z", count: rows.length, unresolved_elsewhere: 0, holds: rows, ...o });
const booking = (id: string, status = "pending"): MyBooking => ({ id, club_id: "c1", status, start_at: "2027-01-05T16:00:00Z", end_at: "2027-01-05T17:00:00Z", price_usd: 20, fee_usd: 1,
  club: { name: "Club One", slug: "one", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_only" }, court: { name: "Court 2", sport: "padel" } });
const payment = (bid: string, status = "pending"): MyPayment => ({ id: `p-${bid}`, status, total_usd: 1, kind: "fee_only", provider: "test" });
const st = (o: Record<string, unknown> = {}): StatusAnswer => ({ kind: "status", status: { state: "awaiting_payment", bookingStatus: "pending", paymentStatus: "pending", holdExpiresAt: null, attempt: null, attemptsLeft: 3, refundsDue: 0, noFeeTaken: true, ...o } as never });
const done = (r: Reconciliation) => { if (r.kind !== "done") throw new Error(r.kind); return r; };

type W = { json: unknown; bookings: Record<string, MyBooking | null>; payments: Record<string, MyPayment | null>; statuses: Record<string, StatusAnswer>; who: string };
function world(): W { return { json: answer([row("b1")]), bookings: { b1: booking("b1") }, payments: { b1: payment("b1") }, statuses: { "p-b1": st() }, who: U }; }
function deps(w: W): ReconcileDeps {
  return {
    session: async () => ({ userId: w.who, token: `tok-${w.who}` }), isOnline: () => true, now: () => 1000,
    readMyHolds: async (a) => parseHeldBookings(typeof w.json === "function" ? (w.json as () => unknown)() : w.json, a.userId),
    readBooking: async (_a, id) => w.bookings[id] ?? null,
    readPayment: async (_a, id) => w.payments[id] ?? null,
    readStatus: async (_a, pid) => w.statuses[pid] ?? { kind: "unknown" },
    unresolvedTaps: async () => [],
  };
}
let mem: Record<string, string>;
const storage = { getItem: async (k: string) => mem[k] ?? null, setItem: async (k: string, v: string) => { mem[k] = v; }, removeItem: async (k: string) => { delete mem[k]; } };
let store: UnverifiedBookings;
async function damaged() { await store.mark(U, "seed", EX); const k = Object.keys(mem)[0]; mem[k] = "{bad"; return k; }
beforeEach(() => { mem = {}; store = new UnverifiedBookings(storage); });

describe("the strict reader", () => {
  it("the contract's answer reads", () => {
    const l: HeldList = parseHeldBookings(answer([row("b1"), row("b2", { payment: null })]), U);
    expect(l.holds.map((h) => [h.id, h.recon?.paymentId])).toEqual([["b1", "p-b1"], ["b2", null]]);
    expect(l.unresolvedElsewhere).toBe(0);
  });
  it.each<[string, unknown]>([
    ["not an object", null], ["a list", []], ["another version", answer([row("b1")], { v: 2 })], ["complete false", answer([row("b1")], { complete: false })],
    ["complete missing", answer([row("b1")], { complete: undefined })], ["another account's answer", answer([row("b1")], { profile_id: V })],
    ["cut off (count > rows)", answer([row("b1")], { count: 2 })], ["count < rows", answer([row("b1"), row("b2")], { count: 1 })],
    ["no holds list", answer([], { holds: undefined })], ["unresolved_elsewhere missing", answer([row("b1")], { unresolved_elsewhere: undefined })],
    ["a row of another account", answer([row("b1", { profile_id: V })])], ["a row not held", answer([row("b1", { status: "confirmed" })])],
    ["a booking twice", answer([row("b1"), row("b1")])], ["booking_id missing", answer([row("b1", { booking_id: undefined })])],
    ["start_at missing", answer([row("b1", { start_at: 5 })])], ["attempts missing", answer([row("b1", { attempts: undefined })])],
    ["unresolved > total", answer([row("b1", { attempts: { total: 1, unresolved: 2, no_fee_taken: false, latest: { status: "open", outcome: null, attempt_no: 1, final: false } } })])],
    ["latest without attempts", answer([row("b1", { attempts: { total: 0, unresolved: 0, no_fee_taken: true, latest: { status: "open", outcome: null, attempt_no: 1, final: false } } })])],
    ["attempts without latest", answer([row("b1", { attempts: { total: 1, unresolved: 0, no_fee_taken: true, latest: null } })])],
    ["no_fee_taken missing", answer([row("b1", { attempts: { total: 0, unresolved: 0, latest: null } })])],
    ["attempts without a payment", answer([row("b1", { payment: null, attempts: { total: 1, unresolved: 1, no_fee_taken: false, latest: { status: "open", outcome: null, attempt_no: 1, final: false } } })])],
    ["refunds_due missing", answer([row("b1", { refunds_due: undefined })])], ["a negative count", answer([row("b1", { attempts: { total: -1, unresolved: 0, no_fee_taken: true, latest: null } })])],
  ])("%s → throws", (_n, j) => { expect(() => parseHeldBookings(j, U)).toThrow(/my_held_bookings/); });
});

describe("reconcile with the server's reconciliation", () => {
  it("one hold, no attempt, everything agrees → certain", async () => {
    expect(done(await reconcile(deps(world()), U, "b1")).certain).toBe(true);
  });
  it("an incomplete answer → failed (payment stays paused), record kept", async () => {
    const k = await damaged(); const w = world(); w.json = answer([row("b1")], { count: 2 });
    const d = deps(w);
    expect(await reconcile(d, U, "b1")).toEqual({ kind: "failed" });
    expect(mem[k]).toBe("{bad");
  });
  it("a failed read (the function missing, an error) → failed", async () => {
    const w = world(); w.json = () => { throw new Error("PGRST202"); };
    expect(await reconcile(deps(w), U, "b1")).toEqual({ kind: "failed" });
  });
  it("a delayed provider result: the status read still says 'no attempt', but the server lists one unresolved → uncertain", async () => {
    const w = world(); w.json = answer([row("b1", { attempts: { total: 1, unresolved: 1, no_fee_taken: false, latest: { status: "open", outcome: null, attempt_no: 1, final: false } } })]);
    const r = done(await reconcile(deps(w), U, "b1"));
    expect(r.certain).toBe(false);
    expect(r.rows[0].why).toBe("attempt-unresolved");
  });
  it("an attempt on an ENDED hold not yet final (unresolved_elsewhere) → uncertain", async () => {
    const w = world(); w.json = answer([row("b1")], { unresolved_elsewhere: 1 });
    const r = done(await reconcile(deps(w), U, "b1"));
    expect(r.certain).toBe(false);
    expect(r.rows.map((x) => x.why)).toContain("unresolved-elsewhere");
  });
  it("the list and my_booking_payment disagree on the payment → uncertain", async () => {
    const w = world(); w.payments.b1 = { ...payment("b1"), id: "p-other" }; w.statuses["p-other"] = st();
    expect(done(await reconcile(deps(w), U, "b1")).rows[0].why).toBe("lists-disagree");
  });
  it("the list says paid while the reads say pending (contradictory) → uncertain", async () => {
    const w = world(); w.json = answer([row("b1", { payment: { id: "p-b1", status: "paid", kind: "fee_only", total_usd: 1, currency: "USD" } })]);
    expect(done(await reconcile(deps(w), U, "b1")).rows[0].why).toBe("lists-disagree");
  });
  it("a refund due on a held booking → uncertain", async () => {
    const w = world(); w.json = answer([row("b1", { refunds_due: 1 })]);
    expect(done(await reconcile(deps(w), U, "b1")).rows[0].why).toBe("refund-due-while-held");
  });
  it("an ended attempt whose taking the server doesn't know (no_fee_taken false) → uncertain, even if the status read says nothing taken", async () => {
    const w = world();
    w.json = answer([row("b1", { attempts: { total: 1, unresolved: 0, no_fee_taken: false, latest: { status: "failed", outcome: null, attempt_no: 1, final: true } } })]);
    w.statuses["p-b1"] = st({ attempt: { status: "failed", outcome: "declined", attemptNo: 1 }, noFeeTaken: true });
    expect(done(await reconcile(deps(w), U, "b1")).rows[0].why).toBe("fee-taken-unknown");
  });
  it("an ended attempt with nothing taken, both sides agree → certain", async () => {
    const w = world();
    w.json = answer([row("b1", { attempts: { total: 1, unresolved: 0, no_fee_taken: true, latest: { status: "failed", outcome: "declined", attempt_no: 1, final: true } } })]);
    w.statuses["p-b1"] = st({ attempt: { status: "failed", outcome: "declined", attemptNo: 1 }, noFeeTaken: true });
    expect(done(await reconcile(deps(w), U, "b1")).certain).toBe(true);
  });
  it("a lost status response (unknown) → uncertain", async () => {
    const w = world(); w.statuses = {};
    expect(done(await reconcile(deps(w), U, "b1")).rows[0].why).toBe("status-unknown");
  });
  it("the account switches between the list and the end → account-changed, nothing believed", async () => {
    const w = world(); let n = 0;
    const d = { ...deps(w), session: async () => ({ userId: n++ === 0 ? U : V, token: "t" }) };
    expect(await reconcile(d, U, "b1")).toEqual({ kind: "account-changed" });
  });
  it("another account's answer (the server's profile_id is not the asking account) → failed", async () => {
    const w = world(); w.json = answer([row("b1")], { profile_id: V });
    expect(await reconcile(deps(w), U, "b1")).toEqual({ kind: "failed" });
  });
});

describe("confirm under the contract (a confirmation never replaces the server's second reconciliation)", () => {
  it("certain → reset, after a second equal reconciliation", async () => {
    const k = await damaged(); const d = deps(world());
    expect(await confirmRecovery(d, store, done(await reconcile(d, U, "b1")))).toBe("reset");
    expect(mem[k]).toBeUndefined();
  });
  it("an attempt appears on the server between review and confirm (another device) → refused, kept", async () => {
    const k = await damaged(); const w = world(); const d = deps(w);
    const r = done(await reconcile(d, U, "b1"));
    w.json = answer([row("b1", { attempts: { total: 1, unresolved: 1, no_fee_taken: false, latest: { status: "starting", outcome: null, attempt_no: 1, final: false } } })]);
    expect(await confirmRecovery(d, store, r)).toBe("uncertain");
    expect(mem[k]).toBe("{bad");
  });
  it("the second reconciliation's answer is cut off → refused (failed), kept", async () => {
    const k = await damaged(); const w = world(); const d = deps(w);
    const r = done(await reconcile(d, U, "b1"));
    w.json = answer([row("b1")], { count: 3 });
    expect(await confirmRecovery(d, store, r)).toBe("failed");
    expect(mem[k]).toBe("{bad");
  });
  it("two recoveries at once → one reset, the other not-damaged", async () => {
    await damaged(); const d = deps(world());
    const r = done(await reconcile(d, U, "b1"));
    expect((await Promise.all([confirmRecovery(d, store, r), confirmRecovery(d, store, r)])).sort()).toEqual(["not-damaged", "reset"]);
  });
  it("nothing in recovery starts, retries or simulates a payment (no start route in its dependencies)", () => {
    const keys = Object.keys(deps(world())).sort();
    expect(keys).toEqual(["isOnline", "now", "readBooking", "readMyHolds", "readPayment", "readStatus", "session", "unresolvedTaps"]);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "lib", "paymentRecovery.ts"), "utf8") as string;
    expect(src).not.toMatch(/pay\/start|start_payment_attempt|\.start\(/);
  });
});
