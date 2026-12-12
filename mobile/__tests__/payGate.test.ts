/**
 * WS2 (8 Dec): a recovered booking that could not be verified never reaches payment by ANY route. The record is
 * per account and survives restarts (UnverifiedBookings); the payment screen's own gate (payGate) decides from what it
 * reads now, whatever way the screen was reached; the booking's fee and its payment must agree.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
import { UnverifiedBookings, MARK_TTL_MS, MAX_MARKS, unverifiedKey } from "../lib/unverifiedBookings";
import { GATE_TEXT, gatedView, payGate, type MarkRead } from "../lib/payGate";
import type { MyBooking, MyPayment } from "../lib/myBookings";
import type { PayView } from "../lib/feePayment";
import type { Expect } from "../lib/reserve";

const COURT = "11111111-1111-4111-8111-111111111111";
const OTHER_COURT = "22222222-2222-4222-8222-222222222222";
const start = "2026-12-09T16:00:00.000Z", end = "2026-12-09T17:30:00.000Z";
const quote = { court_id: COURT, payment_mode: "fee_online", court_price: 30, platform_fee: 2 } as unknown as Expect["quote"];
const expect0: Expect = { clubId: "c1", courtId: COURT, start, end, quote };
const booking = (over: Partial<MyBooking> = {}): MyBooking => ({
  id: "b1", club_id: "c1", court_id: COURT, status: "pending", start_at: start, end_at: end, price_usd: 30, fee_usd: 2, hold_expires_at: null,
  club: { name: "Fee Club", slug: "fee", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_online" },
  court: { name: "Court 2", sport: "padel" }, ...over,
});
const payment = (over: Partial<MyPayment> = {}): MyPayment => ({ id: "p1", status: "pending", total_usd: 2, kind: "fee_only", provider: "whish", ...over });
const none: MarkRead = { kind: "read", mark: null };
const mark = (e: Expect = expect0): MarkRead => ({ kind: "read", mark: { v: 1, bookingId: "b1", expect: e, at: 0 } });

function memory() {
  const m = new Map<string, string>();
  let failReads = false;
  return {
    m, setFailReads: (v: boolean) => { failReads = v; },
    storage: {
      getItem: async (k: string) => { if (failReads) throw new Error("keystore"); return m.get(k) ?? null; },
      setItem: async (k: string, v: string) => { m.set(k, v); },
      removeItem: async (k: string) => { m.delete(k); },
    },
  };
}

describe("UnverifiedBookings (the record)", () => {
  it("is per account: another account on the same phone never sees it", async () => {
    const mem = memory(); const s = new UnverifiedBookings(mem.storage, () => 1000);
    await s.mark("alice", "b1", expect0);
    expect((await s.get("alice", "b1"))?.expect).toEqual(expect0);
    expect(await s.get("bob", "b1")).toBeNull();
    expect([...mem.m.keys()]).toEqual([unverifiedKey("alice")]);
  });
  it("survives a restart (a new store over the same storage)", async () => {
    const mem = memory();
    await new UnverifiedBookings(mem.storage, () => 1000).mark("alice", "b1", expect0);
    expect(await new UnverifiedBookings(mem.storage, () => 2000).get("alice", "b1")).not.toBeNull();
  });
  it("clear removes only that booking; the last one removes the key", async () => {
    const mem = memory(); const s = new UnverifiedBookings(mem.storage, () => 1000);
    await s.mark("alice", "b1", expect0); await s.mark("alice", "b2", expect0);
    await s.clear("alice", "b1");
    expect(await s.get("alice", "b1")).toBeNull();
    expect(await s.get("alice", "b2")).not.toBeNull();
    await s.clear("alice", "b2");
    expect(mem.m.size).toBe(0);
  });
  it("an unreadable storage is not 'no record': get throws (the screen fails closed)", async () => {
    const mem = memory(); const s = new UnverifiedBookings(mem.storage, () => 1000);
    await s.mark("alice", "b1", expect0);
    mem.setFailReads(true);
    await expect(s.get("alice", "b1")).rejects.toThrow();
  });
  it("a corrupted value is NOT 'nothing recorded' (review 10 Dec): reads and marks throw; expired or excess marks are dropped", async () => {
    const mem = memory(); let now = 0; const s = new UnverifiedBookings(mem.storage, () => now);
    mem.m.set(unverifiedKey("alice"), "{not json");
    await expect(s.get("alice", "b1")).rejects.toThrow();
    await expect(s.mark("alice", "b1", expect0)).rejects.toThrow();     // never written over
    expect(mem.m.get(unverifiedKey("alice"))).toBe("{not json");
    mem.m.delete(unverifiedKey("alice"));
    await s.mark("alice", "old", expect0);
    now = MARK_TTL_MS + 1;
    expect(await s.get("alice", "old")).toBeNull();
    for (let i = 0; i < MAX_MARKS + 5; i++) await s.mark("alice", `b${i}`, expect0);
    expect(JSON.parse(mem.m.get(unverifiedKey("alice"))!).marks).toHaveLength(MAX_MARKS);
    expect(await s.get("alice", `b${MAX_MARKS + 4}`)).not.toBeNull();   // the newest kept
  });
  it("concurrent marks for one account are serialised (none lost)", async () => {
    const mem = memory(); const s = new UnverifiedBookings(mem.storage, () => 1000);
    await Promise.all(["b1", "b2", "b3", "b4"].map((b) => s.mark("alice", b, expect0)));
    for (const b of ["b1", "b2", "b3", "b4"]) expect(await s.get("alice", b)).not.toBeNull();
  });
  it("account deletion forgets that account's marks only", async () => {
    const mem = memory(); const s = new UnverifiedBookings(mem.storage, () => 1000);
    await s.mark("alice", "b1", expect0); await s.mark("bob", "b9", expect0);
    await s.forgetAccount("alice");
    expect(await s.get("alice", "b1")).toBeNull();
    expect(await s.get("bob", "b9")).not.toBeNull();
  });
});

describe("payGate (the payment screen decides from what it reads now)", () => {
  it("an ordinary held fee booking with no record: open", () => {
    expect(payGate(booking(), payment(), none)).toEqual({ ok: true, clearMark: false });
  });
  it("until the record is read, nothing starts; an unreadable record stops payment", () => {
    expect(payGate(booking(), payment(), { kind: "loading" })).toEqual({ ok: false, reason: "loading" });
    expect(payGate(booking(), payment(), { kind: "unreadable" })).toEqual({ ok: false, reason: "mark-unreadable" });
  });
  it("recorded unverified and still different (court, time, price, fee, club, model): closed", () => {
    for (const b of [
      booking({ court_id: OTHER_COURT }), booking({ start_at: "2026-12-09T16:30:00.000Z" }), booking({ end_at: "2026-12-09T18:00:00.000Z" }),
      booking({ price_usd: 35 }), booking({ fee_usd: 3 }), booking({ club_id: "c2" }),
      booking({ club: { ...booking().club, payment_mode: "at_desk" } }),
    ]) expect(payGate(b, payment({ total_usd: b.fee_usd }), mark())).toEqual({ ok: false, reason: "not-verified" });
  });
  it("recorded unverified but now matching (the read had only failed): open, and the record is cleared", () => {
    expect(payGate(booking(), payment(), mark())).toEqual({ ok: true, clearMark: true });
  });
  it("the fee and the payment must agree, in cents, and be above zero", () => {
    expect(payGate(booking(), payment({ total_usd: 2.01 }), none)).toEqual({ ok: false, reason: "fee-mismatch" });
    expect(payGate(booking({ fee_usd: 0 }), payment({ total_usd: 0 }), none)).toEqual({ ok: false, reason: "fee-mismatch" });
    expect(payGate(booking({ fee_usd: null }), payment(), none)).toEqual({ ok: false, reason: "fee-mismatch" });
    expect(payGate(booking(), payment({ total_usd: null }), none)).toEqual({ ok: false, reason: "fee-mismatch" });
    expect(payGate(booking({ fee_usd: 1.1 }), payment({ total_usd: 1.1 }), none)).toEqual({ ok: true, clearMark: false });   // float noise
  });
  it("only a hold is paid for", () => {
    for (const s of ["confirmed", "cancelled", "expired", "something_new"]) expect(payGate(booking({ status: s }), payment(), none)).toEqual({ ok: false, reason: "not-held" });
  });
  it("a fee mismatch is reported even when the record cannot be read (both close the gate)", () => {
    expect(payGate(booking(), payment({ total_usd: 9 }), { kind: "unreadable" })).toEqual({ ok: false, reason: "fee-mismatch" });
  });
});

describe("gatedView (Pay and Continue taken away; Check and Release kept)", () => {
  const pay: PayView = { title: "Pay the booking fee to confirm", message: null, primary: "pay", primaryLabel: "Pay booking fee", canCheck: true, canAbandon: true, countdown: true, tone: "neutral" };
  const cont: PayView = { ...pay, title: "Payment in progress", primary: "continue", primaryLabel: "Continue payment", canCheck: true };
  const check: PayView = { ...pay, primary: "check", primaryLabel: "Check payment", canCheck: false };
  it("open gate: unchanged", () => { expect(gatedView(pay, { ok: true, clearMark: false })).toBe(pay); });
  it("not verified: no Pay, the reason said, Release kept", () => {
    const v = gatedView(pay, { ok: false, reason: "not-verified" });
    expect(v.primary).toBe("none");
    expect(v.message).toBe(GATE_TEXT["not-verified"]);
    expect(v.canAbandon).toBe(true);
    expect(v.tone).toBe("bad");
  });
  it("an open payment page is not reopened; it is checked instead", () => {
    const v = gatedView(cont, { ok: false, reason: "fee-mismatch" });
    expect(v.primary).toBe("check");
    expect(v.message).toBe(GATE_TEXT["fee-mismatch"]);
  });
  it("Check is never taken away", () => { expect(gatedView(check, { ok: false, reason: "not-verified" })).toBe(check); });
  it("not a hold any more: Check, never Pay", () => { expect(gatedView(pay, { ok: false, reason: "not-held" }).primary).toBe("check"); });
});
