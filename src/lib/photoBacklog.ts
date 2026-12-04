/**
 * The photo moderation backlog shown to photo moderators on the admin home (WP8 M3, 3 Dec). With 0111 a new profile
 * photo waits for a moderator; without a visible count nobody knows photos are waiting.
 * Counts only: no player, no image. LATE_HOURS: the runbook's daily review, plus margin.
 */
export const LATE_HOURS = 24;

/** oldestHours null: an upload time could not be read, so the oldest wait is unknown (never shown as recent). */
export type Backlog = { count: number; oldestHours: number | null; late: boolean };

export function photoBacklog(rows: readonly { uploaded_at: string }[] | null | undefined, nowMs: number): Backlog {
  const list = rows ?? [];
  const times = list.map((r) => Date.parse(r.uploaded_at));
  const known = times.filter((t) => Number.isFinite(t));
  const oldestHours = list.length === 0 ? 0
    : known.length < times.length ? null
    : Math.max(0, Math.floor((nowMs - Math.min(...known)) / 3_600_000));
  // a known wait of a day or more is late; an unknown one is not claimed either way
  const late = known.length > 0 && Math.floor((nowMs - Math.min(...known)) / 3_600_000) >= LATE_HOURS;
  return { count: list.length, oldestHours, late };
}

/** "3 photos waiting for review · oldest 26 h" (no row: "No photos waiting for review"). */
export function backlogText(b: Backlog): string {
  if (b.count === 0) return "No photos waiting for review";
  const what = b.count === 1 ? "1 photo waiting for review" : `${b.count} photos waiting for review`;
  if (b.oldestHours === null) return `${what} · age unavailable`;
  return `${what} · oldest ${b.oldestHours < 1 ? "under 1 h" : `${b.oldestHours} h`}`;
}
