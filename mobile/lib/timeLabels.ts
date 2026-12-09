/**
 * WS6 (8 Dec) — PROPOSAL, not used by any screen yet (the approved interface is unchanged until Paul decides).
 *
 * Today four "as of" clocks use the PHONE's zone (lib/freshness.ts, booking/[id], (tabs)/bookings, FindAGameScreen),
 * while every court time, hold and cancellation deadline is shown in the CLUB's zone (Asia/Beirut). On a phone set
 * to another zone the two disagree on one screen ("Times as of 16:05" next to a 15:00 court). The reviewer's
 * recommendation: freshness in Beirut time, labelled. These helpers implement it so it can be adopted in one step:
 *
 *   - under an hour: relative ("Updated just now", "Updated 2 minutes ago") — no zone involved, nothing to mislabel;
 *   - older, or offline: the clock in the reference zone; " Beirut time" is added ONLY when the phone's zone shows a
 *     different clock at that instant (DST-aware), so a phone in Lebanon reads exactly as today.
 */
export const REFERENCE_TZ = "Asia/Beirut";

function hhmmIn(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
}

/** "14:05", or "14:05 Beirut time" when the phone's zone would show another clock at that instant. */
export function clockLabel(ms: number, deviceTz: string, refTz: string = REFERENCE_TZ): string {
  const ref = hhmmIn(ms, refTz);
  let local: string;
  try { local = hhmmIn(ms, deviceTz); } catch { local = ""; }   // an unknown zone name: always label
  return local === ref ? ref : `${ref} ${refTz === REFERENCE_TZ ? "Beirut" : refTz} time`;
}

/** Relative age for the last hour; null beyond (use clockLabel). A clock that moved backwards reads "just now". */
export function relativeAge(ms: number, now: number): string | null {
  const age = Math.max(0, now - ms);
  if (age < 60_000) return "Updated just now";
  if (age < 60 * 60_000) { const m = Math.floor(age / 60_000); return `Updated ${m} minute${m === 1 ? "" : "s"} ago`; }
  return null;
}

/** The proposed freshness line: relative first, then the labelled clock. */
export function updatedLabel(ms: number, now: number, deviceTz: string, offline = false): string {
  const rel = offline ? null : relativeAge(ms, now);
  return rel ?? `Updated at ${clockLabel(ms, deviceTz)}`;
}
