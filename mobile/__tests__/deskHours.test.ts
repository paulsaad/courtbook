/**
 * Paul, 10 Dec: managers and owners set opening hours and recurring closures from the app, with the website's backend
 * rules (draft 0143 club_set_hours, staff_block_series). Pure helpers, the server calls' exact arguments, and the
 * check-then-save flow against the sample (which follows 0143 where the screen depends on it).
 */
import { datesArg, intervalsProblem, minutes, seriesArgs, seriesProblem, seriesVerdict, weekFromRows, weekProblem, weeklyArg, type Week } from "../lib/desk/hours";
import { serverSource, type RpcClient } from "../lib/desk/source";
import { sampleSource, SAMPLE_CLUBS } from "../lib/desk/sample";
import { checkInActions } from "../lib/desk/checkIn";

const empty = (): Week => ({ 1: [], 2: [], 3: [], 4: [], 5: [], 6: [], 7: [] });

describe("hours: what the server would refuse is said before sending", () => {
  it("times read exactly as hhmm_minutes (24:00 closing only)", () => {
    expect(minutes("08:30", false)).toBe(510);
    expect(minutes("24:00", true)).toBe(1440);
    expect(minutes("24:00", false)).toBeNull();
    expect(minutes("8:30", false)).toBeNull();
    expect(minutes("23:60", true)).toBeNull();
  });
  it("periods of one day must be in order and not overlap", () => {
    expect(intervalsProblem([{ open: "07:00", close: "13:00" }, { open: "16:00", close: "23:00" }])).toBeNull();
    expect(intervalsProblem([{ open: "07:00", close: "13:00" }, { open: "12:00", close: "23:00" }])).toMatch(/can't overlap/);
    expect(intervalsProblem([{ open: "13:00", close: "13:00" }])).toMatch(/after the opening/);
  });
  it("a week with no opening at all is never sent ([] means 'no schedule' to the server, not 'closed')", () => {
    expect(weekProblem(empty())).toMatch(/at least one day/);
    const w = empty(); w[1] = [{ open: "08:00", close: "22:00" }];
    expect(weekProblem(w)).toBeNull();
    expect(weeklyArg(w)).toEqual([{ isodow: 1, open: "08:00", close: "22:00" }]);
  });
  it("round trip: the server's week → editor → the same p_weekly", () => {
    const rows = [{ isodow: 6, open_min: 960, close_min: 1440 }, { isodow: 6, open_min: 420, close_min: 780 }, { isodow: 1, open_min: 480, close_min: 1320 }];
    expect(weeklyArg(weekFromRows(rows))).toEqual([{ isodow: 1, open: "08:00", close: "22:00" }, { isodow: 6, open: "07:00", close: "13:00" }, { isodow: 6, open: "16:00", close: "24:00" }]);
  });
  it("date rules are sent in the website's shape; empty notes are left out", () => {
    expect(datesArg([{ date: "2026-12-25", closed: true, note: " Christmas " }, { date: "2026-12-31", intervals: [{ open: "10:00", close: "18:00" }], note: "" }, { date: "2027-01-01", clear: true }]))
      .toEqual([{ date: "2026-12-25", closed: true, note: "Christmas" }, { date: "2026-12-31", intervals: [{ open: "10:00", close: "18:00" }] }, { date: "2027-01-01", clear: true }]);
  });
  it("series: courts, times, reason, dates and the 26-week limit", () => {
    const ok = { courts: ["k2", "k1", "k1"], isodow: 2, start: "07:00", end: "09:00", from: "2026-12-11", until: "2027-02-01", reason: " Academy " };
    expect(seriesProblem(ok, "2026-12-10")).toBeNull();
    expect(seriesProblem({ ...ok, courts: [] }, "2026-12-10")).toMatch(/court/);
    expect(seriesProblem({ ...ok, reason: "  " }, "2026-12-10")).toMatch(/reason/);
    expect(seriesProblem({ ...ok, until: "2027-07-01" }, "2026-12-10")).toMatch(/26 weeks/);
    expect(seriesProblem({ ...ok, from: "2026-12-09" }, "2026-12-10")).toMatch(/passed/);
    expect(seriesArgs("c", ok, true)).toEqual({ p_club: "c", p_courts: ["k1", "k2"], p_isodow: 2, p_start: "07:00", p_end: "09:00", p_from: "2026-12-11", p_until: "2027-02-01", p_reason: "Academy", p_dry_run: true });
  });
  it("a series dry run with anything in the way can't be created (all or nothing, as the server)", () => {
    const r = (outcome: string) => ({ on_date: "2026-12-15", court_id: "k", start_at: "", end_at: "", outcome, booking_id: null, series_id: null });
    expect(seriesVerdict([r("ok"), r("ok"), r("past")])).toMatchObject({ create: 2, past: 1, blocked: [] });
    expect(seriesVerdict([r("ok"), r("booking"), r("outside_opening_hours")]).blocked).toHaveLength(2);
  });
});

describe("the server calls carry the website's exact arguments", () => {
  const calls: { fn: string; args?: Record<string, unknown> }[] = [];
  const db = { rpc: (fn: string, args?: Record<string, unknown>) => { calls.push({ fn, args }); return Promise.resolve({ data: [], error: null }); } } as unknown as RpcClient;
  const src = serverSource(db);
  it("club_set_hours: dry run, then the real call with the acknowledged count", async () => {
    await src.setHours("c1", [{ isodow: 1, open: "08:00", close: "22:00" }], null, true, 0);
    await src.setHours("c1", null, [{ date: "2026-12-25", closed: true }], false, 3);
    expect(calls.slice(-2)).toEqual([
      { fn: "club_set_hours", args: { p_club: "c1", p_weekly: [{ isodow: 1, open: "08:00", close: "22:00" }], p_dates: null, p_dry_run: true, p_ack_bookings: 0 } },
      { fn: "club_set_hours", args: { p_club: "c1", p_weekly: null, p_dates: [{ date: "2026-12-25", closed: true }], p_dry_run: false, p_ack_bookings: 3 } },
    ]);
  });
  it("staff_block_series / staff_end_block_series / reads", async () => {
    await src.blockSeries({ p_club: "c1", p_courts: ["k1"], p_isodow: 2, p_start: "07:00", p_end: "09:00", p_from: "2026-12-15", p_until: "2027-01-05", p_reason: "Academy", p_dry_run: true });
    await src.endBlockSeries("s1", "2026-12-10");
    await src.hoursWeek("c1"); await src.dateExceptions("c1"); await src.outsideHours("c1");
    expect(calls.slice(-5).map((c) => c.fn)).toEqual(["staff_block_series", "staff_end_block_series", "club_hours_week", "club_date_exceptions", "club_bookings_outside_hours_list"]);
    expect(calls[calls.length - 4].args).toEqual({ p_series: "s1", p_from: "2026-12-10" });
  });
});

describe("check, then save (sample following 0143)", () => {
  const now = () => new Date("2026-12-10T08:00:00Z");   // 10:00 Beirut, Thursday
  it("a receptionist can't change hours", async () => {
    const s = sampleSource({ now });
    const r = await s.setHours(SAMPLE_CLUBS.many, [{ isodow: 1, open: "08:00", close: "22:00" }], null, true, 0);
    expect(r).toMatchObject({ kind: "error", message: "forbidden" });
  });
  it("a dry run keeps nothing; saving needs the exact count; a booking added in between refuses the save", async () => {
    const s = sampleSource({ now });
    const club = SAMPLE_CLUBS.busy;
    const before = await s.hoursOn(club, "2026-12-10", "2026-12-10");
    // close every day at 12:00: later bookings today fall outside
    const weekly = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ isodow: d, open: "07:00", close: "12:00" }));
    const dry = await s.setHours(club, weekly, null, true, 0);
    if (dry.kind !== "ok") throw new Error("dry");
    expect(dry.value.length).toBeGreaterThan(0);
    expect(await s.hoursOn(club, "2026-12-10", "2026-12-10")).toEqual(before);              // nothing kept
    expect(await s.setHours(club, weekly, null, false, dry.value.length - 1)).toMatchObject({ kind: "error", message: "bookings_outside_new_hours" });
    expect(await s.hoursOn(club, "2026-12-10", "2026-12-10")).toEqual(before);              // refused: nothing changed
    const saved = await s.setHours(club, weekly, null, false, dry.value.length);
    expect(saved.kind).toBe("ok");
    const after = await s.hoursOn(club, "2026-12-10", "2026-12-10");
    expect(after.kind === "ok" && after.value.map((h) => [h.open_min, h.close_min])).toEqual([[420, 720]]);
    // the bookings were kept, and are listed as outside the hours
    const out = await s.outsideHours(club);
    expect(out.kind === "ok" && out.value.length).toBe(dry.value.length);
  });
  it("a closed date and its clearing", async () => {
    const s = sampleSource({ now });
    const club = SAMPLE_CLUBS.fresh;   // manager, no bookings
    expect(await s.setHours(club, null, [{ date: "2026-12-25", closed: true, note: "Christmas" }], false, 0)).toMatchObject({ kind: "ok" });
    const h = await s.hoursOn(club, "2026-12-25", "2026-12-25");
    expect(h.kind === "ok" && h.value[0]).toMatchObject({ open_min: null, close_min: null, note: "Christmas" });
    expect(await s.setHours(club, null, [{ date: "2026-12-09", closed: true }], false, 0)).toMatchObject({ kind: "error", message: "date_in_past" });
    await s.setHours(club, null, [{ date: "2026-12-25", clear: true }], false, 0);
    const h2 = await s.hoursOn(club, "2026-12-25", "2026-12-25");
    expect(h2.kind === "ok" && h2.value[0].open_min).not.toBeNull();
  });
  it("a recurring closure: dry run lists the dates; created all at once; ended from a date (past ones stay)", async () => {
    const s = sampleSource({ now });
    const club = SAMPLE_CLUBS.fresh;
    const info = await s.club(club); if (info.kind !== "ok") throw new Error("club");
    const k = info.value.courts.map((c) => c.id).slice(0, 1);
    if (!k.length) return;   // a club with no courts: nothing to close
    const args = { p_club: club, p_courts: k, p_isodow: 2, p_start: "10:00", p_end: "11:00", p_from: "2026-12-15", p_until: "2027-01-05", p_reason: "Academy", p_dry_run: true };
    const dry = await s.blockSeries(args); if (dry.kind !== "ok") throw new Error(dry.kind === "error" ? dry.message : "x");
    expect(dry.value.map((r) => r.on_date)).toEqual(["2026-12-15", "2026-12-22", "2026-12-29", "2027-01-05"]);
    const made = await s.blockSeries({ ...args, p_dry_run: false }); if (made.kind !== "ok") throw new Error("made");
    expect(made.value.every((r) => r.outcome === "created")).toBe(true);
    expect(await s.blockSeries({ ...args, p_dry_run: false })).toMatchObject({ kind: "error", message: "series_conflicts" });   // not idempotent: the first is in the way
    const list = await s.seriesList(club); if (list.kind !== "ok") throw new Error("list");
    expect(await s.endBlockSeries(list.value[0].id, "2026-12-23")).toMatchObject({ kind: "ok", value: 2 });
  });
});

