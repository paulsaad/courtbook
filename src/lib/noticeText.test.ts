import { describe, expect, it } from "vitest";
import { gameTitle, noticeText } from "./noticeText";

describe("notice wording: game, never match (fixed phrases only, as the app)", () => {
  it.each([
    ["A player left your match", "A player left your game"],
    ["Match cancelled by the organizer", "Game cancelled by the organizer"],
    ["The court booking for this match was cancelled. Joining is paused until the organizer decides", "The court booking for this game was cancelled. Joining is paused until the organizer decides"],
    ["New message from Matchy McMatch", "New message from Matchy McMatch"],   // a name a person typed is never touched
  ])("%s", (body, shown) => expect(noticeText({ kind: "match_message", body })).toBe(shown));
  it("platform notices are left as written", () => {
    expect(noticeText({ kind: "booking_cancelled_platform", body: "Your match" })).toBe("Your match");
  });
});

describe("game titles", () => {
  it("Padel match → Padel game; no title stays empty", () => {
    expect(gameTitle("Padel match")).toBe("Padel game");
    expect(gameTitle(null)).toBeNull();
  });
});
