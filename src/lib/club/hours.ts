/** 0.9.0 opening hours (draft 0143): minutes after local midnight; 1440 = 24:00. Pure helpers for the settings screen. */
export type Interval = { open: number; close: number };
export type Week = Record<number, Interval[]>;   // ISO weekday 1 (Monday) … 7 (Sunday)

export const WEEKDAYS: { iso: number; label: string; short: string }[] = [
  { iso: 1, label: "Monday", short: "Mon" }, { iso: 2, label: "Tuesday", short: "Tue" }, { iso: 3, label: "Wednesday", short: "Wed" },
  { iso: 4, label: "Thursday", short: "Thu" }, { iso: 5, label: "Friday", short: "Fri" }, { iso: 6, label: "Saturday", short: "Sat" },
  { iso: 7, label: "Sunday", short: "Sun" },
];

export function hhmm(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** every start or end a club with this grid can choose, 00:00 to 24:00 */
export function timeOptions(slot: number): number[] {
  const step = slot > 0 && 1440 % slot === 0 ? slot : 30;
  return Array.from({ length: 1440 / step + 1 }, (_, i) => i * step);
}

export function weekFromRows(rows: { isodow: number; open_min: number; close_min: number }[]): Week {
  const w: Week = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] };
  for (const r of rows) w[r.isodow]?.push({ open: r.open_min, close: r.close_min });
  for (const d of Object.keys(w)) w[+d].sort((a, b) => a.open - b.open);
  return w;
}

/** the one problem with a day's periods, or null: each opens before it closes, none overlap */
export function dayProblem(iv: Interval[]): string | null {
  const s = [...iv].sort((a, b) => a.open - b.open);
  for (const x of s) if (x.open >= x.close) return "a period must open before it closes";
  for (let i = 1; i < s.length; i++) if (s[i].open < s[i - 1].close) return "two periods overlap";
  return null;
}

/** club_set_hours' p_weekly */
export function weekPayload(w: Week): { isodow: number; open: string; close: string }[] {
  return WEEKDAYS.flatMap(({ iso }) => [...(w[iso] ?? [])].sort((a, b) => a.open - b.open)
    .map((x) => ({ isodow: iso, open: hhmm(x.open), close: hhmm(x.close) })));
}

export function sameWeek(a: Week, b: Week): boolean {
  return JSON.stringify(weekPayload(a)) === JSON.stringify(weekPayload(b));
}

/** a day's periods in words: "07:00–13:00, 16:00–23:00", or "Closed" */
export function dayText(iv: Interval[]): string {
  return iv.length === 0 ? "Closed" : [...iv].sort((a, b) => a.open - b.open).map((x) => `${hhmm(x.open)}–${hhmm(x.close)}`).join(", ");
}

const ERRORS: Record<string, string> = {
  hours_overlap: "Two opening periods overlap on the same day.",
  bad_time: "A time is not valid (00:00 to 24:00; a period cannot open at 24:00).",
  bad_hours: "Something in the hours is incomplete. Check every period has an opening and a closing time.",
  date_in_past: "That date has already passed.",
  date_too_far: "Special days can be set up to 400 days ahead.",
  too_many: "Too many periods or dates in one change.",
  forbidden: "Only the club's managers and owner can change hours.",
  bookings_outside_new_hours: "Bookings changed while you were deciding. Check the list again.",
  series_conflicts: "Something is in the way of this block. Check again to see what.",
  series_empty: "There is no future date for this block between those dates.",
  bad_series: "Check the weekday, the times and the dates (at most 26 weeks).",
  reason_required: "Give the block a reason (for example \"Academy\").",
  court_not_found: "One of the courts is no longer active.",
};
export function hoursErrorText(message: string | undefined): string {
  const m = message ?? "";
  const k = Object.keys(ERRORS).find((key) => m.includes(key));
  return k ? ERRORS[k] : "That didn't work. Check your connection and try again.";
}

export const OUTCOME_TEXT: Record<string, string> = {
  ok: "free", created: "created", past: "already over (skipped)", booking: "a booking is there", block: "already blocked",
  outside_opening_hours: "the club is closed then", not_on_grid: "not on the club's time grid", bad_duration: "not a whole number of slots",
};

/** The overview header's hours (WS10, 10 Dec night): the day's own hours ("open 07:00–13:00, 16:00–23:00";
 *  "closed today"), or the club's single pair from a database without them (the header used to show the single pair
 *  even on a closed holiday or a split day). */
export function hoursLine(o: { open_time: string; close_time: string; hours_today?: { open: string; close: string }[] }): string {
  if (!o.hours_today) return `open ${o.open_time}–${o.close_time}`;
  if (o.hours_today.length === 0) return "closed today";
  return `open ${o.hours_today.map((h) => `${h.open}–${h.close}`).join(", ")}`;
}
