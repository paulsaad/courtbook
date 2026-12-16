/**
 * Round 2, WS5 (16 Dec, Paul): the repeated hour on the night Beirut's clocks go back (Saturday 23:00–23:59 happens
 * twice: first in summer time, UTC+3, 20:00–21:00Z; then in winter time, UTC+2, 21:00–22:00Z — zdump: 30 Oct 2027
 * 20:59:59Z = 23:59:59 EEST, 21:00:00Z = 23:00:00 EET). Evidence against a REAL local database (scratch copy; Cedars'
 * booking window and, for scenario 2, its closing time and one price rule are changed IN THE SCRATCH COPY ONLY so the
 * 2027 night can be booked) and the app's REAL desk code (serverSource.day → courtDay).
 * LOCAL ONLY; skipped unless LOCAL_DB is set.   LOCAL_DB=club090_aux npx jest localdbDstRepeatedHour
 *
 * Scenario 1 (Cedars as configured: 07:00–23:00, price rules up to 23:00):
 *   the server's opening range runs to the SECOND 23:00, but nothing in the repeated hour can be quoted or booked
 *   (no price rule, and walk-ins are refused) — so the desk, which ends at the FIRST 23:00, shows everything bookable.
 * Scenario 2 (a club open until 24:00 with a price rule to 24:00 — common for padel): BOTH occurrences of 23:00 are
 *   bookable; the desk maps instants to wall minutes, so the two hours land on the same minutes (one booking drawn on
 *   top of the other, one hidden) and a 90-minute booking across the change is drawn as 30 minutes.
 * The two policies Paul must choose between (for a closing time in 23:00–23:59 only) are written as expectations:
 *   POLICY A "close at the FIRST 23:00" and POLICY B "close at the SECOND 23:00 and draw the 25-hour day".
 * Expectations that the current code does not meet are test.failing (they pass when the behaviour is fixed, and the
 * suite then flags them so they are turned into ordinary tests).
 */
import { LocalDb, dbName, CED, PEOPLE } from "./fixtures/localdb/pgrest";
import { serverSource, type RpcClient } from "../lib/desk/source";
import { courtDay } from "../lib/desk/calendar";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(120_000);
const DAY = "2027-10-30";
const K1 = "c9000000-0000-4000-8000-00000000d101", K2 = "c9000000-0000-4000-8000-00000000d102", K3 = "c9000000-0000-4000-8000-00000000d103";
const SCRATCH = "aux_ws5_dst";
let db: LocalDb;
const desk = () => serverSource(db.client(PEOPLE.receptionist) as unknown as RpcClient);
const walk = (court: string, s: string, e: string) => db.client(PEOPLE.receptionist).rpc("staff_book_req",
  { p_club: CED, p_court: court, p_start: s, p_end: e, p_name: "DST test", p_phone: "+96170111222", p_request: (require("node:crypto") as typeof import("node:crypto")).randomUUID() });
const quote = (court: string, s: string, e: string) => db.client("c9000000-0000-4000-8000-0000000b0001").rpc("booking_quote", { p_court: court, p_start: s, p_end: e });
const openRange = async () => (await db.sql<{ lo: Date; hi: Date }>(`select lower(r) lo, upper(r) hi from (select club_open_range($1, $2::date) r) x`, [CED, DAY]))[0];

async function deskCells(court: string) {
  const s = desk();
  const c = await s.club(CED); if (c.kind !== "ok") throw new Error("club");
  const day = await s.day(CED, "2027-10-29T21:00:00.000Z", "2027-10-30T22:00:00.000Z"); if (day.kind !== "ok") throw new Error("day");
  const k = c.value.courts.find((x) => x.id === court)!;
  return { cells: courtDay(c.value.club, k, day.value.bookings, day.value.blocks, -1), bookings: day.value.bookings.filter((b) => b.court_id === court && b.status === "confirmed") };
}
const realMinutes = (b: { start_at: string; end_at: string }) => (Date.parse(b.end_at) - Date.parse(b.start_at)) / 60_000;

beforeAll(async () => {
  if (!TEMPLATE) return;
  db = await LocalDb.copy(TEMPLATE, SCRATCH);
  await db.sql(`alter table clubs drop constraint clubs_booking_window_days_check`);   // scratch copy only: reach Oct 2027
  await db.sql(`update clubs set booking_window_days = 800 where id = $1`, [CED]);
});
afterAll(async () => { if (TEMPLATE) { await db.end(); await LocalDb.drop(SCRATCH); } });

