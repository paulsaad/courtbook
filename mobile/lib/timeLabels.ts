/**
 * WS6 (8 Dec) — the freshness labels. On branch app/080-freshness (pending Paul's approval) they replace the four
 * phone-zone clocks; on the core candidate they are unused.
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

/**
 * WS6 (8 Dec afternoon): a read from another Beirut day carries its date ("on 7 Dec at 23:58"), so a cached line seen
 * after midnight, or after a day in the background, never reads as today's. The date is absolute (Beirut calendar), not
 * "yesterday", so it stays true even when the phone's own clock is wrong.
 */
function dayIn(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short" }).format(new Date(ms));
}
export function atLabel(ms: number, now: number, deviceTz: string): string {
  const sameDay = dayIn(ms, REFERENCE_TZ) === dayIn(Math.max(ms, now), REFERENCE_TZ);
  return sameDay ? `at ${clockLabel(ms, deviceTz)}` : `on ${dayIn(ms, REFERENCE_TZ)} at ${clockLabel(ms, deviceTz)}`;
}

/** The proposed freshness line: relative first, then the labelled clock. */
export function updatedLabel(ms: number, now: number, deviceTz: string, offline = false): string {
  const rel = offline ? null : relativeAge(ms, now);
  return rel ?? `Updated ${atLabel(ms, now, deviceTz)}`;
}

/** The phone's time zone (IANA name), or "" when the platform does not say (then every clock is labelled). */
export function deviceTimeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone ?? ""; } catch { return ""; }
}

/**
 * The words after "updated": "just now", "2 minutes ago", or "at 14:05" / "at 14:05 Beirut time" beyond an hour.
 * A read stamped in the future (the phone's clock moved back) is "just now"; a clock moved forward makes it older,
 * so it falls back to the absolute Beirut clock, which is always true.
 */
export function updatedPhrase(ms: number, now: number, deviceTz: string): string {
  if (!Number.isFinite(ms) || ms <= 0) return "earlier";   // no successful read recorded: never an invented time
  const age = Math.max(0, now - ms);
  if (age < 60_000) return "less than a minute ago";   // never "just now": a failed refresh must not read as a fresh one
  if (age < 60 * 60_000) { const m = Math.floor(age / 60_000); return `${m} minute${m === 1 ? "" : "s"} ago`; }
  return atLabel(ms, now, deviceTz);
}
