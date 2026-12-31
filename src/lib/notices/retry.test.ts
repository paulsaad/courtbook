import { describe, expect, it, vi } from "vitest";
import { deliverNotices, parseRun, recoverConfirmations, RECOVERY_MAX } from "./retry";

const row = (o: Record<string, unknown> = {}) => ({ delivered: 0, superseded: 0, dropped: 0, retrying: 0, escalated: 0, unalerted: 0, waiting: 0, oldest_waiting_minutes: 0, ...o });
type A = { data: unknown; error: { code?: string } | null; count?: number | null };
const client = (rpc: A, probe: A = { data: null, count: null, error: { code: "PGRST205" } }) => {
  const c = { rpc: vi.fn(async () => rpc), from: vi.fn(() => ({ select: vi.fn(async () => probe) })) };
  return c;
};

describe("deliverNotices (0119 retry, called by the scheduled worker)", () => {
  it("calls deliver_pending_notices with the batch and returns the counts", async () => {
    const c = client({ data: [row({ delivered: 3, superseded: 1 })], error: null });
    const report = vi.fn(async () => {});
    expect(await deliverNotices(c, report)).toEqual({ ok: true, run: row({ delivered: 3, superseded: 1 }) });
    expect(c.rpc).toHaveBeenCalledWith("deliver_pending_notices", { p_limit: 100 });
    expect(report).not.toHaveBeenCalled();
  });
  it("before 0119 (function AND queue table missing): nothing to do, no report", async () => {
    for (const code of ["PGRST202", "42883"]) for (const tableCode of ["PGRST205", "42P01"]) {
      const report = vi.fn(async () => {});
      expect(await deliverNotices(client({ data: null, error: { code } }, { data: null, error: { code: tableCode } }), report)).toEqual({ ok: true, skipped: true });
      expect(report).not.toHaveBeenCalled();
    }
  });
  it("after 0119 (queue table present) a missing function is a fault (finding 4)", async () => {
    const report = vi.fn(async () => {});
    expect(await deliverNotices(client({ data: null, error: { code: "PGRST202" } }, { data: null, count: 0, error: null }), report)).toEqual({ ok: false });
    expect(report).toHaveBeenCalledWith("noticeRetryFailed", "function_missing");
  });
  it("a probe that fails for another reason is reported, not taken as 'before 0119'", async () => {
    const report = vi.fn(async () => {});
    expect(await deliverNotices(client({ data: null, error: { code: "PGRST202" } }, { data: null, error: { code: "57014" } }), report)).toEqual({ ok: false });
    expect(report).toHaveBeenCalledWith("noticeRetryFailed", "probe_failed");
  });
  it("a failed call is reported with its code only", async () => {
    const report = vi.fn(async () => {});
    expect(await deliverNotices(client({ data: null, error: { code: "57014" } }), report)).toEqual({ ok: false });
    expect(report).toHaveBeenCalledWith("noticeRetryFailed", "57014");
  });
  it("malformed statistics are a failure, never zeros (finding 4)", async () => {
    for (const data of [[], null, [row(), row()], [row({ escalated: "1" })], [row({ waiting: -1 })], [row({ delivered: 1.5 })], [{ delivered: 0 }], [row({ unalerted: null })]]) {
      const report = vi.fn(async () => {});
      expect((await deliverNotices(client({ data, error: null }), report)).ok).toBe(false);
      expect(report).toHaveBeenCalledWith("noticeRetryFailed", "bad_result");
    }
    expect(parseRun([row()])).toEqual(row());
  });
  it("escalated notices are reported on every run, with alert_owed while an admin alert is not written", async () => {
    const r1 = vi.fn(async () => {});
    await deliverNotices(client({ data: [row({ escalated: 2 })], error: null }), r1);
    expect(r1).toHaveBeenCalledWith("noticeDeliveryFailed", "escalated");
    const r2 = vi.fn(async () => {});
    await deliverNotices(client({ data: [row({ escalated: 1, unalerted: 1 })], error: null }), r2);
    expect(r2).toHaveBeenCalledWith("noticeDeliveryFailed", "alert_owed");
  });
  it("a notice waiting more than 30 minutes raises noticesWaiting; 30 or less does not", async () => {
    const r1 = vi.fn(async () => {});
    await deliverNotices(client({ data: [row({ waiting: 2, oldest_waiting_minutes: 31 })], error: null }), r1);
    expect(r1).toHaveBeenCalledWith("noticesWaiting", "over_30_min");
    const r2 = vi.fn(async () => {});
    await deliverNotices(client({ data: [row({ waiting: 2, oldest_waiting_minutes: 30 })], error: null }), r2);
    expect(r2).not.toHaveBeenCalled();
  });
});

