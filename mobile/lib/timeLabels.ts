/**
 * WS6 (8 Dec) — freshness helpers below are still a PROPOSAL (no screen uses them); zoneNote (D4, 20 Dec) is used by the club screen.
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

/** The phone's zone, or null when the platform does not say. */
export function deviceTimeZone(): string | null {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; }
}

/**
 * D4 (20 Dec): one line above a club's times when the phone's clock differs from the club's at this instant, e.g.
 * "Times are Lebanon time (now 14:05 there)". null when the clocks agree (every phone in Lebanon), so nothing changes there.
 * An unknown phone zone counts as different: the line then only restates the club's clock.
 */
export function zoneNote(clubTz: string, deviceTz: string | null, now: number): string | null {
  const club = hhmmIn(now, clubTz);
  let local = "";
  try { if (deviceTz) local = hhmmIn(now, deviceTz); } catch { local = ""; }
  if (local === club) return null;
  const name = clubTz === REFERENCE_TZ ? "Lebanon time" : "the club's local time";
  return `Times are ${name} (now ${club} there)`;
}