describe("late arrival (Paul, 10 Dec): the same club day, after the booking ended; presence only", () => {
  const b = { status: "confirmed", start_at: "2026-12-10T15:00:00Z", end_at: "2026-12-10T16:00:00Z" };
  it("offered after the end on the same day; not on another day", () => {
    expect(checkInActions(b, undefined, true, Date.parse("2026-12-10T18:00:00Z")).arrive).toBe(true);
    expect(checkInActions(b, undefined, false, Date.parse("2026-12-11T08:00:00Z")).arrive).toBe(false);
  });
  it("the booking screen asks first, says it records no payment, and shows the registration time and who", () => {
    const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "app", "desk", "booking", "[id].tsx"), "utf8");
    expect(src).toMatch(/Register a late arrival\?/);
    expect(src).toMatch(/does not record any payment and does not change what is owed/);
    expect(src).toMatch(/Arrival registered at/);
    expect(src).toMatch(/arrived_by_name/);
  });
  it("the sample registers it after the end on the same day, and refuses the next day", async () => {
    let t = new Date("2026-12-10T08:00:00Z");
    const s = sampleSource({ now: () => t });
    const day = await s.day(SAMPLE_CLUBS.busy, "2026-12-09T22:00:00Z", "2026-12-10T22:00:00Z"); if (day.kind !== "ok") throw new Error("day");
    const early = day.value.bookings.filter((x) => x.status === "confirmed").sort((x, y) => x.end_at.localeCompare(y.end_at))[0];
    t = new Date(Date.parse(early.end_at) + 30 * 60_000);
    const other = day.value.bookings.filter((x) => x.status === "confirmed" && x.id !== early.id)[0];
    expect(await s.arrive(early.id)).toMatchObject({ kind: "ok" });
    t = new Date(Date.parse(other.start_at) + 26 * 3600_000);   // the next club day
    expect(await s.arrive(other.id)).toMatchObject({ kind: "error", message: "not_today" });
  });
});

