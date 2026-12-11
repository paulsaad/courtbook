/**
 * A custom report period, checked before it is asked of the server (which checks again: bad_range, range_too_long).
 * Days are the CLUB's local dates (YYYY-MM-DD). Up to 93 days, as club_usage_report and club_period_report allow.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const valid = (d: string) => DAY.test(d) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;

export function checkRange(from: string, to: string, today: string): string | null {
  if (!valid(from) || !valid(to)) return "Write both days as year-month-day, e.g. 2026-12-01.";
  if (to < from) return "The last day is before the first day.";
  if (from > today) return "The first day is in the future.";
  const days = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
  if (days > 93) return `That is ${days} days; a report covers at most 93.`;
  return null;
}
