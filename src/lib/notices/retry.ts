/**
 * 0119: delivers booking notices that could not be written at the moment of the booking change (docs/notifications/
 * CONTRACT.md, "Delivery and retry"). Called by the deletion worker's scheduled run (every 15 minutes), within its own
 * budget, AFTER the deletion work and independent of it: whatever happens here never changes that run's status or
 * heartbeat (G2 monitors the deletion worker; notice delivery is monitored by its own Sentry reports and by the
 * notices_health check).
 *
 * Reports (fixed messages, codes only, never an account id):
 *   noticeRetryFailed     the retry call itself failed (code: the database or PostgREST code);
 *   noticeDeliveryFailed  at least one notice failed all 10 attempts this run (admins also get an in-app notice);
 *   noticesWaiting        a notice has waited more than 30 minutes.
 * Before 0119 is applied there is nothing to deliver: a missing function is not a problem.
 */
export type NoticeRun = { delivered: number; superseded: number; dropped: number; retrying: number; failed: number; waiting: number; oldest_waiting_minutes: number };
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
type Report = (key: "noticeRetryFailed" | "noticeDeliveryFailed" | "noticesWaiting", code?: string) => Promise<void>;

export const NOTICE_BATCH = 100;
export const WAIT_ALERT_MINUTES = 30;
const MISSING = new Set(["PGRST202", "42883"]);   // 0119 not applied yet

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export async function deliverNotices(admin: { rpc: Rpc }, report: Report): Promise<{ ok: boolean; run?: NoticeRun; skipped?: true }> {
  const r = await admin.rpc("deliver_pending_notices", { p_limit: NOTICE_BATCH });   // the service-role client (the worker's)
  if (r.error) {
    if (r.error.code && MISSING.has(r.error.code)) return { ok: true, skipped: true };
    await report("noticeRetryFailed", r.error.code ?? "retry");
    return { ok: false };
  }
  const row = (Array.isArray(r.data) ? r.data[0] : r.data) as Record<string, unknown> | null | undefined;
  if (!row || typeof row !== "object") {
    await report("noticeRetryFailed", "no_result");
    return { ok: false };
  }
  const run: NoticeRun = {
    delivered: num(row.delivered), superseded: num(row.superseded), dropped: num(row.dropped), retrying: num(row.retrying),
    failed: num(row.failed), waiting: num(row.waiting), oldest_waiting_minutes: num(row.oldest_waiting_minutes),
  };
  if (run.failed > 0) await report("noticeDeliveryFailed", "attempts_exhausted");
  if (run.waiting > 0 && run.oldest_waiting_minutes > WAIT_ALERT_MINUTES) await report("noticesWaiting", "over_30_min");
  return { ok: true, run };
}
