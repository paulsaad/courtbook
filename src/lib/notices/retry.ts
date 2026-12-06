/**
 * 0119: delivers notices that could not be written at the moment of the booking or game change (docs/notifications/
 * CONTRACT.md, "Delivery and retry"). Called by the deletion worker's scheduled run (every 15 minutes), within its own
 * budget, AFTER the deletion work and independent of it: whatever happens here never changes that run's status or
 * heartbeat (G2 monitors the deletion worker; notice delivery is monitored by its own Sentry reports and by the
 * notices_health check).
 *
 * Reports (fixed messages, codes only, never an account id):
 *   noticeRetryFailed     the retry could not run, or answered something malformed (code: the database or PostgREST
 *                         code, or function_missing / bad_result / probe_failed);
 *   noticeDeliveryFailed  on EVERY run while any notice is escalated (10 attempts, still retried), whichever path
 *                         escalated it (code: escalated, or alert_owed when an admin's in-app alert is not written yet);
 *   noticesWaiting        a notice has waited more than 30 minutes.
 * `admin` is the worker route's createAdminClient() (the service role): the only caller.
 * A missing function is "before 0119" ONLY when the queue table is missing too (review 5 Dec, finding 4): with the table
 * present, a missing function is a fault and is reported.
 */
export type NoticeRun = { delivered: number; superseded: number; dropped: number; retrying: number; escalated: number; unalerted: number; waiting: number; oldest_waiting_minutes: number };
type Answer = { data: unknown; error: { code?: string } | null; count?: number | null };
type Admin = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<Answer>;
  from: (table: string) => { select: (cols: string, opts: { count: "exact"; head: true }) => PromiseLike<Answer> };
};
type Report = (key: "noticeRetryFailed" | "noticeDeliveryFailed" | "noticesWaiting", code?: string) => Promise<void>;

export const NOTICE_BATCH = 100;
export const WAIT_ALERT_MINUTES = 30;
const MISSING_FUNCTION = new Set(["PGRST202", "42883"]);
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);
const FIELDS = ["delivered", "superseded", "dropped", "retrying", "escalated", "unalerted", "waiting", "oldest_waiting_minutes"] as const;

/** Every field present, a whole number, not negative; otherwise null (never read as zero). */
export function parseRun(data: unknown): NoticeRun | null {
  const row = Array.isArray(data) ? (data.length === 1 ? data[0] : null) : data;
  if (!row || typeof row !== "object") return null;
  const out: Partial<NoticeRun> = {};
  for (const f of FIELDS) {
    const v = (row as Record<string, unknown>)[f];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) return null;
    out[f] = v;
  }
  return out as NoticeRun;
}

export async function deliverNotices(admin: Admin, report: Report): Promise<{ ok: boolean; run?: NoticeRun; skipped?: true }> {
  const r = await admin.rpc("deliver_pending_notices", { p_limit: NOTICE_BATCH });   // the service-role client (the worker's)
  if (r.error) {
    if (r.error.code && MISSING_FUNCTION.has(r.error.code)) {
      // before 0119, or a fault? The queue table answers it.
      const probe = await admin.from("notice_outbox").select("id", { count: "exact", head: true });
      if (probe.error && probe.error.code && MISSING_TABLE.has(probe.error.code)) return { ok: true, skipped: true };
      await report("noticeRetryFailed", probe.error ? "probe_failed" : "function_missing");
      return { ok: false };
    }
    await report("noticeRetryFailed", r.error.code ?? "retry");
    return { ok: false };
  }
  const run = parseRun(r.data);
  if (!run) {
    await report("noticeRetryFailed", "bad_result");
    return { ok: false };
  }
  if (run.escalated > 0) await report("noticeDeliveryFailed", run.unalerted > 0 ? "alert_owed" : "escalated");
  if (run.waiting > 0 && run.oldest_waiting_minutes > WAIT_ALERT_MINUTES) await report("noticesWaiting", "over_30_min");
  return { ok: true, run };
}