describe("recoverConfirmations (0123, called by the scheduled worker after deliverNotices)", () => {
  const ID = (n: number) => `c1230000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const HEALTH_OK = { data: [{ recovered_24h: 1, queued_pending: 0, owed_now: 0 }], error: null };
  // answers recover_booking_confirmation from `seq` in order (then null), and booking_confirmation_health with `health`
  const recovering = (seq: A[], health: A = HEALTH_OK, probe: A = { data: null, count: null, error: { code: "PGRST205" } }, missed: A = { data: 0, error: null }) => {
    let i = 0;
    return {
      rpc: vi.fn(async (fn: string) => fn === "booking_confirmation_health" ? health : fn === "note_missed_confirmations" ? missed : (seq[i++] ?? { data: null, error: null })),
      from: vi.fn(() => ({ select: vi.fn(async () => probe) })),
    };
  };
  const far = () => Date.now() + 60_000;
  it("loops one booking per call until nothing is owed, then reads the health once", async () => {
    const c = recovering([{ data: ID(1), error: null }, { data: ID(2), error: null }]);
    const report = vi.fn(async () => {});
    expect(await recoverConfirmations(c, report, far())).toEqual({ ok: true, run: { recovered: 2, owed: 0, missed: 0 } });
    expect(c.rpc.mock.calls.map((x) => x[0])).toEqual(["recover_booking_confirmation", "recover_booking_confirmation", "recover_booking_confirmation", "booking_confirmation_health", "note_missed_confirmations"]);
    expect(c.rpc).toHaveBeenCalledWith("recover_booking_confirmation", { p_profile: null });
    expect(report).toHaveBeenCalledWith("confirmationsRecovered", "recovered");
    expect(report).toHaveBeenCalledTimes(1);
  });
  it("nothing owed: no report", async () => {
    const report = vi.fn(async () => {});
    expect(await recoverConfirmations(recovering([]), report, far())).toEqual({ ok: true, run: { recovered: 0, owed: 0, missed: 0 } });
    expect(report).not.toHaveBeenCalled();
  });
  it("stops at RECOVERY_MAX per run", async () => {
    const c = recovering(Array.from({ length: RECOVERY_MAX + 5 }, (_, n) => ({ data: ID(n), error: null })));
    const r = await recoverConfirmations(c, vi.fn(async () => {}), far());
    expect(r.run?.recovered).toBe(RECOVERY_MAX);
    expect(c.rpc.mock.calls.filter((x) => x[0] === "recover_booking_confirmation")).toHaveLength(RECOVERY_MAX);
  });
  it("starts no call once its time is up", async () => {
    let t = 0;
    const c = recovering(Array.from({ length: 10 }, (_, n) => ({ data: ID(n), error: null })));
    c.rpc.mockImplementation(async (fn: string) => { t += 400; return fn === "booking_confirmation_health" ? HEALTH_OK : fn === "note_missed_confirmations" ? { data: 0, error: null } : { data: ID(t), error: null }; });
    const r = await recoverConfirmations(c, vi.fn(async () => {}), 1_000, () => t);
    expect(r.run?.recovered).toBe(3);   // t = 0, 400, 800 start; 1200 does not
  });
  it("a confirmation still owed after the run is reported (a stuck booking is never silent)", async () => {
    const report = vi.fn(async () => {});
    const r = await recoverConfirmations(recovering([], { data: [{ recovered_24h: 0, queued_pending: 0, owed_now: 2 }], error: null }), report, far());
    expect(r).toEqual({ ok: true, run: { recovered: 0, owed: 2, missed: 0 } });
    expect(report).toHaveBeenCalledWith("confirmationsOwed", "owed");
  });
  it("before 0123 (function AND ledger table missing): nothing to do, no report, no health read", async () => {
    for (const code of ["PGRST202", "42883"]) {
      const c = recovering([{ data: null, error: { code } }]);
      const report = vi.fn(async () => {});
      expect(await recoverConfirmations(c, report, far())).toEqual({ ok: true, skipped: true });
      expect(report).not.toHaveBeenCalled();
      expect(c.rpc).not.toHaveBeenCalledWith("booking_confirmation_health", {});
    }
  });
  it("after 0123 (ledger table present) a missing function is a fault", async () => {
    const report = vi.fn(async () => {});
    expect(await recoverConfirmations(recovering([{ data: null, error: { code: "PGRST202" } }], HEALTH_OK, { data: null, count: 0, error: null }), report, far())).toEqual({ ok: false });
    expect(report).toHaveBeenCalledWith("confirmationRecoveryFailed", "function_missing");
  });
  it("a failing call is reported by code; what was already recovered is still reported", async () => {
    const report = vi.fn(async () => {});
    expect(await recoverConfirmations(recovering([{ data: ID(1), error: null }, { data: null, error: { code: "57014" } }]), report, far())).toEqual({ ok: false });
    expect(report.mock.calls).toEqual([["confirmationRecoveryFailed", "57014"], ["confirmationsRecovered", "recovered"]]);
  });
  it("a malformed answer or health is a failure, never zeros", async () => {
    for (const bad of [{ data: 7, error: null }, { data: "not-a-uuid", error: null }, { data: [ID(1)], error: null }]) {
      const report = vi.fn(async () => {});
      expect(await recoverConfirmations(recovering([bad]), report, far())).toEqual({ ok: false });
      expect(report).toHaveBeenCalledWith("confirmationRecoveryFailed", "bad_result");
    }
    for (const h of [{ data: [{ owed_now: "0" }], error: null }, { data: [], error: null }, { data: null, error: null }, { data: null, error: { code: "42501" } }]) {
      const report = vi.fn(async () => {});
      expect(await recoverConfirmations(recovering([], h), report, far())).toEqual({ ok: false });
      expect(report).toHaveBeenCalledWith("confirmationRecoveryFailed", h.error?.code ?? "bad_result");
    }
  });
  it("a booking that could no longer be confirmed (it started) is reported once, as recorded by the database", async () => {
    const report = vi.fn(async () => {});
    expect(await recoverConfirmations(recovering([], HEALTH_OK, undefined, { data: 2, error: null }), report, far())).toEqual({ ok: true, run: { recovered: 0, owed: 0, missed: 2 } });
    expect(report).toHaveBeenCalledWith("confirmationsMissed", "missed");
  });
  it("noting missed confirmations fails or answers garbage: a failure, never zero", async () => {
    for (const m of [{ data: null, error: { code: "42501" } }, { data: "2", error: null }]) {
      const report = vi.fn(async () => {});
      expect(await recoverConfirmations(recovering([], HEALTH_OK, undefined, m), report, far())).toEqual({ ok: false });
      expect(report).toHaveBeenCalledWith("confirmationRecoveryFailed", m.error?.code ?? "bad_result");
    }
  });
});
