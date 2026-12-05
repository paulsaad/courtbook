import { describe, expect, it, vi } from "vitest";
import { deliverNotices } from "./retry";

const row = (o: Partial<Record<string, number>> = {}) => ({ delivered: 0, superseded: 0, dropped: 0, retrying: 0, failed: 0, waiting: 0, oldest_waiting_minutes: 0, ...o });
const rpcWith = (res: { data: unknown; error: { code?: string } | null }) => ({ rpc: vi.fn(async () => res) });

describe("deliverNotices (0119 retry, called by the scheduled worker)", () => {
  it("calls deliver_pending_notices with the batch and returns the counts", async () => {
    const rpc = rpcWith({ data: [row({ delivered: 3, superseded: 1 })], error: null });
    const report = vi.fn(async () => {});
    const out = await deliverNotices(rpc, report);
    expect(rpc.rpc).toHaveBeenCalledWith("deliver_pending_notices", { p_limit: 100 });
    expect(out).toEqual({ ok: true, run: row({ delivered: 3, superseded: 1 }) });
    expect(report).not.toHaveBeenCalled();
  });
  it("before 0119 (function missing): nothing to do, no report", async () => {
    for (const code of ["PGRST202", "42883"]) {
      const report = vi.fn(async () => {});
      expect(await deliverNotices(rpcWith({ data: null, error: { code } }), report)).toEqual({ ok: true, skipped: true });
      expect(report).not.toHaveBeenCalled();
    }
  });
  it("a failed call is reported with its code only", async () => {
    const report = vi.fn(async () => {});
    expect(await deliverNotices(rpcWith({ data: null, error: { code: "57014" } }), report)).toEqual({ ok: false });
    expect(report).toHaveBeenCalledWith("noticeRetryFailed", "57014");
  });
  it("an empty answer is a failure, not success", async () => {
    const report = vi.fn(async () => {});
    expect((await deliverNotices(rpcWith({ data: [], error: null }), report)).ok).toBe(false);
    expect(report).toHaveBeenCalledWith("noticeRetryFailed", "no_result");
  });
  it("a notice that failed every attempt raises noticeDeliveryFailed", async () => {
    const report = vi.fn(async () => {});
    await deliverNotices(rpcWith({ data: [row({ failed: 1 })], error: null }), report);
    expect(report).toHaveBeenCalledWith("noticeDeliveryFailed", "attempts_exhausted");
  });
  it("a notice waiting more than 30 minutes raises noticesWaiting; 30 or less does not", async () => {
    const r1 = vi.fn(async () => {});
    await deliverNotices(rpcWith({ data: [row({ waiting: 2, oldest_waiting_minutes: 31 })], error: null }), r1);
    expect(r1).toHaveBeenCalledWith("noticesWaiting", "over_30_min");
    const r2 = vi.fn(async () => {});
    await deliverNotices(rpcWith({ data: [row({ waiting: 2, oldest_waiting_minutes: 30 })], error: null }), r2);
    expect(r2).not.toHaveBeenCalled();
  });
});
