/**
 * P4 (device test, 5 Dec): the older notices are one long sentence. Activity shows a short headline and the rest
 * underneath, for the fixed database sentences only; the accessible label still reads the whole sentence.
 */
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));

import { render, screen } from "@testing-library/react-native";
import { ActivityRow } from "../app/activity";
import { noticeParts, type Notice } from "../lib/activity";

const n = (kind: string, body: string): Notice => ({ id: kind, kind, match_id: "m1", body, created_at: "2026-12-02T10:00:00Z", read_at: null });

describe("noticeParts", () => {
  it.each([
    ["booking_moved", "The club moved the court booking for your match — check the new time and court",
      "The club moved the court booking for your game", "Check the new time and court"],
    ["booking_unlinked", "The court booking for your match was cancelled. Choose what to do: link another booking, go ahead without one, or cancel the match",
      "The court booking for your game was cancelled.", "Choose what to do: link another booking, go ahead without one, or cancel the game"],
    ["match_cancelled", "Match cancelled: the organizer closed their account", "Game cancelled", "The organizer closed their account"],
    ["match_full_waiting", "The match is full. You're on the waiting list; the organizer can still add you if a place opens",
      "The game is full.", "You're on the waiting list; the organizer can still add you if a place opens"],
    ["court_resolved", "Your match goes ahead. No court is booked through MatchSlot — the organizer is arranging it",
      "Your game goes ahead.", "No court is booked through MatchSlot — the organizer is arranging it"],
  ])("%s: headline and detail", (kind, body, headline, detail) => {
    expect(noticeParts({ kind, body })).toEqual({ headline, detail });
  });
  it("a short fixed sentence stays whole", () => {
    expect(noticeParts({ kind: "match_cancelled", body: "Match cancelled by the organizer" })).toEqual({ headline: "Game cancelled by the organizer", detail: null });
  });
  it("an abbreviation in a club name does not split (\"St. George\")", () => {
    expect(noticeParts({ kind: "court_resolved", body: "Your padel game is now at St. George Club, Court 2" }).detail).toBeNull();
  });
  it.each(["match_message", "join_request", "player_joined", "player_removed"])("%s (can hold a typed name or message) is never split", (kind) => {
    expect(noticeParts({ kind, body: "Nour: see you at 6. Bring balls — thanks" })).toEqual({ headline: "Nour: see you at 6. Bring balls — thanks", detail: null });
  });
});

describe("the Activity row", () => {
  it("shows the headline and the detail on separate lines; the label reads the whole sentence", async () => {
    const body = "The club moved the court booking for your match — check the new time and court";
    await render(<ActivityRow n={n("booking_moved", body)} now={new Date("2026-12-02T11:00:00Z")} />);
    expect(screen.getByTestId("notice-headline-booking_moved").props.children).toBe("The club moved the court booking for your game");
    expect(screen.getByTestId("notice-detail-booking_moved").props.children).toBe("Check the new time and court");
    expect(screen.getByTestId("notice-booking_moved").props.accessibilityLabel).toContain("The club moved the court booking for your game — check the new time and court");
  });
});
