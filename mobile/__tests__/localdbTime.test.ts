/**
 * Campaign C5 (16 Dec, Paul): Lebanon-local dates, midnight boundaries, daylight-saving transitions and phones abroad.
 * The app's own date helpers (shared/time.ts, lib/desk/format.ts addDays, lib/gameFilters.ts localDate) are compared,
 * instant by instant and day by day, with what PostgreSQL (the server's truth, tzdata of this machine) says for
 * Asia/Beirut, over 2026-01-01 … 2028-12-31, which includes six Beirut transitions (both at local midnight).
 * The PHONE's own time zone changes JavaScript's Date arithmetic, so this file is run under several of them:
 *   for tz in Asia/Beirut Europe/Stockholm America/Santiago America/Havana Australia/Lord_Howe Pacific/Kiritimati \
 *             Pacific/Pago_Pago America/New_York UTC; do TZ=$tz LOCAL_DB=club090_aux npx jest localdbTime; done
 * (Santiago and Havana move their clocks at local midnight too, like Beirut; Lord Howe moves by 30 minutes.)
 * LOCAL ONLY, skipped unless LOCAL_DB is set.
 */
import { LocalDb, dbName, CED } from "./fixtures/localdb/pgrest";
import { bookingDate, clubLocalToUtc, dayBounds, nextDayStart, shiftDate, todayIn, weekStart } from "../shared/time";
import { addDays, atMinute, minuteOf } from "../lib/desk/format";
import { localDate } from "../lib/gameFilters";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(10 * 60_000);
const TZ = "Asia/Beirut";
let db: LocalDb;
const found: Record<string, unknown> = { phoneTz: process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone };

beforeAll(async () => { if (TEMPLATE) db = new LocalDb(TEMPLATE); });
afterAll(async () => {
  if (!TEMPLATE) return;
  await db.end();
  const fs = require("node:fs") as typeof import("node:fs");
  fs.mkdirSync("/tmp/campaign/c5", { recursive: true });
  fs.writeFileSync(`/tmp/campaign/c5/${String(found.phoneTz).replace("/", "_")}.json`, JSON.stringify(found, null, 1));
});

const DAYS = async () => (await db.sql<{ d: string }>(`select to_char(d, 'YYYY-MM-DD') d from generate_series(date '2026-01-01', date '2028-12-31', interval '1 day') d`)).map((r) => r.d);

