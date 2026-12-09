/**
 * Read rules on the screens (0.8.0 plan §2.2): which content shows which notice, the regions the game and booking pages
 * register, the "New" label, and the exact versions sent with their provenance (read_via, CONTRACT-080 §4).
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null }, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GameDetailView } from "../components/game/GameDetailView";
import { detailSections, type DetailOptions } from "../lib/gameScreens";
import type { GameDetail, ParticipantRow } from "../lib/gameTypes";
import { SeenProvider } from "../lib/seenScreen";
import { BOOKING_KINDS, bookingRegion, GAME_REGIONS, gameRegion, requestRegion, rowRegion } from "../lib/seenMap";
import { __resetReadVia, markNotices } from "../lib/activity";

describe("which content shows which notice", () => {
  it.each([
    ["join_request", "a", "request:a"],
    ["join_accepted", null, "status"], ["join_declined", null, "status"], ["player_removed", null, "status"],
    ["player_joined", null, "players"], ["player_left", null, "players"], ["match_full_waiting", null, "players"],
    ["match_cancelled", null, "cancelled"],
    ["booking_moved", null, "court"], ["booking_unlinked", null, "court"], ["court_resolved", null, "court"], ["court_lost", null, "court"],
  ])("%s → %s", (kind, actor, region) => { expect(gameRegion({ kind, actor_id: actor })).toBe(region); });
  it("a join request without its requester is never marked by the game page", () => {
    expect(gameRegion({ kind: "join_request", actor_id: null })).toBeNull();
  });
  it("an unknown kind is never marked by the game or booking page (Activity only)", () => {
    for (const kind of ["photo_approved", "something_added_later", "match_message", "booking_confirmed"]) expect(gameRegion({ kind })).toBeNull();
    expect(bookingRegion({ kind: "something_added_later" })).toBeNull();
    expect(rowRegion("n1")).toBe("row:n1");
  });
  it("booking notices → the booking summary", () => {
    for (const kind of BOOKING_KINDS) expect(bookingRegion({ kind })).toBe("summary");
  });
  it("every mapped game kind has a region the game page draws", () => {
    expect(new Set(Object.values(GAME_REGIONS))).toEqual(new Set(["status", "players", "cancelled", "court"]));
  });
});

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const base: GameDetail = {
  match_id: "m1", club_id: "c1", club_name: "Batroun", club_slug: "batroun", club_timezone: "Asia/Beirut", town: "Batroun",
  sport: "padel", start_at: "2026-11-21T16:00:00Z", end_at: "2026-11-21T17:30:00Z",
  level_min: 4, level_max: 6, level_legacy: false, my_level: 5, players_needed: 3, joined: 1, pending: 2,
  status: "open", closed_reason: null, court_lost: false, note: null, join_mode: "approval",
  organizer_id: "me", organizer_name: "Rami", my_status: null, i_organize: true,
  has_court: true, booking_id: null, court_name: "Court 2", started: false, finished: false, hidden: false,
};
const person = (id: string, name: string, status: "accepted" | "pending", org = false): ParticipantRow =>
  ({ profile_id: id, name, level: 5, level_legacy: null, is_organizer: org, status });
const PEOPLE = [person("me", "Rami", "accepted", true), person("b", "Bana", "pending"), person("j", "Joe", "pending")];
const ON: DetailOptions = { writes: true, chat: true, report: false, now: new Date("2026-11-19T10:00:00Z") };

function showGame(d: GameDetail, newRegions: string[] = []) {
  const registered: string[][] = [];
  const ctx = { register: (names: string[]) => { registered.push(names); return () => {}; }, check: () => {}, newRegions: new Set(newRegions), viewportRef: jest.fn(), onScroll: jest.fn() };
  const ui: ReactNode = (
    <SafeAreaProvider initialMetrics={metrics}>
      <SeenProvider value={ctx}><GameDetailView sections={detailSections(d, PEOPLE, ON)} me="me" pendingCount={d.i_organize ? d.pending ?? 0 : null} handlers={{ onDecide: jest.fn() }} /></SeenProvider>
    </SafeAreaProvider>
  );
  return { registered, ctx, ui };
}

describe("the game page registers the content that shows each notice", () => {
  it("organiser: the status card (status, court), each request row, and the players section", async () => {
    const { registered, ctx, ui } = showGame(base);
    await render(ui);
    expect(registered).toEqual(expect.arrayContaining([["status", "court"], [requestRegion("b")], [requestRegion("j")], ["players"]]));
    expect(ctx.viewportRef).toHaveBeenCalled();                    // the game's scroll view is the viewport
  });
  it("a cancelled game: the cancelled banner and the status card both show match_cancelled", async () => {
    const { registered, ui } = showGame({ ...base, status: "cancelled" });
    await render(ui);
    expect(registered).toEqual(expect.arrayContaining([["cancelled"], ["status", "court", "cancelled"]]));
  });
  it("a request unread when it appeared: 'New' and an emerald edge on that row only", async () => {
    const { ui } = showGame(base, [requestRegion("j")]);
    await render(ui);
    expect(screen.getByTestId("request-new-j")).toHaveTextContent("New");
    expect(screen.queryByTestId("request-new-b")).toBeNull();
  });
});

describe("exact versions with their provenance (CONTRACT-080 §4)", () => {
  const rpc = jest.fn();
  beforeEach(() => { rpc.mockReset(); __resetReadVia(); });
  it("sends p_read_via with the exact (id, rev)", async () => {
    rpc.mockResolvedValue({ data: { marked: 1, stale: [], unknown: [] }, error: null });
    await markNotices([{ id: "n1", rev: 2 }], rpc, "app-game");
    expect(rpc).toHaveBeenCalledWith("mark_notices_read_v", { p_items: [{ id: "n1", rev: 2 }], p_read_via: "app-game" });
  });
  it("a database before 0124 (no p_read_via): retried once without it, then never sent again this session", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "Could not find the function public.mark_notices_read_v(p_items, p_read_via)" } })
       .mockResolvedValue({ data: { marked: 1, stale: [], unknown: [] }, error: null });
    await markNotices([{ id: "n1", rev: 1 }], rpc, "app-booking");
    await markNotices([{ id: "n2", rev: 1 }], rpc, "app-booking");
    expect(rpc.mock.calls.map((c) => Object.keys(c[1]))).toEqual([["p_items", "p_read_via"], ["p_items"], ["p_items"]]);
  });
  it("other errors are not retried", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST301", message: "JWT expired" } });
    await expect(markNotices([{ id: "n1", rev: 1 }], rpc, "app-activity")).rejects.toBeTruthy();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
