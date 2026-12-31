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

import { noticeText } from "../lib/activity";
it("notices say game, not match, and never touch a typed name", () => {
  expect(noticeText({ kind: "join_request", body: "Rami wants to join your match" })).toBe("Rami wants to join your game");
  expect(noticeText({ kind: "match_cancelled", body: "Match cancelled by the organizer" })).toBe("Game cancelled by the organizer");
  expect(noticeText({ kind: "player_joined", body: "Matchy joined your match" })).toBe("Matchy joined your game");
  expect(noticeText({ kind: "join_declined", body: "The organizer could not take you for this match" })).toBe("The organizer could not take you for this game");
});
