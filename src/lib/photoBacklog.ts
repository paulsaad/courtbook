/**
 * The photo moderation backlog shown to photo moderators on the admin home (WP8 M3, 3 Dec). With 0111 a new profile
 * photo waits for a moderator; without a visible count nobody knows photos are waiting.
 * Counts only: no player, no image. LATE_HOURS: the runbook's daily review, plus margin.
 */
export const LATE_HOURS = 24;

export type Backlog = { count: number; oldestHours: number; late: boolean };

export function photoBacklog(rows: readonly { uploaded_at: string }[] | null | undefined, nowMs: number): Backlog {
  const times = (rows ?? []).map((r) => Date.parse(r.uploaded_at)).filter((t) => Number.isFinite(t));
  const oldest = times.length ? Math.min(...times) : nowMs;
  const oldestHours = Math.max(0, Math.floor((nowMs - oldest) / 3_600_000));
  return { count: (rows ?? []).length, oldestHours, late: (rows ?? []).length > 0 && oldestHours >= LATE_HOURS };
}

/** "3 photos waiting for review · oldest 26 h" (no row: "No photos waiting for review"). */
export function backlogText(b: Backlog): string {
  if (b.count === 0) return "No photos waiting for review";
  const what = b.count === 1 ? "1 photo waiting for review" : `${b.count} photos waiting for review`;
  return `${what} · oldest ${b.oldestHours < 1 ? "under 1 h" : `${b.oldestHours} h`}`;
}
