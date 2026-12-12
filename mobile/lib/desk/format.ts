/** Club-local date and time words for the workspace (the club's time zone, never the phone's). */
// WS9: formatters are cached per zone and options (one Intl.DateTimeFormat per call was the cost of long lists)
const fmts = new Map<string, Intl.DateTimeFormat>();
const fmt = (tz: string, o: Intl.DateTimeFormatOptions) => {
  const k = `${tz}|${JSON.stringify(o)}`;
  let f = fmts.get(k);
  if (!f) { f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...o }); fmts.set(k, f); }
  return f;
};

export function timeIn(iso: string, tz: string): string {
  return fmt(tz, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}
/** Review 10 Dec: one unambiguous date form everywhere in the workspace, "Thu, 10 Dec" (club-local). Built from
 *  parts so it never depends on the phone's locale data ordering or punctuation. */
export function dateIn(iso: string, tz: string): string {
  const p = Object.fromEntries(fmt(tz, { weekday: "short", day: "numeric", month: "short" }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.weekday}, ${p.day} ${p.month}`;
}
/** "Thu, 10 Dec" for a club day "YYYY-MM-DD". */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return dateIn(new Date(Date.UTC(y, m - 1, d, 12)).toISOString(), "UTC");
}
/** "2026-12-10" for the club-local day of an instant. */
const dayFmts = new Map<string, Intl.DateTimeFormat>();
export function dayKey(d: Date, tz: string): string {
  let f = dayFmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }); dayFmts.set(tz, f); }
  return f.format(d);
}
/** The zone's offset (ms) at instant t: its wall clock read as UTC, minus t. */
const wallFmts = new Map<string, Intl.DateTimeFormat>();
function offsetAt(t: number, tz: string): number {
  let f = wallFmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }); wallFmts.set(tz, f); }
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - Math.floor(t / 1000) * 1000;
}
/**
 * The instant at club-local wall-clock `min` minutes into `day` (min may run past 1440 into the next day). WS4
 * (pilot campaign): a wall-clock conversion, so daylight-saving days are right. Beirut skips 00:00–00:59 on the last
 * Sunday of March and repeats 23:00–23:59 on the Saturday before the last Sunday of October; a skipped time maps to
 * the same instant as the database's `timestamp at time zone` (the offset in force before the change: 00:30 → 01:30),
 * a repeated time to its first occurrence.
 */
export function atMinute(day: string, min: number, tz: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, min);
  const before = offsetAt(wall - 26 * 3600_000, tz);          // the offset in force a day earlier
  let t = wall - before;
  const o2 = offsetAt(t, tz);
  if (o2 !== before) { const t2 = wall - o2; if (offsetAt(t2, tz) === o2) t = t2; }
  return new Date(t);
}
/** The first instant of club-local `day` (on a day whose midnight is skipped, the first moment that exists). */
export function midnightIn(day: string, tz: string): Date {
  return atMinute(day, 0, tz);   // a skipped 00:00 maps forward to the first instant that exists (01:00 in Beirut)
}
/** Wall-clock minutes of instant `iso` counted from the start of club-local `day` (negative before it, ≥ 1440 after):
 *  the same scale as the calendar's cells and the club's hours. */
export function minuteOf(iso: string | number, day: string, tz: string): number {
  const t = typeof iso === "number" ? iso : Date.parse(iso);
  const [y, m, d] = day.split("-").map(Number);
  return Math.round((t + offsetAt(t, tz) - Date.UTC(y, m - 1, d)) / 60_000);
}
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export function weekdayShort(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}