d("WS5 scenario 1: Cedars as configured (07:00–23:00)", () => {
  it("the server's opening range ends at the SECOND 23:00 (21:00Z): one hour longer than the desk's day", async () => {
    const r = await openRange();
    expect(r.hi.toISOString()).toBe("2027-10-30T21:00:00.000Z");
    expect((r.hi.getTime() - r.lo.getTime()) / 3600e3).toBe(17);
  });
  it("…but the repeated hour cannot be quoted or booked: no price rule covers it, walk-ins are refused", async () => {
    for (const [s, e] of [["2027-10-30T20:00:00Z", "2027-10-30T21:00:00Z"], ["2027-10-30T20:30:00Z", "2027-10-30T21:30:00Z"]]) {
      expect((await quote(K1, s, e)).error?.message).toBe("no_price_rule");
      expect((await walk(K1, s, e)).error?.message).toMatch(/no_price_rule|outside_opening_hours/);
    }
    expect((await quote(K1, "2027-10-30T19:00:00Z", "2027-10-30T20:00:00Z")).error).toBeNull();   // 22:00–23:00 summer time is fine
  });
  it("so today the desk shows every interval a customer can book at Cedars (the protection is the price rules)", async () => {
    expect((await walk(K1, "2027-10-30T19:00:00Z", "2027-10-30T20:00:00Z")).error).toBeNull();
    const { cells, bookings } = await deskCells(K1);
    for (const b of bookings) {
      const cell = cells.find((c) => c.kind === "booking" && c.booking?.id === b.id)!;
      expect(cell.end - cell.start).toBe(realMinutes(b));
    }
  });
});

d("WS5 scenario 2: a club open until 24:00 with a price rule to 24:00 (scratch copy)", () => {
  const made: Record<string, { start: string; end: string }> = {};
  beforeAll(async () => {
    if (!TEMPLATE) return;
    await db.sql(`update clubs set close_time = '24:00' where id = $1`, [CED]);
    await db.sql(`insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label, sort) values ($1, null, 127, '23:00', '24:00', 40, 'late', 99)`, [CED]);
    for (const [k, court, s, e] of [["first-hour", K2, "2027-10-30T20:00:00Z", "2027-10-30T21:00:00Z"], ["second-hour", K2, "2027-10-30T21:00:00Z", "2027-10-30T22:00:00Z"],
      ["across", K3, "2027-10-30T19:30:00Z", "2027-10-30T21:00:00Z"]] as const) {
      const r = await walk(court, s, e);
      if (r.error) throw new Error(`${k}: ${r.error.message}`);
      made[k] = { start: s, end: e };
    }
  });
  it("both occurrences of 23:00–24:00 are bookable by the server (walk-ins confirmed; quotes priced)", async () => {
    expect((await quote(K1, "2027-10-30T20:00:00Z", "2027-10-30T21:00:00Z")).data).toMatchObject({ court_price: 40 });
    expect(Object.keys(made)).toEqual(["first-hour", "second-hour", "across"]);
  });
  it("DEFECT F-R2-DST-1 (today): the desk draws both hours on the same minutes, and the 90-minute booking as 30", async () => {
    const two = await deskCells(K2);
    const cells = two.cells.filter((c) => c.kind === "booking");
    expect(cells).toHaveLength(2);
    expect(cells.map((c) => [c.start, c.end])).toEqual([[1380, 1440], [1380, 1440]]);   // same wall minutes: one hides the other
    const across = (await deskCells(K3)).cells.find((c) => c.kind === "booking" && c.booking?.start_at.startsWith("2027-10-30T19:30"))!;
    expect(across.end - across.start).toBe(30);                                         // drawn 22:30–23:00, really 90 minutes
  });
  test.failing("REQUIRED under either policy for a club open past 23:59: every booking is drawn with its real length and none overlaps another", async () => {
    for (const k of [K2, K3]) {
      const { cells, bookings } = await deskCells(k);
      const shown = cells.filter((c) => c.kind === "booking");
      for (const b of bookings) expect(shown.find((c) => c.booking?.id === b.id)!.end - shown.find((c) => c.booking?.id === b.id)!.start).toBe(realMinutes(b));
      for (const a of shown) for (const b of shown) if (a !== b) expect(a.end <= b.start || b.end <= a.start).toBe(true);
    }
  });
});

// The two policies, for a closing time inside the repeated hour (Cedars: 23:00). Restored to Cedars' own config.
d("WS5 policies for closing at 23:00 on the autumn night (Paul decides)", () => {
  beforeAll(async () => {
    if (!TEMPLATE) return;
    await db.sql(`update clubs set close_time = '23:00' where id = $1`, [CED]);
    await db.sql(`delete from price_rules where club_id = $1 and label = 'late'`, [CED]);
  });
  test.failing("POLICY A — close at the FIRST 23:00: the server's opening range ends at 20:00Z (16 hours)", async () => {
    expect((await openRange()).hi.toISOString()).toBe("2027-10-30T20:00:00.000Z");
  });
  it("POLICY A — what already holds: the desk's day ends at the first 23:00 and nothing after it is bookable", async () => {
    const { cells } = await deskCells(K1);
    expect(Math.max(...cells.map((c) => c.end))).toBe(1380);
    expect((await walk(K1, "2027-10-30T20:00:00Z", "2027-10-30T21:00:00Z")).error).not.toBeNull();
  });
  test.failing("POLICY B — close at the SECOND 23:00: the desk offers the extra hour (two more free slots, 20:00Z and 20:30Z)", async () => {
    const { cells } = await deskCells(K1);
    expect(cells.filter((c) => c.kind === "free").length).toBe(34);   // 17 hours on the 30-minute grid, all free on that court
  });
  test.failing("POLICY B — and a customer can book 23:00 (summer time): quote priced, walk-in confirmed", async () => {
    expect((await quote(K1, "2027-10-30T20:00:00Z", "2027-10-30T21:00:00Z")).error).toBeNull();
  });
});
