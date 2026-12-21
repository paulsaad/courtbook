/**
 * Paul, 20 Dec: the Lebanon-time line is real Lebanon-local time, also on a phone set to India. Run with the PROCESS
 * zone set to Asia/Kolkata (TZ=Asia/Kolkata npx jest …): the phone's own zone never enters the club clock. The line's
 * clock must equal (a) the clock the app prints on court times (@shared/time hhmm, date-fns-tz) and (b) an independent
 * calculation from Lebanon's legal offsets (UTC+2 winter, UTC+3 summer; DST from the last Sunday of March 00:00 to the
 * last Sunday of October 00:00, Lebanese law as encoded in tzdata Asia/Beirut).
 */
import { zoneNote, deviceTimeZone } from "../lib/timeLabels";
import { hhmm } from "@shared/time";

const lastSunday = (y: number, m: number) => { const d = new Date(Date.UTC(y, m + 1, 0)); d.setUTCDate(d.getUTCDate() - d.getUTCDay()); return d; };
/** Lebanon's offset in hours at a UTC instant (independent of ICU). Transitions at 00:00 local. */
function beirutOffset(ms: number): number {
  const y = new Date(ms).getUTCFullYear();
  const start = lastSunday(y, 2).getTime() - 2 * 3600e3;   // 00:00 EET = 22:00 UTC the day before
  const end = lastSunday(y, 9).getTime() - 3 * 3600e3;     // 00:00 EEST = 21:00 UTC the day before
  return ms >= start && ms < end ? 3 : 2;
}
const independent = (ms: number) => { const d = new Date(ms + beirutOffset(ms) * 3600e3); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };

const india = process.env.TZ === "Asia/Kolkata";
(india ? it : it.skip)("this run's process zone is India (the phone; CI runs this file again with TZ=Asia/Kolkata)", () => {
  expect(["Asia/Kolkata", "Asia/Calcutta"]).toContain(deviceTimeZone());   // ICU may report the legacy alias; both resolve
  expect(new Date(Date.UTC(2026, 11, 26, 12, 5)).getHours()).toBe(17);   // 12:05 UTC = 17:35 in India
});

it("26 Dec 2026 12:05 UTC: India shows 17:35, the line says Lebanon 14:05", () => {
  const t = Date.UTC(2026, 11, 26, 12, 5);
  expect(zoneNote("Asia/Beirut", deviceTimeZone(), t)).toBe("Times are Lebanon time (now 14:05 there)");
});

it("every 37 minutes through 2026–2027 (incl. both DST changes): line clock = app court clock = independent Lebanon clock", () => {
  let n = 0;
  for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2028, 0, 1); t += 37 * 60e3) {
    const line = zoneNote("Asia/Beirut", "Asia/Kolkata", t)!.match(/now (\d\d:\d\d) there/)![1];
    expect([t, line]).toEqual([t, hhmm(new Date(t), "Asia/Beirut")]);
    expect([t, line]).toEqual([t, independent(t)]);
    n++;
  }
  expect(n).toBeGreaterThan(28000);
});

it("around the 2026 changes exactly (29 Mar, 25 Oct)", () => {
  expect(hhmm(new Date(Date.UTC(2026, 2, 28, 21, 59)), "Asia/Beirut")).toBe("23:59");   // EET
  expect(hhmm(new Date(Date.UTC(2026, 2, 28, 22, 0)), "Asia/Beirut")).toBe("01:00");    // EEST starts
  expect(hhmm(new Date(Date.UTC(2026, 9, 24, 20, 59)), "Asia/Beirut")).toBe("23:59");   // EEST
  expect(hhmm(new Date(Date.UTC(2026, 9, 24, 21, 0)), "Asia/Beirut")).toBe("23:00");    // back to EET
});