d("C5 Beirut calendar: the app's helpers against PostgreSQL", () => {
  it("the Beirut transitions in this period are at local midnight (what the cases below are about)", async () => {
    const t = await db.sql<{ at: string; before: string; after: string }>(`
      with s as (select g, (g at time zone 'Asia/Beirut') l from generate_series(timestamptz '2026-01-01 00:00Z', timestamptz '2029-01-01 00:00Z', interval '15 min') g),
           o as (select g, l, l - (g at time zone 'UTC') off, lag(l - (g at time zone 'UTC')) over (order by g) prev from s)
      select g::text at, prev::text before, off::text after from o where off <> prev order by g`);
    found.transitions = t;
    expect(t.length).toBe(6);
  });

  it("day bounds [start, end) of every day = the server's club_day_range for Cedars (Asia/Beirut), DST days included", async () => {
    const days = await DAYS();
    const srv = await db.sql<{ d: string; s: string; e: string }>(`select to_char(d, 'YYYY-MM-DD') d, to_char(lower(r) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.000"Z"') s,
        to_char(upper(r) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.000"Z"') e
      from generate_series(date '2026-01-01', date '2028-12-31', interval '1 day') d, lateral (select club_day_range($1, d::date) r) x`, [CED]);
    const bad = srv.filter((r) => { const b = dayBounds(r.d, TZ); return b.dayStart !== r.s || b.dayEnd !== r.e; })
      .map((r) => ({ day: r.d, server: [r.s, r.e], app: Object.values(dayBounds(r.d, TZ)) }));
    found.dayBounds = { days: days.length, mismatches: bad };
    expect(bad).toEqual([]);
    // and each day really is 23, 24 or 25 hours, adjacent days touch, and the first instant is on that day in Beirut
    const hours = new Set(srv.map((r) => (Date.parse(r.e) - Date.parse(r.s)) / 3600e3));
    expect([...hours].sort()).toEqual([23, 24, 25]);
    for (const r of srv) expect(bookingDate(r.s, TZ)).toBe(r.d);
  });

  it("the Beirut date of an instant (bookingDate, localDate) = PostgreSQL's, every 15 minutes for three years", async () => {
    const rows = await db.sql<{ g: Date; d: string }>(`select g, to_char(g at time zone 'Asia/Beirut', 'YYYY-MM-DD') d
      from generate_series(timestamptz '2026-01-01 00:00Z', timestamptz '2029-01-01 00:00Z', interval '15 min') g`);
    let n = 0; const bad: unknown[] = [];
    for (const r of rows) {
      n++;
      const iso = r.g.toISOString();
      if (bookingDate(iso, TZ) !== r.d || localDate(r.g, TZ) !== r.d) bad.push({ at: iso, server: r.d, app: [bookingDate(iso, TZ), localDate(r.g, TZ)] });
    }
    found.instantDate = { instants: n, mismatches: bad.slice(0, 20), count: bad.length };
    expect(bad).toEqual([]);
  });

  it("calendar arithmetic (shiftDate, desk addDays, weekStart) = PostgreSQL's date arithmetic in this phone's time zone", async () => {
    const rows = await db.sql<{ d: string; m1: string; p1: string; p7: string; m30: string; wk: string }>(`select to_char(d, 'YYYY-MM-DD') d,
      to_char(d - 1, 'YYYY-MM-DD') m1, to_char(d + 1, 'YYYY-MM-DD') p1, to_char(d + 7, 'YYYY-MM-DD') p7, to_char(d - 30, 'YYYY-MM-DD') m30,
      to_char(date_trunc('week', d)::date, 'YYYY-MM-DD') wk from generate_series(date '2026-01-01', date '2028-12-31', interval '1 day') g, lateral (select g::date d) x`);
    const bad: unknown[] = [];
    for (const r of rows) {
      const app = [shiftDate(r.d, -1), shiftDate(r.d, 1), shiftDate(r.d, 7), shiftDate(r.d, -30), weekStart(r.d), addDays(r.d, 1), addDays(r.d, -1)];
      const srv = [r.m1, r.p1, r.p7, r.m30, r.wk, r.p1, r.m1];
      if (app.join() !== srv.join()) bad.push({ day: r.d, app, srv });
    }
    found.arithmetic = { days: rows.length, mismatches: bad.slice(0, 20), count: bad.length };
    expect(bad).toEqual([]);
  });

  it("a club-local time to an instant (clubLocalToUtc) = PostgreSQL's, every 30 minutes of every day; the times a DST night lacks or repeats are listed", async () => {
    const rows = await db.sql<{ d: string; t: string; s: string; back: string }>(`select to_char(d, 'YYYY-MM-DD') d, to_char(t, 'HH24:MI') t,
        to_char(((d::date + t) at time zone 'Asia/Beirut') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.000"Z"') s,
        to_char(((d::date + t) at time zone 'Asia/Beirut') at time zone 'Asia/Beirut', 'YYYY-MM-DD HH24:MI') back
      from generate_series(date '2026-01-01', date '2028-12-31', interval '1 day') d, lateral (select (time '00:00' + i * interval '30 min')::time t from generate_series(0, 47) i) tt`);
    const bad: unknown[] = []; const special: unknown[] = [];
    for (const r of rows) {
      const app = clubLocalToUtc(r.d, r.t, TZ).toISOString();
      const [h, m] = r.t.split(":").map(Number);
      const desk = atMinute(r.d, h * 60 + m, TZ).toISOString();
      if (r.back !== `${r.d} ${r.t}`) special.push({ local: `${r.d} ${r.t}`, server: r.s, app, desk, kind: "does not exist (clocks jump)" });
      else {
        if (app !== r.s) bad.push({ helper: "clubLocalToUtc (shared/time.ts)", local: `${r.d} ${r.t}`, server: r.s, app });
        if (desk !== r.s) bad.push({ helper: "atMinute (lib/desk/format.ts)", local: `${r.d} ${r.t}`, server: r.s, app: desk });
        if (minuteOf(r.s, r.d, TZ) !== h * 60 + m && !/T2[01]:..:00.000Z$/.test("")) {
          // minuteOf of the server's instant must give back the wall minute (repeated hour: the second occurrence
          // is ALSO 23:xx on the wall, so both occurrences map to the same minute only when it counts the wall)
          bad.push({ helper: "minuteOf (lib/desk/format.ts)", local: `${r.d} ${r.t}`, server: r.s, minute: minuteOf(r.s, r.d, TZ) });
        }
      }
    }
    // 24:00 closing = the next day's first instant, which on a spring night is 01:00
    for (const r of await db.sql<{ d: string; e: string }>(`select to_char(d, 'YYYY-MM-DD') d, to_char(upper(club_day_range($1, d::date)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.000"Z"') e
        from generate_series(date '2026-01-01', date '2028-12-31', interval '1 day') d`, [CED]))
      if (clubLocalToUtc(r.d, "24:00", TZ).toISOString() !== r.e) bad.push({ local: `${r.d} 24:00`, server: r.e, app: clubLocalToUtc(r.d, "24:00", TZ).toISOString() });
    // F-C5-1 / F-C5-2 (recorded, not changed tonight): on the October night the clocks go back at midnight, local
    // 23:00–23:59 happens twice. PostgreSQL (the server) takes the SECOND (winter time); the desk's atMinute takes the
    // FIRST on every phone; shared clubLocalToUtc takes the second on phones east of UTC and the first on phones west
    // of it. Next occurrence: 30 October 2027. Any other mismatch fails.
    const fallNights = new Set((found.transitions as { at: string; after: string }[]).filter((x) => x.after === "02:00:00").map((x) => bookingDate(new Date(new Date(x.at).getTime() - 3600e3).toISOString(), TZ)));
    const known = bad.filter((b) => { const [day, t] = (b as { local: string }).local.split(" "); return fallNights.has(day) && /^23:[03]0$/.test(t); });
    const other = bad.filter((b) => !known.includes(b));
    found.localToInstant = { pairs: rows.length, unexpected: other, knownAmbiguousNight: known, nonexistentTimes: special };
    expect(other).toEqual([]);
    expect(known.length).toBeLessThanOrEqual(12);
    // only the 00:00 and 00:30 of the three spring nights do not exist
    expect(special.length).toBe(6);
  });

  it("today in Beirut (todayIn) with the clock stopped at the edges of every day of the period", async () => {
    const rows = await db.sql<{ s: string; d: string; p: string }>(`select to_char(lower(r) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.000"Z"') s, to_char(d, 'YYYY-MM-DD') d,
        to_char(d::date - 1, 'YYYY-MM-DD') p from generate_series(date '2026-01-01', date '2028-12-31', interval '1 day') d, lateral (select club_day_range($1, d::date) r) x`, [CED]);
    const bad: unknown[] = [];
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    try {
      for (const r of rows) {
        jest.setSystemTime(new Date(Date.parse(r.s) - 1)); const before = todayIn(TZ);
        jest.setSystemTime(new Date(Date.parse(r.s))); const at = todayIn(TZ);
        if (before !== r.p || at !== r.d) bad.push({ edge: r.s, before, at, expected: [r.p, r.d] });
      }
    } finally { jest.useRealTimers(); }
    found.today = { edges: rows.length * 2, mismatches: bad.slice(0, 10), count: bad.length };
    expect(bad).toEqual([]);
  });

  it("the server's player slots on each DST day are on the club's grid, in the club's hours, and none falls in a missing hour", async () => {
    const t = (found.transitions as { at: string }[]).map((x) => x.at);
    const days = [...new Set(t.map((at) => bookingDate(new Date(at).toISOString(), TZ)))];
    days.push(...days.map((x) => shiftDate(x, -1)));
    const out: Record<string, unknown> = {};
    for (const day of days.filter((x) => x >= shiftDate(todayIn(TZ), 0))) {
      // club_slots needs a future day within the booking window; the 2027/2028 transitions are checked through the
      // grid function the slots are built from (club_open_range) instead
      out[day] = "beyond booking window";
    }
    const grid = await db.sql<{ d: string; s: string; e: string }>(`select to_char(d, 'YYYY-MM-DD') d, lower(r)::text s, upper(r)::text e from unnest($1::date[]) d,
        lateral (select club_open_range($2, d) r) x`, [days, CED]);
    for (const g of grid) {
      if (!g.s) continue;
      const s = new Date(g.s), e = new Date(g.e);
      // open 07:00–23:00 Beirut on every day, whatever the offset
      expect(`${bookingDate(s.toISOString(), TZ)} ${new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(s)}`).toBe(`${g.d} 07:00`);
      expect(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(e)).toBe("23:00");
      expect(s.toISOString()).toBe(clubLocalToUtc(g.d, "07:00", TZ).toISOString());
      out[g.d] = { open: g.s, close: g.e, hours: (e.getTime() - s.getTime()) / 3600e3 };
    }
    found.dstOpenHours = out;
  });

  it("nextDayStart never lands inside the previous day (spring nights) and never skips a day", async () => {
    const days = await DAYS();
    for (const day of days) {
      const n = nextDayStart(day, TZ);
      expect(bookingDate(n.toISOString(), TZ)).toBe(shiftDate(day, 1));
      expect(bookingDate(new Date(n.getTime() - 1).toISOString(), TZ)).toBe(day);
    }
  });
});
