/** Activity's game line (approved 4 Dec): the game a notice is about, from the player's own agenda; never message text. */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { noticeGameLine } from "../lib/activity";

const NOW = new Date("2026-12-04T10:00:00Z");
const agenda = [
  { kind: "match", id: "g1", start_at: "2026-12-04T18:00:00Z", title: "Padel", club_name: "Tripoli Sports Centre", timezone: "Asia/Beirut" },
  { kind: "booking", id: "g2", start_at: "2026-12-05T17:00:00Z", title: "Padel 1", club_name: "Batroun", timezone: "Asia/Beirut" },
];

it("names the sport, the day and time, and the club", () => {
  expect(noticeGameLine({ match_id: "g1" }, agenda, NOW)).toBe("Padel · Today 20:00 · Tripoli Sports Centre");
});
it("nothing when the notice has no game, the game is not in the agenda, or the id belongs to a court booking", () => {
  expect(noticeGameLine({ match_id: null }, agenda, NOW)).toBeNull();
  expect(noticeGameLine({ match_id: "gone" }, agenda, NOW)).toBeNull();
  expect(noticeGameLine({ match_id: "g2" }, agenda, NOW)).toBeNull();
  expect(noticeGameLine({ match_id: "g1" }, undefined, NOW)).toBeNull();
});
