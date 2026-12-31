import * as Sentry from "@sentry/nextjs";

/**
 * Sentry cron monitor for the push sender (0.9.0, Paul 13 Dec: detect a scheduler that fails or stops entirely).
 *
 * Check-ins are sent only by a run that passed the bearer check AND found push enabled (`PUSH_ENABLED=1`): while push is
 * off nothing is sent, so no monitor exists and nothing can raise a false alarm. Once push is enabled:
 *   - every run sends `in_progress`, then `ok` (it ran: prepared, claimed, sent, recorded) or `error` (a step failed, or
 *     the sender is enabled but not configured);
 *   - a scheduler that stops calling the route (schedule removed, deployment broken, project paused) produces no
 *     check-in at all, which Sentry reports as a MISSED check-in after the margin below: the "stopped entirely" case.
 * The schedule mirrors `push-send` in vercel.json (activation step 3, #468): every minute, Pro's 1-minute jitter.
 * Check-ins carry the slug, status, duration and the SDK's environment only; with no DSN the SDK is off.
 * Alerting: one Sentry alert rule on this monitor (missed or error, 2 in a row), set up at activation (PUSH-SENDER.md §4).
 */
export const PUSH_MONITOR = "push-sender";
export const PUSH_SCHEDULE = "* * * * *";
export const PUSH_MONITOR_CONFIG = {
  schedule: { type: "crontab", value: PUSH_SCHEDULE },
  checkinMargin: 3,         // minutes: Pro's 1-minute jitter plus delivery slack; 3 silent minutes = missed
  maxRuntime: 2,            // minutes: the route stops at 60 s (maxDuration)
  timezone: "Etc/UTC",
  failureIssueThreshold: 2, // two failed or missed runs in a row open an issue (one blip is retried by the next run)
  recoveryThreshold: 1,
} as const;

/** Never lets monitoring break or delay a run beyond the flush. */
export function startPushCheckIn(): string | undefined {
  try {
    return Sentry.captureCheckIn({ monitorSlug: PUSH_MONITOR, status: "in_progress" }, PUSH_MONITOR_CONFIG);
  } catch {
    return undefined;
  }
}

export async function finishPushCheckIn(checkInId: string | undefined, ok: boolean, startedAt: number): Promise<void> {
  try {
    Sentry.captureCheckIn({
      ...(checkInId ? { checkInId } : {}),
      monitorSlug: PUSH_MONITOR,
      status: ok ? "ok" : "error",
      duration: (Date.now() - startedAt) / 1000,
    });
    await Sentry.flush(2000);   // a server function may be frozen as soon as it has answered: send first
  } catch {
    /* monitoring is best effort */
  }
}

/** A run is healthy when prepare answered (or another run held the lock) and no step reported a failure. */
export function runHealthy(run: { prepared: unknown } | null, failures: number): boolean {
  return !!run && run.prepared !== null && failures === 0;
}
