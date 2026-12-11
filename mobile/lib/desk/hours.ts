/**
 * Opening hours and recurring closures, set from the phone (Paul, 10 Dec: managers and owners, on the app and the
 * website, with the same backend rules). Every rule is the database's (draft 0143 club_set_hours, staff_block_series):
 * this file only shapes what the screen edits into the exact arguments the website sends, checks the obvious before
 * sending (so the manager is told at once), and turns answers into words. The server decides again on every call.
 *
 * Changing hours is always two steps, as on the website:
 *   1. a dry run (p_dry_run = true): nothing is kept; the answer lists the bookings the change would leave outside the
 *      new hours (they are never cancelled or moved);
 *   2. the real call with p_ack_bookings = that number. If bookings changed in between, the server refuses
 *      (bookings_outside_new_hours) and nothing changes: the screen runs the dry run again.
 */
export type Interval = { open: string; close: string };                 // "HH:MM", close may be "24:00"
export type Week = Record<1 | 2 | 3 | 4 | 5 | 6 | 7, Interval[]>;     // ISO weekday 1 = Monday; [] = closed that day
export type DateRule = { date: string; closed: true; note?: string } | { date: string; intervals: Interval[]; note?: string } | { date: string; clear: true };

export const WEEKDAYS: { d: 1 | 2 | 3 | 4 | 5 | 6 | 7; name: string }[] = [
  { d: 1, name: "Monday" }, { d: 2, name: "Tuesday" }, { d: 3, name: "Wednesday" }, { d: 4, name: "Thursday" },
  { d: 5, name: "Friday" }, { d: 6, name: "Saturday" }, { d: 7, name: "Sunday" },
];

const HHMM = /^(\d{2}):(\d{2})$/;
/** Minutes for "HH:MM" exactly as the database's hhmm_minutes reads it; null when it would refuse (bad_time). */
export function minutes(t: string, closing: boolean): number | null {
  const m = HHMM.exec(t);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (mi > 59 || h > 24 || (h === 24 && (mi !== 0 || !closing))) return null;
  return h * 60 + mi;
}
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** The week as the server returns it (club_hours_week) → the editor's model. */
export function weekFromRows(rows: { isodow: number; open_min: number | null; close_min: number | null }[]): Week {
  const w: Week = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
  for (const r of rows) {
    if (r.isodow < 1 || r.isodow > 7 || r.open_min === null || r.close_min === null) continue;
    w[r.isodow as 1].push({ open: hhmm(r.open_min), close: hhmm(r.close_min) });
  }
  for (const d of WEEKDAYS) w[d.d].sort((a, b) => a.open.localeCompare(b.open));
  return w;
}

/** What would the server refuse? Checked before sending so the manager sees it at once; the server checks again. */
export function intervalsProblem(list: Interval[]): string | null {
  const ms: [number, number][] = [];
  for (const iv of list) {
    const o = minutes(iv.open, false), c = minutes(iv.close, true);
    if (o === null || c === null) return "Use times like 08:00 or 23:30 (24:00 for midnight closing).";
    if (o >= c) return `${iv.open}–${iv.close}: the closing time must be after the opening time.`;
    ms.push([o, c]);
  }
  ms.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ms.length; i++) if (ms[i][0] < ms[i - 1][1]) return `${hhmm(ms[i][0])} starts before ${hhmm(ms[i - 1][1])}: periods of one day can't overlap.`;
  return null;
}
export function weekProblem(w: Week): string | null {
  for (const d of WEEKDAYS) { const p = intervalsProblem(w[d.d]); if (p) return `${d.name}: ${p}`; }
  const n = WEEKDAYS.reduce((k, d) => k + w[d.d].length, 0);
  if (n > 42) return "At most 6 periods a day.";
  // an empty list means "no weekly schedule" to the server (back to the club's single opening pair), NOT "closed every
  // day": never sent from here. Closing for a while is done with dates.
  if (n === 0) return "The club must open on at least one day. To close for a while, close specific dates instead.";
  return null;
}

