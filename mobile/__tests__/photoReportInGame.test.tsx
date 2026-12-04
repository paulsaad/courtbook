/**
 * B3 (#191 spec): "Report photo" next to a co-player whose picture this viewer is shown, in the game's players list.
 * Never for the viewer's own picture, never for a player without a visible picture (no version from the server).
 * It sends the existing player report (no new moderation path): reason inappropriate, note starting "Profile photo".
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(async () => ({ data: [], error: null })), from: jest.fn(), auth: { getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/games", useLocalSearchParams: () => ({}) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));

import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GameDetailView } from "../components/game/GameDetailView";
import { detailSections, type DetailOptions } from "../lib/gameScreens";
import { PHOTO_REPORT, reportArgs } from "../lib/safety";
import type { GameDetail, ParticipantRow } from "../lib/gameTypes";

const base = {
  match_id: "m1", club_id: "c1", club_name: "Club", club_slug: "club", club_timezone: "Asia/Beirut", town: "Batroun",
  sport: "padel", start_at: "2026-11-21T16:00:00Z", end_at: "2026-11-21T17:30:00Z",
  level_min: 4, level_max: 6, level_legacy: false, my_level: 5, players_needed: 3, joined: 2, pending: null,
  status: "open", closed_reason: null, court_lost: false, note: null, join_mode: "approval",
  organizer_id: "o", organizer_name: "Rami", my_status: "accepted", i_organize: false,
  has_court: true, booking_id: null, court_name: "Court 2", started: false, finished: false, hidden: false,
} as GameDetail;
const p = (id: string, name: string, org = false): ParticipantRow => ({ profile_id: id, name, level: 5, level_legacy: null, is_organizer: org, status: "accepted" });
const PEOPLE = [p("o", "Rami", true), p("me", "Adam"), p("x", "Nour")];
const O: DetailOptions = { writes: false, chat: false, report: true, now: new Date("2026-11-19T10:00:00Z") };
const metrics = { frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

async function show(photos: Map<string, number>, onReportPhoto?: jest.Mock) {
  await render(
    <SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={new QueryClient()}>
      <GameDetailView sections={detailSections(base, PEOPLE, O)} me="me" pendingCount={null} photos={photos} handlers={{ onReportPhoto }} />
    </QueryClientProvider></SafeAreaProvider>,
  );
}

describe("Report photo in the players list", () => {
  it("only next to co-players whose picture is shown; never for my own; never without a picture", async () => {
    const on = jest.fn();
    await show(new Map([["o", 11], ["me", 12]]), on);   // Rami and I have visible pictures; Nour has none
    expect(screen.getByTestId("report-photo-o")).toBeTruthy();
    expect(screen.queryByTestId("report-photo-me")).toBeNull();
    expect(screen.queryByTestId("report-photo-x")).toBeNull();
    await fireEvent.press(screen.getByTestId("report-photo-o"));
    expect(on).toHaveBeenCalledWith({ profile_id: "o", name: "Rami" });
  });
  it("a named button for screen readers", async () => {
    await show(new Map([["o", 11]]), jest.fn());
    const b = screen.getByTestId("report-photo-o");
    expect(b.props.accessibilityRole).toBe("button");
    expect(b.props.accessibilityLabel).toBe("Report Rami's photo");
  });
  it("no report handler (reporting not available): no button", async () => {
    await show(new Map([["o", 11]]), undefined);
    expect(screen.queryByTestId("report-photo-o")).toBeNull();
  });
  it("what it sends: the existing player report, inappropriate, 'Profile photo. …'", () => {
    expect(reportArgs(PHOTO_REPORT.key, "offensive")).toEqual({ reason: "inappropriate", note: "Profile photo. offensive" });
  });
});
