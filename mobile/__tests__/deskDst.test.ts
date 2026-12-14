/** WS4 (pilot campaign): club-local times on Beirut's daylight-saving days (2026: 29 March skips 00:00–00:59;
 *  24 October repeats 23:00–23:59). Before this fix a walk-in tapped at 08:00 on 29 March was sent as 11:00. */
import { atMinute, dayKey, midnightIn, minuteOf, timeIn } from "../lib/desk/format";
const TZ = "Asia/Beirut";
const wall = (t: Date) => `${dayKey(t, TZ)} ${timeIn(t.toISOString(), TZ)}`;

describe("Beirut daylight saving", () => {
  it.each([["2026-03-28", 480], ["2026-03-29", 480], ["2026-03-29", 90], ["2026-03-29", 23 * 60 + 30], ["2026-03-30", 0], ["2026-10-24", 600], ["2026-10-24", 22 * 60 + 59], ["2026-10-25", 480], ["2026-12-14", 1170]])(
    "%s + %i min is that wall-clock time", (day, min) => {
      const t = atMinute(day, min, TZ);
      expect(wall(t)).toBe(`${day} ${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`);
      expect(minuteOf(t.toISOString(), day, TZ)).toBe(min);
    });
  it("the skipped hour: 00:30 on 29 March is the instant the database gives (01:30 summer time)", () => {
    expect(atMinute("2026-03-29", 30, TZ).toISOString()).toBe("2026-03-28T22:30:00.000Z");
  });
  it("29 March starts at 01:00 local (22:00 UTC) and is 23 hours long; 24 October is 25 hours long", () => {
    expect(midnightIn("2026-03-29", TZ).toISOString()).toBe("2026-03-28T22:00:00.000Z");
    expect((midnightIn("2026-03-30", TZ).getTime() - midnightIn("2026-03-29", TZ).getTime()) / 3600_000).toBe(23);
    expect((midnightIn("2026-10-25", TZ).getTime() - midnightIn("2026-10-24", TZ).getTime()) / 3600_000).toBe(25);
  });
  it("past midnight runs into the next day; an ordinary day is unchanged", () => {
    expect(wall(atMinute("2026-12-14", 1440 + 30, TZ))).toBe("2026-12-15 00:30");
    expect(midnightIn("2026-12-14", TZ).toISOString()).toBe("2026-12-13T22:00:00.000Z");
    expect(minuteOf("2026-12-13T21:30:00Z", "2026-12-14", TZ)).toBe(-30);
  });
});
