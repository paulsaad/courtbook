import { describe, expect, it, vi } from "vitest";
import { deliverNotices, parseRun } from "./retry";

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
