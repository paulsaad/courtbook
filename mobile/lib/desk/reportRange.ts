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

/** WS8 (pilot campaign): named periods in CLUB-local days, inclusive. A week runs Monday to Sunday (ISO). "This week" and
 *  "This month" end today (days ahead have no money yet). Pure: `today` is the club's local date. */
export type Preset = "today" | "yesterday" | "this_week" | "last_week" | "this_month" | "last_month";
export const PRESET_LABEL: Record<Preset, string> = { today: "Today", yesterday: "Yesterday", this_week: "This week", last_week: "Last week", this_month: "This month", last_month: "Last month" };
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export function presetRange(p: Preset, today: string): { from: string; to: string } {
  const isoDow = ((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;   // 1 = Monday
  const monday = shift(today, 1 - isoDow);
  const first = `${today.slice(0, 8)}01`;
  switch (p) {
    case "today": return { from: today, to: today };
    case "yesterday": { const y = shift(today, -1); return { from: y, to: y }; }
    case "this_week": return { from: monday, to: today };
    case "last_week": return { from: shift(monday, -7), to: shift(monday, -1) };
    case "this_month": return { from: first, to: today };
    case "last_month": { const end = shift(first, -1); return { from: `${end.slice(0, 8)}01`, to: end }; }
  }
}
