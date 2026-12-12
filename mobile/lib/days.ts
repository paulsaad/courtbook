import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { shiftDate, todayIn } from "@shared/time";
import type { Day } from "../components/DateStrip";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Today and the next `count - 1` days in the club timezone, as date-strip entries. */
export function bookingDays(tz: string, count = 15): Day[] {
  const today = todayIn(tz);
  return Array.from({ length: count }, (_, i) => {
    const key = shiftDate(today, i);
    const d = new Date(`${key}T12:00:00Z`);
    const wd = WD[d.getUTCDay()];
    return { key, weekday: i === 0 ? "Today" : wd, day: String(d.getUTCDate()), a11y: `${i === 0 ? "Today, " : ""}${wd} ${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}` };
  });
}

/**
 * Today's date in `tz`, read again whenever the app comes back to the foreground, so a screen left open overnight (or
 * resumed the next day) moves its date strip on instead of offering yesterday (overnight review, 5 Dec). While the
 * screen stays open it is also re-read every minute, so midnight passes without a return to the foreground (#241).
 */
export function useToday(tz: string): string {
  const [today, setToday] = useState(() => todayIn(tz));
  useEffect(() => {
    const read = () => setToday(todayIn(tz)); // the same string: React skips the re-render
    read();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") read(); });
    // a screen kept open across midnight moves on within a minute, without leaving the app (#241)
    const tick = setInterval(read, 60_000);
    return () => { sub.remove(); clearInterval(tick); };
  }, [tz]);
  return today;
}

/**
 * WS6 (13 Dec): re-renders the calling screen at every minute boundary while it is mounted, and at once on the return to
 * the foreground. For screens that compute "now" states during render (in progress, late, free now, which check-in
 * actions apply): without it a reception screen left open kept the states of its last render, because useToday only
 * re-renders when the DATE changes and an unchanged poll answer re-renders nothing. Display only: the server decides.
 * Returns the current minute (ms, floored), so a render can use one consistent "now".
 */
export function useMinuteTick(): number {
  const [m, setM] = useState(() => Math.floor(Date.now() / 60_000) * 60_000);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const read = () => setM(Math.floor(Date.now() / 60_000) * 60_000);
    const arm = () => { t = setTimeout(() => { read(); arm(); }, 60_000 - (Date.now() % 60_000) + 50); };
    arm();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") read(); });
    return () => { clearTimeout(t); sub.remove(); };
  }, []);
  return m;
}

/** Runs `fn` each time `today` changes after the first read (date rollover, 12 Dec): e.g. re-read figures that are
 *  "for today", so yesterday's answer is never shown as today's. */
export function useOnNewDay(today: string, fn: () => void): void {
  const seen = useRef(today);
  useEffect(() => { if (today !== seen.current) { seen.current = today; fn(); } }, [today]);   // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * A screen's selected day that follows the date (date rollover, 12 Dec): when today changes (midnight while open, or the
 * return to the foreground), a selection that was on the old today moves to the new today; on a screen that offers no
 * past days, a selection that has become past moves to today too. Any other day the person chose stays.
 */
export function useFollowingDay(tz: string, initial: string | null, allowPast: boolean): [string, (d: string) => void, string] {
  const today = useToday(tz);
  const [day, setDay] = useState(initial ?? today);
  const seen = useRef(today);
  useEffect(() => {
    const was = seen.current;
    if (was === today) return;
    seen.current = today;
    setDay((d) => (d === was || (!allowPast && d < today) ? today : d));
  }, [today, allowPast]);
  return [day, setDay, today];
}

/** Whether a selected date is no longer offered: before today, or after the window's end once the club's own window
 *  is known (until then the strip uses a 14-day default, and a link's later date must not be thrown away). */
export function dateLeftWindow(date: string, days: Day[], windowKnown: boolean): boolean {
  if (days.length === 0 || days.some((d) => d.key === date)) return false;
  if (date < days[0].key) return true;
  return windowKnown;
}

export function shortDate(key: string): string {
  const d = new Date(`${key}T12:00:00Z`);
  return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MONTH[d.getUTCMonth()].slice(0, 3)}`;
}

/** A readable name from a sport code ("table_tennis" → "Table tennis"). The catalogue's own name (lib/sports.ts) wins
 *  where it is loaded; this is the fallback for a code the app has not seen yet (sports are admin-managed). */
export function sportName(code: string): string {
  if (!code) return "Other";
  if (code === "other") return "Other";
  const words = code.replace(/_/g, " ");
  return words[0].toUpperCase() + words.slice(1);
}
