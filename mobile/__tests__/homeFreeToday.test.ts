/** Home's "Free times today at N clubs" from club_discovery rows (perf campaign, 7 Dec). */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { DISCOVERY_LIMIT, freeToday } from "../lib/clubDirectory";

const row = (next: string | null, sports: string[]) => ({ next_free_at: next, sports });
it("counts clubs whose next free start is today in Beirut; their sports, once each", () => {
  const r = freeToday([row("2026-12-07T15:00:00Z", ["padel", "tennis"]), row("2026-12-07T21:30:00Z", ["padel"]), row("2026-12-08T08:00:00Z", ["squash"]), row(null, ["football"])], "2026-12-07", "Asia/Beirut");
  expect(r).toEqual({ clubs: 2, sports: ["padel", "tennis"], capped: false });
});
it("a start at 23:30 Beirut on the 7th is the 7th, though it is the 7th 21:30 UTC; 00:30 Beirut on the 8th is not today", () => {
  expect(freeToday([row("2026-12-07T21:30:00Z", ["padel"])], "2026-12-07", "Asia/Beirut").clubs).toBe(1);
  expect(freeToday([row("2026-12-07T22:30:00Z", ["padel"])], "2026-12-07", "Asia/Beirut").clubs).toBe(0);
});
it("a full answer (the function's 100-row limit), all free today: shown as 100+", () => {
  const rows = Array.from({ length: DISCOVERY_LIMIT }, () => row("2026-12-07T15:00:00Z", ["padel"]));
  expect(freeToday(rows, "2026-12-07", "Asia/Beirut")).toMatchObject({ clubs: 100, capped: true });
});
it("no data yet: zero, not capped", () => expect(freeToday(undefined, "2026-12-07", "Asia/Beirut")).toEqual({ clubs: 0, sports: [], capped: false }));
