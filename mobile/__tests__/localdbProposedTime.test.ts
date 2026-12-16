/**
 * Round 2 WS5: the PROPOSED clubLocalToUtc (fixtures/proposed) against PostgreSQL for every 30 minutes of 2026–2028,
 * spring and autumn nights included, under the phone time zone this run uses (TZ=… npx jest). The current shared
 * helper is checked on the same pairs so the difference is shown, not assumed. LOCAL ONLY (LOCAL_DB).
 */
import { LocalDb, dbName } from "./fixtures/localdb/pgrest";
import { clubLocalToUtcProposed } from "./fixtures/proposed/clubLocalToUtc";
import { clubLocalToUtc } from "../shared/time";

const TEMPLATE = dbName();
const d = TEMPLATE ? describe : describe.skip;
jest.setTimeout(300_000);
let db: LocalDb;
beforeAll(async () => { if (TEMPLATE) db = new LocalDb(TEMPLATE); });
afterAll(async () => { if (TEMPLATE) await db.end(); });

d(`proposed clubLocalToUtc = PostgreSQL (phone time zone ${process.env.TZ ?? "default"})`, () => {
  it("every 30 minutes of 2026–2028 in Asia/Beirut, including the repeated and the skipped times; and 24:00", async () => {
    const rows = await db.sql<{ d: string; t: string; s: Date }>(`select to_char(d, 'YYYY-MM-DD') d, to_char(t, 'HH24:MI') t, (d::date + t) at time zone 'Asia/Beirut' s
      from generate_series(date '2026-01-01', date '2028-12-31', interval '1 day') d, lateral (select (time '00:00' + i * interval '30 min')::time t from generate_series(0, 47) i) tt`);
    let current = 0; const bad: unknown[] = [];
    for (const r of rows) {
      const p = clubLocalToUtcProposed(r.d, r.t, "Asia/Beirut").getTime();
      if (p !== r.s.getTime()) bad.push({ local: `${r.d} ${r.t}`, server: r.s.toISOString(), proposed: new Date(p).toISOString() });
      if (clubLocalToUtc(r.d, r.t, "Asia/Beirut").getTime() !== r.s.getTime()) current++;
    }
    for (const r of await db.sql<{ d: string; s: Date }>(`select to_char(d, 'YYYY-MM-DD') d, ((d::date + 1)::timestamp at time zone 'Asia/Beirut') s from generate_series(date '2026-01-01', date '2028-12-31', interval '1 day') d`))
      if (clubLocalToUtcProposed(r.d, "24:00", "Asia/Beirut").getTime() !== r.s.getTime()) bad.push({ local: `${r.d} 24:00` });
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ tz: process.env.TZ, pairs: rows.length, proposedMismatches: bad.length, currentMismatches: current }));
    expect(bad).toEqual([]);
  });
});
