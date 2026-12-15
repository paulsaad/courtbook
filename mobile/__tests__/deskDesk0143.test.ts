/**
 * Main's draft 0143 in club mode (#397, 10 Dec): opening hours per date (several periods, closed dates), check-in,
 * live desk version, Find on every date with paging. Pure parts here; the real database in e2e/club090/journeys.mjs.
 */
import { courtDay, dayEnvelope, hoursFor, cellLabel, type HoursRow } from "../lib/desk/calendar";
import { checkInActions, deskErrorText } from "../lib/desk/checkIn";
import { liveDecider } from "../lib/desk/live";
import { findSearchable, pageLabel } from "../lib/desk/find";
import type { DeskBooking, DeskClub, DeskCourt } from "../lib/desk/types";

jest.mock("expo-router", () => ({ useFocusEffect: jest.fn() }));

const TZ = "Asia/Beirut";   // UTC+2 in December
const club: DeskClub = { id: "c", name: "C", timezone: TZ, open_time: "08:00:00", close_time: "23:00:00", slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 120, cancel_cutoff_hours: 6, payment_mode: "at_desk" };
const court: DeskCourt = { id: "k1", name: "Court 1", sport: "padel" };
const DAY = "2026-12-14";
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+02:00`).toISOString();
const booking = (s: string, e: string, over: Partial<DeskBooking> = {}): DeskBooking => ({ id: `b${s}`, court_id: "k1", player_id: null, guest_name: "Guest", guest_phone: null,
  start_at: at(s), end_at: at(e), status: "confirmed", source: "desk", price_usd: 30, fee_usd: null, hold_expires_at: null, cancelled_at: null, ...over });
const row = (open: number | null, close: number | null, over: Partial<HoursRow> = {}): HoursRow => ({ on_date: DAY, open_min: open, close_min: close, source: "week", note: null, ...over });

describe("opening hours (club_hours_on)", () => {
  it("several periods a day: free slots only inside them, the break shown as closed, the grid starting at each opening", () => {
    const h = hoursFor([row(540, 720), row(810, 1320)], DAY)!;   // 09:00–12:00, 13:30–22:00
    expect(h).toEqual({ kind: "periods", periods: [[540, 720], [810, 1320]], note: null });
    const cells = courtDay(club, court, [], [], -1, h);
    const free = cells.filter((c) => c.kind === "free");
    expect(free[0].start).toBe(540);
    expect(free.some((c) => c.start >= 720 && c.start < 810)).toBe(false);
    expect(free.find((c) => c.start >= 810)!.start).toBe(810);            // the grid restarts at 13:30
    expect(free[free.length - 1].end).toBe(1320);
    const breakCell = cells.find((c) => c.kind === "closed" && c.start === 720)!;
    expect(breakCell).toMatchObject({ end: 810, reason: "Outside opening hours" });
    expect(cellLabel(breakCell, "Court 1", TZ)).toBe("Court 1, 12:00 to 13:30, closed: Outside opening hours");
    // the envelope keeps the club's own pair (08:00–23:00): before 09:00 and after 22:00 are closed, not free
    expect(dayEnvelope(club, h)).toEqual([480, 1380]);
    expect(cells[0]).toMatchObject({ kind: "closed", start: 480, end: 540 });
    expect(cells[cells.length - 1]).toMatchObject({ kind: "closed", start: 1320, end: 1380 });
  });
  it("a closed date: one row with open_min null → nothing free, the note shown; kept bookings still drawn", () => {
    const h = hoursFor([row(null, null, { source: "date", note: "Eid" })], DAY)!;
    expect(h).toEqual({ kind: "closed", note: "Eid" });
    const cells = courtDay(club, court, [booking("10:00", "11:00")], [], -1, h);
    expect(cells.filter((c) => c.kind === "free")).toHaveLength(0);
    expect(cells.find((c) => c.kind === "booking")).toMatchObject({ start: 600, end: 660 });
    expect(cells.filter((c) => c.kind === "closed").every((c) => c.reason === "Closed today: Eid")).toBe(true);
  });
  it("a booking kept outside new hours is still drawn where it is", () => {
    const h = hoursFor([row(600, 1200)], DAY)!;
    const cells = courtDay(club, court, [booking("08:30", "09:30")], [], -1, h);
    expect(cells.find((c) => c.kind === "booking")).toMatchObject({ start: 510, end: 570 });
  });
  it("no schedule (source club): the single pair, exactly as before 0143", () => {
    const h = hoursFor([row(480, 1380, { source: "club" })], DAY);
    const before = courtDay(club, court, [booking("10:00", "11:00")], [], -1, null);
    const after = courtDay(club, court, [booking("10:00", "11:00")], [], -1, h);
    expect(after).toEqual(before);
  });
  it("hours not read (null): the club's pair, as before", () => {
    expect(hoursFor([], DAY)).toBeNull();
    expect(courtDay(club, court, [], [], -1, null).filter((c) => c.kind === "free")).toHaveLength((1380 - 480) / 30);
  });
  it("a midnight close (1440) and a period that is not a whole number of slots", () => {
    const h = hoursFor([row(1200, 1440), row(600, 645)], DAY)!;
    expect(h.kind === "periods" && h.periods).toEqual([[600, 645], [1200, 1440]]);   // sorted
    const free = courtDay({ ...club, close_time: "00:00:00" }, court, [], [], -1, h).filter((c) => c.kind === "free");
    expect(free.filter((c) => c.start < 700).map((c) => c.start)).toEqual([600]);     // 10:00–10:30 only; 10:30–10:45 is not a slot
    expect(free[free.length - 1].end).toBe(1440);
  });
});

describe("check-in (mark_arrived, undo_arrived, undo_no_show)", () => {
  const now = Date.parse(at("10:15"));
  const b = booking("10:00", "11:00");
  it("today, confirmed, not arrived: Mark as arrived and no-show both offered", () => {
    expect(checkInActions(b, undefined, true, now)).toMatchObject({ arrive: true, undoArrive: false, noShow: true, undoNoShow: false, arrivedAt: null });
  });
  it("arrived: Undo arrival; never no-show", () => {
    const m = { booking_id: b.id, arrived_at: at("10:02"), no_show_at: null, no_show_undo_until: null };
    expect(checkInActions(b, m, true, now)).toMatchObject({ arrive: false, undoArrive: true, noShow: false, arrivedAt: at("10:02") });
  });
  it("another day: no arrival offered (the server says not_today)", () => {
    expect(checkInActions(b, undefined, false, now).arrive).toBe(false);
  });
  it("no-show within 24 h: Undo no-show; after: not offered", () => {
    const ns = { ...b, status: "no_show" };
    const m = { booking_id: b.id, arrived_at: null, no_show_at: at("10:20"), no_show_undo_until: new Date(Date.parse(at("10:20")) + 24 * 3600e3).toISOString() };
    expect(checkInActions(ns, m, true, now).undoNoShow).toBe(true);
    expect(checkInActions(ns, m, true, Date.parse(at("10:20")) + 25 * 3600e3).undoNoShow).toBe(false);
    // 11 Dec (draft 0146, Paul's 10 Dec decision): the same day, an arrival may be registered on a no-show (it reverses it)
    expect(checkInActions(ns, m, true, now)).toMatchObject({ arrive: true, late: true, noShow: false });
  });
  it("cancelled or a hold: nothing", () => {
    for (const status of ["cancelled", "pending"]) expect(checkInActions({ ...b, status }, undefined, true, now)).toMatchObject({ arrive: false, undoArrive: false, noShow: false, undoNoShow: false });
  });
  it("the server's refusals in words, never raw", () => {
    expect(deskErrorText("not_today")).toMatch(/day of the booking/);
    expect(deskErrorText("too_late_to_undo")).toMatch(/24 hours/);
    expect(deskErrorText("arrived")).toMatch(/can't be a no-show/);
    expect(deskErrorText("P0001: some internal text")).not.toMatch(/P0001/);
  });
});

describe("live desk (desk_day_version)", () => {
  const ok = (key: string, version: string) => ({ key, version, kind: "ok" as const });
  it("first answer records; a change re-reads once; the same version again does nothing", () => {
    const fn = jest.fn(); const l = liveDecider(fn); l.track("c|d1");
    expect(l.answer(ok("c|d1", "a"))).toBe(false);
    expect(l.answer(ok("c|d1", "a"))).toBe(false);
    expect(l.answer(ok("c|d1", "b"))).toBe(true);
    expect(l.answer(ok("c|d1", "b"))).toBe(false);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("an answer for the previous day (in flight when the screen moved) is ignored", () => {
    const fn = jest.fn(); const l = liveDecider(fn); l.track("c|d1"); l.answer(ok("c|d1", "a"));
    l.track("c|d2");
    expect(l.answer(ok("c|d1", "zzz"))).toBe(false);
    expect(l.answer(ok("c|d2", "x"))).toBe(false);     // first for the new day: records only
    expect(fn).not.toHaveBeenCalled();
  });
  it("errors and unavailable never trigger, and do not reset what was seen", () => {
    const fn = jest.fn(); const l = liveDecider(fn); l.track("k"); l.answer(ok("k", "a"));
    expect(l.answer({ key: "k", kind: "error", version: null })).toBe(false);
    expect(l.answer({ key: "k", kind: "unavailable", version: null })).toBe(false);
    expect(l.answer(ok("k", "a"))).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("Find on every date (club_find_bookings)", () => {
  it("the same short-search rule as the database (Main's findSearchable)", () => {
    // Main's cases: only digits and phone punctuation is a phone (3+ digits); anything else a name (2+ characters)
    const cases: [string, boolean][] = [["", false], ["a", false], ["ab", true], ["12", false], ["123", true], ["+961 7", false], ["+961 712", true], ["+9 6", false], ["+961", false], ["٠٣١٢", true],
      ["(71) 2", true], ["a1", true], ["%", false], ["%_", true], ["  ab  ", true], ["1-2", false], ["1.2.3", true]];
    for (const [t, want] of cases) expect([t, findSearchable(t)]).toEqual([t, want]);
  });
  it("the page label shows the server's total, never a silent cap", () => {
    expect(pageLabel(0, 30, 74)).toBe("1–30 of 74");
    expect(pageLabel(60, 14, 74)).toBe("61–74 of 74");
    expect(pageLabel(0, 0, 0)).toBe("No match");
  });
});
