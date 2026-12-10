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
/** The instant of club-local midnight starting `day` ("YYYY-MM-DD"), for any fixed-offset-per-day zone. */
export function midnightIn(day: string, tz: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  for (const off of [-2, -3, -1, -4, 0, -5, 1, 2, 3]) {
    const t = new Date(Date.UTC(y, m - 1, d, 0, 0) + off * 3600_000);
    if (dayKey(t, tz) === day && timeIn(t.toISOString(), tz) === "00:00") return t;
  }
  return new Date(Date.UTC(y, m - 1, d));
}
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
/** The instant `min` minutes after club-local midnight of `day`. */
export function atMinute(day: string, min: number, tz: string): Date {
  return new Date(midnightIn(day, tz).getTime() + min * 60_000);
}
export function weekdayShort(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}