describe("late arrival through register_late_arrival (draft 0146)", () => {
  it("after the end, or after a same-day no-show, the screen uses the late path; a cancelled booking never", () => {
    const now = Date.parse("2026-12-10T18:00:00Z");
    const ended = { status: "confirmed", start_at: "2026-12-10T15:00:00Z", end_at: "2026-12-10T16:00:00Z" };
    expect(checkInActions(ended, undefined, true, now)).toMatchObject({ arrive: true, late: true });
    expect(checkInActions({ ...ended, status: "no_show" }, undefined, true, now)).toMatchObject({ arrive: true, late: true });
    expect(checkInActions({ ...ended, end_at: "2026-12-10T19:00:00Z" }, undefined, true, now)).toMatchObject({ arrive: true, late: false });
    expect(checkInActions({ ...ended, status: "cancelled" }, undefined, true, now)).toMatchObject({ arrive: false, late: false });
    expect(checkInActions({ ...ended, status: "no_show" }, undefined, false, now)).toMatchObject({ arrive: false });
  });
  it("the server call carries the request id and refuses an answer without an arrival time", async () => {
    const calls: unknown[] = [];
    const db = { rpc: (fn: string, args: unknown) => { calls.push([fn, args]); return Promise.resolve({ data: fn === "register_late_arrival" ? { replayed: false } : null, error: null }); } } as unknown as RpcClient;
    const r = await serverSource(db).lateArrival("b1", "r1");
    expect(calls).toEqual([["register_late_arrival", { p_booking: "b1", p_request: "r1" }]]);
    expect(r.kind).toBe("error");   // never guess that it worked
  });
  it("the overlap refusal and money_would_change have their own words", () => {
    const { deskErrorText } = require("../lib/desk/checkIn");
    expect(deskErrorText('conflicting key value violates exclusion constraint "no_double_booking_court"')).toMatch(/already booked by someone else/);
    expect(deskErrorText("money_would_change")).toMatch(/Nothing was changed/);
  });
});
