import type { DeskBlock, DeskBooking, DeskClub, DeskCourt } from "./types";

/**
 * The reception calendar's layout, from what the server answered (desk_bookings, the closures, the club's opening
 * hours). Pure: no clock, no network. It decides only how rows are drawn; whether a period can be booked is decided
 * again by the database when the walk-in is sent (staff_book_req), so a "free" cell is an invitation, not a promise.
 *
 * Every state is told apart by a word and a pattern, never by colour alone:
 *   free       "Free"          plain
 *   booking    guest or player name, "Walk-in" or "App"
 *   hold       "Hold · until 18:42"  dashed edge
 *   closed     "Closed" + reason     hatched
 *   past       dimmed, not tappable
 */
export type CellKind = "free" | "booking" | "hold" | "closed";
export type Cell = {
  kind: CellKind;
  court_id: string;
  start: number;   // minutes after the club's local midnight
  end: number;
  past: boolean;
  booking?: DeskBooking;
  block?: DeskBlock;
};

/** Minutes after local midnight in the club's time zone, for an ISO instant on that local day. */
export function minutesInZone(iso: string, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/** "08:00:00" → 480. A closing time of 00:00 or 23:59 means midnight (1440). */
export function clockMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  const v = h * 60 + (m || 0);
  return v === 0 || v === 23 * 60 + 59 ? 1440 : v;
}

export function hm(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** A booking that occupies its court: anything not cancelled (a no-show still occupied the court). */
export function occupies(b: Pick<DeskBooking, "status">): boolean {
  return b.status !== "cancelled";
}

/**
 * One court's day as a list of cells: bookings, holds and closures where they are, and the free stretches between
 * them split on the club's slot grid (so tapping a free cell offers exactly one slot start).
 * `nowMin`: the current minute on this day (−1 for a future day, 1440 for a past day).
 */
export function courtDay(club: DeskClub, court: DeskCourt, bookings: readonly DeskBooking[], blocks: readonly DeskBlock[], nowMin: number): Cell[] {
  const open = clockMinutes(club.open_time), close = clockMinutes(club.close_time);
  const tz = club.timezone;
  const taken: Cell[] = [];
  for (const b of bookings) {
    if (b.court_id !== court.id || !occupies(b)) continue;
    const s = minutesInZone(b.start_at, tz), e0 = minutesInZone(b.end_at, tz), e = e0 <= s ? 1440 : e0;
    taken.push({ kind: b.status === "pending" ? "hold" : "booking", court_id: court.id, start: s, end: e, past: e <= nowMin, booking: b });
  }
  for (const k of blocks) {
    if (k.court_id !== court.id) continue;
    const s = minutesInZone(k.start_at, tz), e0 = minutesInZone(k.end_at, tz), e = e0 <= s ? 1440 : e0;
    taken.push({ kind: "closed", court_id: court.id, start: s, end: e, past: e <= nowMin, block: k });
  }
  taken.sort((a, b) => a.start - b.start);
  const out: Cell[] = [];
  let t = open;
  const step = club.slot_minutes;
  const pushFree = (from: number, to: number) => {
    for (let m = from; m + step <= to; m += step) out.push({ kind: "free", court_id: court.id, start: m, end: m + step, past: m + step <= nowMin });
  };
  for (const c of taken) {
    if (c.end <= open || c.start >= close) { continue; }
    if (c.start > t) pushFree(t, c.start);
    out.push(c);
    t = Math.max(t, c.end);
  }
  if (t < close) pushFree(t, close);
  return out;
}

/** Courts after the reception's filters (sport, or one court). An unknown filter keeps every court. */
export function filterCourts(courts: readonly DeskCourt[], sport: string | null, courtId: string | null): DeskCourt[] {
  let list = [...courts];
  if (sport) list = list.filter((c) => c.sport === sport);
  if (courtId && list.some((c) => c.id === courtId)) list = list.filter((c) => c.id === courtId);
  return list;
}

/** A compact line per court for clubs with many courts: what is on now and when it is next free. Layout only. */
export type CourtSummary = { court: DeskCourt; now: Cell | null; nextFree: number | null; booked: number; free: number };
export function summarise(cells: readonly Cell[], court: DeskCourt, nowMin: number): CourtSummary {
  const now = cells.find((c) => c.start <= nowMin && nowMin < c.end) ?? null;
  const next = cells.find((c) => c.kind === "free" && c.start >= Math.max(nowMin, 0));
  return {
    court,
    now,
    nextFree: next ? next.start : null,
    booked: cells.filter((c) => c.kind === "booking" || c.kind === "hold").length,
    free: cells.filter((c) => c.kind === "free" && !c.past).length,
  };
}

/** The words a cell is announced with (screen readers), also its visible label. Never colour alone. */
export function cellLabel(c: Cell, courtName: string, tz: string): string {
  const when = `${hm(c.start)} to ${hm(c.end)}`;
  if (c.kind === "free") return `${courtName}, ${when}, free${c.past ? ", passed" : ""}`;
  if (c.kind === "closed") return `${courtName}, ${when}, closed${c.block?.reason ? `: ${c.block.reason}` : ""}`;
  const who = c.booking?.guest_name?.trim() || (c.booking?.player_id ? "App player" : "Booking");
  if (c.kind === "hold") {
    const until = c.booking?.hold_expires_at ? hm(minutesInZone(c.booking.hold_expires_at, tz)) : null;
    return `${courtName}, ${when}, on hold${until ? ` until ${until}` : ""}, ${who}`;
  }
  return `${courtName}, ${when}, booked, ${who}${c.booking?.source === "desk" ? ", walk-in" : ""}`;
}