/** p_weekly for club_set_hours: every interval of the week (never empty: weekProblem refuses that first). */
export function weeklyArg(w: Week): { isodow: number; open: string; close: string }[] {
  return WEEKDAYS.flatMap((d) => w[d.d].map((iv) => ({ isodow: d.d, open: iv.open, close: iv.close })));
}
export function datesArg(rules: DateRule[]): DateRule[] {
  return rules.map((r) => ("clear" in r ? { date: r.date, clear: true as const } : "closed" in r ? { date: r.date, closed: true as const, ...(r.note?.trim() ? { note: r.note.trim() } : {}) }
    : { date: r.date, intervals: r.intervals, ...(r.note?.trim() ? { note: r.note.trim() } : {}) }));
}
export function dateRuleProblem(r: DateRule, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return "Pick a date.";
  if (r.date < today) return "That date has passed.";
  if ("intervals" in r) return r.intervals.length ? intervalsProblem(r.intervals) : "Add at least one period, or mark the day closed.";
  return null;
}

/** Recurring closure (staff_block_series): weekly, on chosen courts, for up to 26 weeks. */
export type Series = { courts: string[]; isodow: number; start: string; end: string; from: string; until: string; reason: string };
export function seriesProblem(s: Series, today: string): string | null {
  if (!s.courts.length) return "Choose at least one court.";
  if (s.courts.length > 20) return "At most 20 courts in one series.";
  const a = minutes(s.start, false), b = minutes(s.end, true);
  if (a === null || b === null) return "Use times like 08:00 or 23:30.";
  if (a >= b) return "The end must be after the start.";
  if (!s.reason.trim()) return "Give a reason (players see the court as closed).";
  if (s.reason.trim().length > 80) return "Keep the reason under 80 characters.";
  if (s.from < today) return "The first date has passed.";
  if (s.until < s.from) return "The last date is before the first.";
  const days = (Date.parse(`${s.until}T00:00:00Z`) - Date.parse(`${s.from}T00:00:00Z`)) / 86_400_000;
  if (days > 7 * 26) return "At most 26 weeks in one series.";
  return null;
}
export function seriesArgs(clubId: string, s: Series, dryRun: boolean) {
  return { p_club: clubId, p_courts: [...new Set(s.courts)].sort(), p_isodow: s.isodow, p_start: s.start, p_end: s.end, p_from: s.from, p_until: s.until, p_reason: s.reason.trim(), p_dry_run: dryRun };
}

export type OutsideRow = { booking_id: string; court_name: string; start_at: string; end_at: string; status: string; name: string | null; verdict: string };
export type SeriesRow = { on_date: string; court_id: string; start_at: string; end_at: string; outcome: string; booking_id: string | null; series_id: string | null };

/** A dry run of a series: what is in the way (anything but ok / past refuses the whole series). */
export function seriesVerdict(rows: SeriesRow[]): { create: number; past: number; blocked: SeriesRow[] } {
  return { create: rows.filter((r) => r.outcome === "ok" || r.outcome === "created").length, past: rows.filter((r) => r.outcome === "past").length,
    blocked: rows.filter((r) => !["ok", "created", "past"].includes(r.outcome)) };
}

const TEXT: Record<string, string> = {
  bad_hours: "The server didn't accept these hours. Check the times and try again.",
  bad_time: "Use times like 08:00 or 23:30 (24:00 for midnight closing).",
  hours_overlap: "Two periods of the same day overlap.",
  too_many: "Too many periods or dates in one change.",
  date_in_past: "A date in the change has already passed.",
  date_too_far: "Dates can be set up to 400 days ahead.",
  bookings_outside_new_hours: "Bookings changed since the check. Check again before saving.",
  bad_series: "The recurring closure isn't valid (day, times, dates or courts).",
  series_conflicts: "Something is in the way on at least one date (a booking, another closure, or closed hours). Nothing was created.",
  series_empty: "No date of this series can be created: they have passed or are already closed. Nothing was created.",
  reason_required: "Give a reason.",
  court_not_found: "One of the courts isn't active at this club any more.",
  outside_opening_hours: "Part of this closure is outside the opening hours.",
  not_on_grid: "The times aren't on the club's booking grid.",
  bad_duration: "That length isn't allowed for this club.",
  forbidden: "Only managers and owners can change hours.",
};
export function hoursErrorText(code: string | undefined): string {
  if (code) for (const k of Object.keys(TEXT)) if (code.includes(k)) return TEXT[k];
  return "That didn't work. Nothing was changed. Try again.";
}
