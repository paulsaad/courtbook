/**
 * Round 2 WS5 / F-C5-2: PROPOSED replacement for shared/time.ts clubLocalToUtc (= src/lib/time.ts, Main's file: the
 * shared copies must stay identical, so this lives here as a proposal with its proof, not in shared/).
 * PostgreSQL's rule, independent of the phone's own time zone:
 *   - an ordinary local time → its one instant;
 *   - a time that happens twice (autumn night) → the offset in force AFTER the change (the later instant), as
 *     `(day + time) at time zone tz` does on the server;
 *   - a time that does not exist (spring night) → the offset in force BEFORE the change, as the server does.
 * Offsets are read with Intl for the club's zone only; JavaScript's local-time arithmetic is never used.
 */
const fmt = new Map<string, Intl.DateTimeFormat>();
function offsetMin(t: number, tz: string): number {
  let f = fmt.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }); fmt.set(tz, f); }
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000) / 60_000);
}
export function clubLocalToUtcProposed(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);            // "24:00" = the next day's 00:00 by Date.UTC itself
  const before = offsetMin(wall - 36 * 3600_000, tz), after = offsetMin(wall + 36 * 3600_000, tz);
  const cands = [...new Set([before, after])].map((o) => wall - o * 60_000).filter((t) => t - wall === -offsetMin(t, tz) * 60_000);
  if (cands.length === 2) return new Date(wall - after * 60_000);   // repeated: the later offset (the server's)
  if (cands.length === 1) return new Date(cands[0]);
  return new Date(wall - before * 60_000);                          // skipped: the earlier offset (the server's)
}
