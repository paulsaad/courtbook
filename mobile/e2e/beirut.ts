/**
 * Club time for the journeys (14 Dec, T2): Asia/Beirut is UTC+2 in winter and UTC+3 in summer (last Sunday of March to
 * last Sunday of October). The journeys used a fixed +02:00, which is an hour wrong for seven months of the year. These
 * helpers use the app's own DST-safe conversion (lib/desk/format atMinute). Test code only.
 */
import { atMinute } from "../lib/desk/format";
export const BEIRUT = "Asia/Beirut";
const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: BEIRUT, year: "numeric", month: "2-digit", day: "2-digit" });
const hm = new Intl.DateTimeFormat("en-GB", { timeZone: BEIRUT, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
/** The Beirut calendar date `ahead` days from now (YYYY-MM-DD). */
export const beirutDay = (ahead = 0, now = Date.now()): string => ymd.format(new Date(now + ahead * 86400_000));
/** The Beirut calendar date of an instant. */
export const beirutDateOf = (d: Date): string => ymd.format(d);
/** The instant whose Beirut wall clock reads hh:mm on `day`. */
export const beirutAt = (day: string, hh: number, mm = 0): Date => atMinute(day, hh * 60 + mm, BEIRUT);
/** "HH:MM" of an instant on the Beirut wall clock. */
export const beirutHM = (d: Date): string => hm.format(d);
