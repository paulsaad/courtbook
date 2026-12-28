/**
 * aux/132 (Paul, 28 Dec): payment recovery of a damaged unverified-booking record ONLY after an authoritative server
 * reconciliation; uncertain transactions stay blocked; duplicate- and concurrent-payment cases.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { UnverifiedBookings } from "../lib/unverifiedBookings";
import { PAYMENT_REVIEW_FRESH_MS, confirmRecovery, reconcile, verdictOf, type HeldBooking, type ReconcileDeps, type Reconciliation } from "../lib/paymentRecovery";
import type { MyBooking, MyPayment } from "../lib/myBookings";
import type { PaymentStatus, StatusAnswer } from "../lib/feePayment";
import { PayController } from "../lib/payController";

jest.mock("../lib/paymentRecoveryLive", () => ({ liveReconcileDeps: {} }));

const U = "user-a", V = "user-b";
const EX = { clubId: "c1", courtId: "k", start: "2027-01-05T16:00:00Z", end: "2027-01-05T17:00:00Z", quote: null };
let mem: Record<string, string> = {};
const storage = {
  getItem: async (k: string) => mem[k] ?? null,
  setItem: async (k: string, v: string) => { mem[k] = v; },
  removeItem: async (k: string) => { delete mem[k]; },
};

const booking = (id: string, o: Partial<MyBooking> = {}): MyBooking => ({
  id, club_id: "c1", status: "pending", start_at: "2027-01-05T16:00:00Z", end_at: "2027-01-05T17:00:00Z", price_usd: 20, fee_usd: 1,
  club: { name: "Club One", slug: "one", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_only" },
  court: { name: "Court 2", sport: "padel" }, ...o,
});
const payment = (bid: string, o: Partial<MyPayment> = {}): MyPayment => ({ id: `p-${bid}`, status: "pending", total_usd: 1, kind: "fee_only", provider: "test", ...o });
const status = (o: Partial<PaymentStatus> = {}): StatusAnswer => ({ kind: "status", status: {
  state: "awaiting_payment", bookingStatus: "pending", paymentStatus: "pending", holdExpiresAt: null, attempt: null, attemptsLeft: 3, refundsDue: 0, noFeeTaken: false, ...o,
} });

type World = { agenda: HeldBooking[]; bookings: Record<string, MyBooking | null>; payments: Record<string, MyPayment | null>; statuses: Record<string, StatusAnswer>; taps: string[] };
function deps(w: World, o: Partial<ReconcileDeps> = {}): ReconcileDeps & { calls: string[] } {
  const calls: string[] = [];
  let t = 1_000_000;
  return {
    calls,
    session: async () => ({ userId: U, token: "tok-a" }),
    isOnline: () => true,
    now: () => t,
    readMyHolds: async (a: { userId: string; token: string }) => { calls.push(`agenda:${a.token}`); return w.agenda; },
    readBooking: async (a, id) => { calls.push(`booking:${id}:${a.token}`); return w.bookings[id] ?? null; },
    readPayment: async (a, id) => { calls.push(`payment:${id}:${a.token}`); return w.payments[id] ?? null; },
    readStatus: async (a, pid) => { calls.push(`status:${pid}:${a.token}`); return w.statuses[pid] ?? { kind: "unknown" }; },
    unresolvedTaps: async () => w.taps,
    ...o,
  };
}
const hold = (id: string): HeldBooking => ({ id, status: "pending", start_at: "2027-01-05T16:00:00Z", end_at: "2027-01-05T17:00:00Z" });
function world(ids: string[] = ["b1"]): World {
  const w: World = { agenda: ids.map(hold), bookings: {}, payments: {}, statuses: {}, taps: [] };
  for (const id of ids) { w.bookings[id] = booking(id); w.payments[id] = payment(id); w.statuses[`p-${id}`] = status(); }
  return w;
}
const done = (r: Reconciliation) => { if (r.kind !== "done") throw new Error(`not done: ${r.kind}`); return r; };

let store: UnverifiedBookings;
beforeEach(() => { mem = {}; store = new UnverifiedBookings(storage); });

// locate the store's own key for this account once (accountKeys may qualify it)
async function realKey(u: string) {
  await store.mark(u, "seed", EX);
  const k = Object.keys(mem).find((x) => x.includes(u))!;
  delete mem[k];
  return k;
}
async function damaged(u = U) { const k = await realKey(u); mem[k] = "{not json"; return k; }

describe("verdicts: only a known state unlocks", () => {
  const b = booking("b1"), p = payment("b1");
  test.each([
    ["no attempt", status(), "payable"],
    ["ended attempt, nothing taken", status({ attempt: { status: "failed", outcome: "declined", attemptNo: 1 }, noFeeTaken: true }), "payable"],
    ["expired attempt, nothing taken", status({ attempt: { status: "expired", outcome: null, attemptNo: 2 }, noFeeTaken: true }), "payable"],
    ["ended attempt, taking unknown", status({ attempt: { status: "failed", outcome: null, attemptNo: 1 }, noFeeTaken: false }), "uncertain"],
    ["attempt succeeded but booking waits", status({ attempt: { status: "succeeded", outcome: "paid", attemptNo: 1 } }), "uncertain"],
    ["open at provider", status({ state: "payment_open", attempt: { status: "open", outcome: null, attemptNo: 1 } }), "uncertain"],
    ["being checked", status({ state: "checking" }), "uncertain"],
    ["confirmed while held (duplicate risk)", status({ state: "confirmed" }), "uncertain"],
    ["refund due while held", status({ state: "refund_due" }), "uncertain"],
    ["status disagrees with booking", status({ bookingStatus: "confirmed" }), "uncertain"],
    ["status disagrees with payment", status({ paymentStatus: "paid" }), "uncertain"],
    ["hold expired", status({ state: "hold_expired" }), "not-payable"],
    ["cancelled", status({ state: "cancelled" }), "not-payable"],
    ["unknown answer", { kind: "unknown" } as StatusAnswer, "uncertain"],
    ["refused answer", { kind: "refused", error: "x" } as StatusAnswer, "uncertain"],
    ["auth answer", { kind: "auth" } as StatusAnswer, "uncertain"],
  ])("%s", (_n, s, v) => { expect(verdictOf(b, p, s, false).verdict).toBe(v); });
  test("no payment row → uncertain", () => { expect(verdictOf(b, null, null, false).verdict).toBe("uncertain"); });
  test("an unresolved tap on this phone wins over any state", () => { expect(verdictOf(b, p, status(), true)).toEqual({ verdict: "uncertain", why: "tap-unresolved" }); });
  test("fee doesn't match the payment → not payable", () => { expect(verdictOf(booking("b1", { fee_usd: 2 }), p, status(), false).verdict).toBe("not-payable"); });
});

describe("reconcile: fresh, account-bound, fail closed", () => {
  test("reads every hold with the account's own token", async () => {
    const w = world(["b1", "b2"]); w.agenda.push({ ...hold("b3"), status: "confirmed" });
    const d = deps(w);
    const r = done(await reconcile(d, U));
    expect(r.certain).toBe(true);
    expect(r.rows.map((x) => x.bookingId)).toEqual(["b1", "b2"]);
    expect(d.calls.every((c) => c.endsWith("tok-a"))).toBe(true);
    expect(d.calls).toContain("status:p-b2:tok-a");
  });
  test("offline: nothing read", async () => {
    const d = deps(world(), { isOnline: () => false });
    expect(await reconcile(d, U)).toEqual({ kind: "offline" });
    expect(d.calls).toEqual([]);
  });
  test("another account signed in: nothing read", async () => {
    const d = deps(world(), { session: async () => ({ userId: V, token: "tok-b" }) });
    expect(await reconcile(d, U)).toEqual({ kind: "account-changed" });
    expect(d.calls).toEqual([]);
  });
  test("account switched during the read: no result", async () => {
    let n = 0;
    const d = deps(world(), { session: async () => (n++ === 0 ? { userId: U, token: "tok-a" } : { userId: V, token: "tok-b" }) });
    expect(await reconcile(d, U)).toEqual({ kind: "account-changed" });
  });
  test.each(["agenda", "booking", "payment", "status", "taps"])("a failing %s read → failed", async (which) => {
    const boom = async () => { throw new Error("x"); };
    const o: Partial<ReconcileDeps> = which === "agenda" ? { readMyHolds: boom } : which === "booking" ? { readBooking: boom }
      : which === "payment" ? { readPayment: boom } : which === "status" ? { readStatus: boom } : { unresolvedTaps: boom };
    expect(await reconcile(deps(world(), o), U)).toEqual({ kind: "failed" });
  });
  test("a hold whose booking can't be read is uncertain", async () => {
    const w = world(); w.bookings.b1 = null;
    expect(done(await reconcile(deps(w), U)).certain).toBe(false);
  });
  test("a tap in flight on a booking no longer waiting is still uncertain", async () => {
    const w = world([]); w.taps = ["p-old"];
    const r = done(await reconcile(deps(w), U));
    expect(r.certain).toBe(false);
    expect(r.rows[0].why).toBe("tap-unresolved");
  });
  test("no hold and no tap → certain, nothing payable", async () => {
    expect(done(await reconcile(deps(world([])), U))).toMatchObject({ certain: true, rows: [] });
  });
});

describe("confirm: reset only under the store's queue, after a second equal check", () => {
  test("damaged + certain + unchanged → reset; the gate reads again", async () => {
    await damaged();
    await expect(store.get(U, "b1")).rejects.toThrow();
    const d = deps(world());
    const r = done(await reconcile(d, U));
    expect(await confirmRecovery(d, store, r)).toBe("reset");
    expect(await store.get(U, "b1")).toBeNull();
  });
  test("uncertain review can't be confirmed; nothing read again, record kept", async () => {
    const k = await damaged();
    const w = world(); w.statuses["p-b1"] = status({ state: "payment_open" });
    const d = deps(w);
    const r = done(await reconcile(d, U));
    const before = d.calls.length;
    expect(await confirmRecovery(d, store, r)).toBe("uncertain");
    expect(d.calls.length).toBe(before);
    expect(mem[k]).toBe("{not json");
  });
  test("a readable record is never touched", async () => {
    await store.mark(U, "b1", EX);
    const d = deps(world());
    const r = done(await reconcile(d, U));
    expect(await confirmRecovery(d, store, r)).toBe("not-damaged");
    expect(await store.get(U, "b1")).not.toBeNull();
  });
  test("stale review → refused", async () => {
    const k = await damaged();
    let t = 0;
    const d = deps(world(), { now: () => t });
    const r = done(await reconcile(d, U));
    t = PAYMENT_REVIEW_FRESH_MS + 1;
    expect(await confirmRecovery(d, store, r)).toBe("stale");
    expect(mem[k]).toBe("{not json");
  });
  test("offline at confirm → refused, record kept", async () => {
    const k = await damaged();
    let on = true;
    const d = deps(world(), { isOnline: () => on });
    const r = done(await reconcile(d, U));
    on = false;
    expect(await confirmRecovery(d, store, r)).toBe("offline");
    expect(mem[k]).toBe("{not json");
  });
  test("account switched before confirm → refused", async () => {
    const k = await damaged();
    let who = U;
    const d = deps(world(), { session: async () => ({ userId: who, token: `tok-${who}` }) });
    const r = done(await reconcile(d, U));
    who = V;
    expect(await confirmRecovery(d, store, r)).toBe("account-changed");
    expect(mem[k]).toBe("{not json");
  });
  test("another account's damaged record is not affected", async () => {
    await damaged(U); const kb = await damaged(V);
    const d = deps(world());
    expect(await confirmRecovery(d, store, done(await reconcile(d, U)))).toBe("reset");
    expect(mem[kb]).toBe("{not json");
  });
});

describe("concurrent payment", () => {
  test("an attempt started on the server (another device) between review and confirm → refused", async () => {
    const k = await damaged();
    const w = world();
    const d = deps(w);
    const r = done(await reconcile(d, U));
    w.statuses["p-b1"] = status({ state: "payment_open", attempt: { status: "open", outcome: null, attemptNo: 1 } });
    expect(await confirmRecovery(d, store, r)).toBe("uncertain");
    expect(mem[k]).toBe("{not json");
  });
  test("a tap on this phone between review and confirm → refused", async () => {
    const k = await damaged();
    const w = world();
    const d = deps(w);
    const r = done(await reconcile(d, U));
    w.taps = ["p-b1"];
    expect(await confirmRecovery(d, store, r)).toBe("uncertain");
    expect(mem[k]).toBe("{not json");
  });
  test("a new hold made between review and confirm → changed (the player never saw it)", async () => {
    const k = await damaged();
    const w = world();
    const d = deps(w);
    const r = done(await reconcile(d, U));
    w.agenda.push(hold("b9")); w.bookings.b9 = booking("b9"); w.payments.b9 = payment("b9"); w.statuses["p-b9"] = status();
    expect(await confirmRecovery(d, store, r)).toBe("changed");
    expect(mem[k]).toBe("{not json");
  });
  test("an attempt that ended between review and confirm (nothing taken) → changed, check again", async () => {
    await damaged();
    const w = world();
    const d = deps(w);
    const r = done(await reconcile(d, U));
    w.statuses["p-b1"] = status({ attempt: { status: "failed", outcome: "declined", attemptNo: 1 }, noFeeTaken: true });
    expect(await confirmRecovery(d, store, r)).toBe("changed");
  });
  test("two confirms at once: one reset, the other finds nothing damaged", async () => {
    await damaged();
    const d = deps(world());
    const r = done(await reconcile(d, U));
    const out = await Promise.all([confirmRecovery(d, store, r), confirmRecovery(d, store, r)]);
    expect(out.sort()).toEqual(["not-damaged", "reset"]);
  });
  test("a mark written during the confirm waits for it, and survives", async () => {
    await damaged();
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const w = world();
    const base = deps(w);
    const r = done(await reconcile(base, U));
    const slow = { ...base, readMyHolds: async (a: { userId: string; token: string }) => { await gate; return base.readMyHolds(a); } };
    const c = confirmRecovery(slow, store, r);
    const m = store.mark(U, "b1", EX);
    release();
    expect(await c).toBe("reset");
    await m;
    expect(await store.get(U, "b1")).not.toBeNull();          // written after the reset, not wiped by it
  });
});

describe("duplicate payment", () => {
  test("a booking already paid (confirmed) is never offered for payment after recovery", async () => {
    await damaged();
    const w = world(["b1", "b2"]);
    w.agenda[1] = { ...w.agenda[1], status: "confirmed" };
    const d = deps(w);
    const r = done(await reconcile(d, U));
    expect(r.rows.map((x) => x.bookingId)).toEqual(["b1"]);
    expect(d.calls.some((c) => c.includes("b2"))).toBe(false);
  });
  test("paid on the server but booking not yet confirmed → stays blocked (no second payment)", async () => {
    const k = await damaged();
    const w = world(); w.statuses["p-b1"] = status({ state: "confirmed", paymentStatus: "paid" });
    const d = deps(w);
    const r = done(await reconcile(d, U));
    expect(r.certain).toBe(false);
    expect(await confirmRecovery(d, store, r)).toBe("uncertain");
    expect(mem[k]).toBe("{not json");
  });
  test("a failed attempt whose taking isn't known stays blocked (a retry could charge twice)", async () => {
    await damaged();
    const w = world(); w.statuses["p-b1"] = status({ attempt: { status: "failed", outcome: null, attemptNo: 1 }, noFeeTaken: false });
    expect(done(await reconcile(deps(w), U)).certain).toBe(false);
  });
});

describe("the phone's own payment taps are read strictly", () => {
  const ctl = (st: typeof storage) => new PayController({ storage: { ...st, getItemChecked: st.getItem }, post: async () => null, session: async () => null, newKey: () => "k", isOnline: () => true, now: () => 0 });
  test("a kept request key is an unresolved tap", async () => {
    const c = ctl(storage);
    await c.remember(U, "b1", "p-b1");
    const k = Object.keys(mem).find((x) => x.includes(U))!;
    mem[k] = JSON.stringify({ v: 2, userId: U, entries: [{ bookingId: "b1", paymentId: "p-b1", requestKey: "rk", savedAt: 1 }, { bookingId: "b2", paymentId: "p-b2", requestKey: null, savedAt: 1 }] });
    expect(await c.unresolvedTaps(U)).toEqual(["p-b1"]);
  });
  test("an unreadable payment record throws (never 'no taps')", async () => {
    const c = ctl(storage);
    await c.remember(U, "b1", "p-b1");
    const k = Object.keys(mem).find((x) => x.includes(U))!;
    mem[k] = "{bad";
    await expect(c.unresolvedTaps(U)).rejects.toThrow();
  });
  test("a storage error throws", async () => {
    const c = ctl({ ...storage, getItem: async () => { throw new Error("keystore"); } });
    await expect(c.unresolvedTaps(U)).rejects.toThrow();
  });
});

describe("the screen", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PaymentRecovery, RECOVERY_TEXT } = require("../components/PaymentRecovery") as typeof import("../components/PaymentRecovery");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ub = require("../lib/unverifiedBookings") as typeof import("../lib/unverifiedBookings");
  beforeEach(() => { ub.__useUnverifiedForTests?.(store); });

  test("check → shows bookings → resume → reset and gate reloaded", async () => {
    await damaged();
    const onRecovered = jest.fn();
    await render(<PaymentRecovery userId={U} bookingId="b1" onRecovered={onRecovered} deps={deps(world())} />);
    await fireEvent.press(screen.getByTestId("recovery-check"));
    await waitFor(() => expect(screen.getByTestId("recovery-certain")).toBeTruthy());
    expect(screen.getByText(/Club One · Court 2 · .* · \$20/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("recovery-resume"));
    await waitFor(() => expect(onRecovered).toHaveBeenCalledTimes(1));
    expect(screen.getByText(RECOVERY_TEXT.done)).toBeTruthy();
  });
  test("uncertain → no Resume button, payment stays paused", async () => {
    await damaged();
    const w = world(); w.statuses["p-b1"] = status({ state: "checking" });
    const onRecovered = jest.fn();
    await render(<PaymentRecovery userId={U} bookingId="b1" onRecovered={onRecovered} deps={deps(w)} />);
    await fireEvent.press(screen.getByTestId("recovery-check"));
    await waitFor(() => expect(screen.getByTestId("recovery-uncertain")).toBeTruthy());
    expect(screen.queryByTestId("recovery-resume")).toBeNull();
    expect(screen.getByText(RECOVERY_TEXT.uncertain)).toBeTruthy();
    expect(onRecovered).not.toHaveBeenCalled();
  });
  test("changed at confirm → told to check again, nothing unlocked", async () => {
    await damaged();
    const w = world();
    const onRecovered = jest.fn();
    await render(<PaymentRecovery userId={U} bookingId="b1" onRecovered={onRecovered} deps={deps(w)} />);
    await fireEvent.press(screen.getByTestId("recovery-check"));
    await waitFor(() => expect(screen.getByTestId("recovery-resume")).toBeTruthy());
    w.statuses["p-b1"] = status({ attempt: { status: "expired", outcome: null, attemptNo: 1 }, noFeeTaken: true });
    await fireEvent.press(screen.getByTestId("recovery-resume"));
    await waitFor(() => expect(screen.getByText(RECOVERY_TEXT.changed)).toBeTruthy());
    expect(onRecovered).not.toHaveBeenCalled();
    expect(screen.getByTestId("recovery-check")).toBeTruthy();
  });
  test("offline → paused", async () => {
    await render(<PaymentRecovery userId={U} bookingId="b1" onRecovered={jest.fn()} deps={deps(world(), { isOnline: () => false })} />);
    await fireEvent.press(screen.getByTestId("recovery-check"));
    await waitFor(() => expect(screen.getByText(RECOVERY_TEXT.offline)).toBeTruthy());
  });
});

