/**
 * M3 game screens (Find a game, Game): privacy and role-dependent rendering, status presentation,
 * court-cancelled handling, the no-court wording, filtering and navigation, and game writes staying
 * off. The screens render what the database returned; these tests pin what each viewer sees.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/games", useLocalSearchParams: () => ({}), useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
const mockSession = { current: { status: "signed-in", session: { user: { id: "me" } } } as unknown };
jest.mock("../lib/session", () => ({ useSession: () => mockSession.current }));

import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { GameDetailView, type DetailHandlers } from "../components/game/GameDetailView";
import { GameCard } from "../components/game/GameCard";
import { detailSections, SCREEN_FEATURES, type DetailOptions } from "../lib/gameScreens";
import { GAME_WRITES_AVAILABLE, JOIN_LATER_TEXT, MANAGE_LATER_TEXT } from "../lib/gameActions";
import { NO_COURT } from "../lib/gameFormat";
import FindAGame from "../components/game/FindAGameScreen";
import type { GameDetail, OpenGameRow, ParticipantRow } from "../lib/gameTypes";

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (ui: ReactNode) => <SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>;
const NOW = new Date("2026-11-19T10:00:00Z");

const base: GameDetail = {
  match_id: "m1", club_id: "c1", club_name: "Batroun Padel & Tennis Club", club_slug: "batroun", club_timezone: "Asia/Beirut", town: "Batroun",
  sport: "padel", start_at: "2026-11-21T16:00:00Z", end_at: "2026-11-21T17:30:00Z",
  level_min: 4, level_max: 6, level_legacy: false, my_level: 5, players_needed: 3, joined: 1, pending: null,
  status: "open", closed_reason: null, court_lost: false, note: "Friendly doubles, bring balls", join_mode: "approval",
  organizer_id: null, organizer_name: "Rami", my_status: null, i_organize: false,
  has_court: true, booking_id: null, court_name: "Court 2", started: false, finished: false, hidden: false,
};
const g = (o: Partial<GameDetail>): GameDetail => ({ ...base, ...o });
const person = (id: string, name: string, status: "accepted" | "pending", org = false): ParticipantRow =>
  ({ profile_id: id, name, level: 5, level_legacy: null, is_organizer: org, status });
const PEOPLE = [person("o", "Rami", "accepted", true), person("me", "Adam", "accepted"), person("b", "Bana", "pending"), person("j", "Joe", "pending")];
const OFF: DetailOptions = { writes: false, chat: false, report: false, now: NOW };
const ON: DetailOptions = { writes: true, chat: true, report: false, now: NOW };

async function show(d: GameDetail, people: ParticipantRow[] = [], o: DetailOptions = OFF, handlers: DetailHandlers = {}) {
  await render(wrap(<GameDetailView sections={detailSections(d, people, o)} me="me" pendingCount={d.i_organize ? d.pending ?? 0 : null} handlers={handlers} />));
}
const names = ["Rami", "Adam", "Bana", "Joe"];
const visibleNames = () => names.filter((n) => screen.queryAllByText(n).length > 0);

describe("player privacy (names only where the database returns them)", () => {
  it("A — a non-member sees counts and the organiser's name, not the players", async () => {
    await show(g({}), []);
    expect(screen.queryByTestId("player-names")).toBeNull();
    expect(screen.getByTestId("privacy-note")).toBeTruthy();
    expect(visibleNames()).toEqual(["Rami"]); // the organiser card only
  });
  it("the range is given once (Paul 26 Dec: in the hero; no second 'Levels' row in the details)", async () => {
    await show(g({}), []);
    expect(screen.getAllByText("Levels 4–6")).toHaveLength(1);
    expect(screen.queryByText("4–6")).toBeNull();
    expect(require("@testing-library/react-native").within(screen.getByTestId("details")).queryByText("Levels")).toBeNull();
  });
  it("B — a pending requester sees no names either, and the request banner", async () => {
    await show(g({ my_status: "pending" }), []);
    expect(screen.queryByTestId("player-names")).toBeNull();
    expect(screen.getByText("Names show once you're in the game.")).toBeTruthy();
    expect(screen.getByTestId("banner-pending")).toBeTruthy();
  });
  it("even if a list were passed for a non-member, the screen does not show it", async () => {
    await show(g({}), PEOPLE);
    expect(screen.queryByTestId("player-names")).toBeNull();
    expect(screen.queryByText("Adam")).toBeNull();
  });
  it("C — an accepted player sees the players (not the requests) and is marked You", async () => {
    await show(g({ my_status: "accepted" }), PEOPLE);
    expect(screen.getByTestId("player-names")).toBeTruthy();
    expect(screen.getAllByText("Adam").length).toBe(1);
    expect(screen.queryByTestId("requests")).toBeNull();
    expect(screen.queryByText("Bana")).toBeNull();
    expect(screen.getByText("You")).toBeTruthy();
  });
  it("D — the organiser sees players and the requests", async () => {
    await show(g({ i_organize: true, pending: 2 }), PEOPLE);
    expect(screen.getByTestId("requests")).toBeTruthy();
    expect(screen.getByText("Requests (2)")).toBeTruthy();
    expect(screen.getByText("Bana")).toBeTruthy();
    expect(screen.getByText("2 requests waiting")).toBeTruthy();
  });
});

describe("game writes stay off (M3-H not applied)", () => {
  it("the screen switch follows the database switch", () => {
    expect(SCREEN_FEATURES.writes).toBe(GAME_WRITES_AVAILABLE);
  });
  it("a non-member gets the joining sentence, not a button", async () => {
    await show(g({}));
    expect(screen.getByText(JOIN_LATER_TEXT)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask to join" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  });
  it("the organiser gets no Accept, Decline, Remove or Manage controls", async () => {
    await show(g({ i_organize: true, pending: 2 }), PEOPLE);
    for (const name of ["Accept", "Decline", "Manage game"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByText("Remove")).toBeNull();
    expect(screen.getByText(MANAGE_LATER_TEXT)).toBeTruthy();
  });
  it("no Withdraw or Leave while off", async () => {
    await show(g({ my_status: "pending" }));
    expect(screen.queryByText("Withdraw request")).toBeNull();
    await show(g({ my_status: "accepted" }), PEOPLE);
    expect(screen.queryByText("Leave game")).toBeNull();
  });
  it("once switched on (later, approved step) the same screen draws them without a redesign", async () => {
    const onDecide = jest.fn();
    await show(g({ i_organize: true, pending: 2 }), PEOPLE, ON, { onDecide, onRemove: jest.fn(), onSecondary: jest.fn(), onPrimary: jest.fn() });
    await fireEvent.press(screen.getAllByRole("button", { name: "Accept" })[0]);
    expect(onDecide).toHaveBeenCalledWith("b", true);
    expect(screen.getByRole("button", { name: "Remove Adam" })).toBeTruthy();
  });
});

describe("court booking cancelled (E, GR-9)", () => {
  const lost = g({ i_organize: true, pending: 0, status: "closed", closed_reason: "no_court", court_lost: true, has_court: false, court_name: null });
  it("explains that joining is paused and shows the no-court wording", async () => {
    await show(lost, [person("o", "Rami", "accepted", true)]);
    expect(screen.getByTestId("banner-court_lost")).toBeTruthy();
    expect(screen.getByText(/Joining is paused/)).toBeTruthy();
    expect(screen.getByTestId("game-status")).toHaveTextContent("Court cancelled");
    expect(screen.getByTestId("game-court")).toHaveTextContent(NO_COURT);
  });
  it("lists the organiser's three choices; while writes are off they are information, not buttons", async () => {
    await show(lost);
    for (const k of ["link", "without", "cancel"]) expect(screen.getByTestId(`choice-${k}`)).toBeTruthy();
    expect(screen.getByText("Link another existing booking")).toBeTruthy();
    expect(screen.getByText("Proceed without a MatchSlot reservation")).toBeTruthy();
    expect(screen.getByText("Cancel this game")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Link another existing booking" })).toBeNull();
    expect(screen.getByText(/Nothing books a new court/)).toBeTruthy();
  });
  it("with writes on, each choice is a button that names its choice", async () => {
    const onChoose = jest.fn();
    await show(lost, [], ON, { onChoose });
    await fireEvent.press(screen.getByRole("button", { name: "Proceed without a MatchSlot reservation" }));
    expect(onChoose).toHaveBeenCalledWith("without");
  });
  it("a player (not the organiser) sees the pause but no choices", async () => {
    await show(g({ my_status: "accepted", status: "closed", closed_reason: "no_court", court_lost: true, has_court: false, court_name: null }), PEOPLE);
    expect(screen.getByTestId("banner-court_lost")).toBeTruthy();
    expect(screen.queryByTestId("resolve")).toBeNull();
  });
});

describe("status presentation (words, not colour)", () => {
  it.each([
    ["open", {}, "Open"],
    ["full", { status: "closed" as const, closed_reason: "full" as const, joined: 3 }, "Full"],
    ["private", { status: "closed" as const, closed_reason: "organizer" as const, my_status: "accepted" as const }, "Private"],
    ["playing", { started: true, my_status: "accepted" as const }, "Playing now"],
    ["played", { started: true, finished: true, my_status: "accepted" as const }, "Played"],
    ["cancelled", { status: "cancelled" as const, my_status: "accepted" as const }, "Cancelled"],
  ])("%s", async (_n, o, label) => {
    await show(g(o), PEOPLE);
    expect(screen.getByTestId("game-status")).toHaveTextContent(label);
  });
  it("a game with a court booked through MatchSlot says so; one without says the exact P1 wording", async () => {
    await show(g({}));
    expect(screen.getByTestId("game-court")).toHaveTextContent("Court 2 · Booked through MatchSlot");
    await show(g({ has_court: false, court_name: null }));
    expect(screen.getByTestId("game-court")).toHaveTextContent(NO_COURT);
  });
  it("the hero gives screen readers one sentence with the day, time and status", async () => {
    await show(g({}));
    expect(screen.getByTestId("game-hero").props.accessibilityLabel).toBe("Padel, Saturday 21 November, 18:00 to 19:30, Open, Batroun Padel & Tennis Club · Batroun, Court 2");
  });
});

const row: OpenGameRow = {
  match_id: "g1", club_id: "c1", club_name: "Batroun Padel & Tennis Club", club_slug: "batroun", town: "Batroun", sport: "padel",
  start_at: "2026-11-21T16:00:00Z", end_at: "2026-11-21T17:30:00Z", level_min: 4, level_max: 6, level_legacy: false, my_level: 5,
  players_needed: 3, joined: 1, note: "Friendly doubles", organizer_name: "Rami", join_mode: "approval", i_joined: false, booking_id: "b1", court_name: "Court 2",
};

describe("Find a game card", () => {
  it("is one button that opens the game; the join mode is a label, not an action", async () => {
    const onPress = jest.fn();
    await render(wrap(<GameCard row={row} onPress={onPress} now={NOW} />));
    const card = screen.getByTestId("game-card-g1");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(card.props.accessibilityLabel).toMatch(/^Padel, Saturday 21 November, 18:00 to 19:30, Batroun Padel & Tennis Club, Batroun, Court 2, Levels 4–6, You're Level 5 · fits/);
    expect(screen.getByText("Ask to join")).toBeTruthy();
    await fireEvent.press(card);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
  it("a game without a booking says “No court booked through MatchSlot”, plainly", async () => {
    await render(wrap(<GameCard row={{ ...row, booking_id: null, court_name: null }} onPress={jest.fn()} now={NOW} />));
    expect(screen.getByTestId("no-court")).toHaveTextContent(NO_COURT);
  });
});

describe("Find a game board: filters ask the database, cards navigate", () => {
  const rpc = supabase.rpc as jest.Mock;
  beforeEach(() => { rpc.mockReset(); mockPush.mockReset(); mockSession.current = { status: "signed-in", session: { user: { id: "me" } } }; });
  const board = async () => {
    rpc.mockImplementation(async (fn: string) => ({ data: fn === "open_matches" ? [row] : fn === "my_levels" ? [{ sport: "padel", level: 5 }] : [], error: null }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(wrap(<QueryClientProvider client={qc}><FindAGame /></QueryClientProvider>));
    await waitFor(() => expect(screen.getByTestId("game-card-g1")).toBeTruthy());
  };
  const lastBoardCall = () => rpc.mock.calls.filter((c) => c[0] === "open_matches").at(-1)![1];

  it("default: every sport, any time, no level filter, all of Lebanon", async () => {
    await board();
    expect(lastBoardCall()).toMatchObject({ p_sport: null, p_fit: null, p_governorate: null, p_district: null });
  });
  it("sport, time and My level change what is asked for", async () => {
    await board();
    // Paul 26 Dec: sport, area and My level are in the Filters panel (When stays on screen)
    await fireEvent.press(screen.getByTestId("games-filters-toggle"));
    await fireEvent.press(screen.getByRole("button", { name: "Padel" }));
    await waitFor(() => expect(lastBoardCall().p_sport).toBe("padel"));
    await fireEvent.press(screen.getByRole("tab", { name: "Today" }));
    await fireEvent.press(screen.getByRole("button", { name: "My level (5)" }));
    await waitFor(() => expect(lastBoardCall()).toMatchObject({ p_sport: "padel", p_fit: "mine" }));
    expect(screen.getByTestId("games-filter-summary").props.children).toBe("Padel · All of Lebanon · My level (5)");
    await fireEvent.press(screen.getByRole("button", { name: "Clear filters" }));
    // back to the defaults: the first (cached) answer is shown again, nothing filtered
    await waitFor(() => expect(screen.queryByTestId("games-filters-clear")).toBeNull());
    expect(screen.getByRole("button", { name: "All sports" }).props.accessibilityState).toMatchObject({ selected: true });
  });
  it("tapping a card opens that game", async () => {
    await board();
    await fireEvent.press(screen.getByTestId("game-card-g1"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/game/[id]", params: { id: "g1" } });
  });
  it("signed out: no game function is called; a sign-in prompt is shown", async () => {
    mockSession.current = { status: "signed-out" };
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    await render(wrap(<QueryClientProvider client={qc}><FindAGame /></QueryClientProvider>));
    expect(screen.getByText("Sign in to see games")).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
});

import { asCardRow, clubGameLabel } from "../components/game/ClubGames";
import { Row } from "../app/(tabs)/bookings";
import type { ClubGameRow } from "../lib/gameTypes";

describe("Club → Games and Bookings → Games open the game", () => {
  const club: ClubGameRow = {
    match_id: "g2", club_id: "c1", club_name: "Batroun Padel & Tennis Club", club_slug: "batroun", sport: "padel",
    start_at: "2026-11-21T16:00:00Z", end_at: null, level_min: null, level_max: null, level_legacy: false, my_level: null,
    players_needed: 3, joined: 3, pending: 0, status: "closed", closed_reason: "full", note: null, join_mode: "open",
    organizer_id: "o", organizer_name: "Rami", my_status: null, i_organize: false, booking_id: null, court_name: null,
  };
  it("a club game card says the player's part or the game's state, in words", () => {
    expect(clubGameLabel({ ...club, i_organize: true })).toBe("You're organising");
    expect(clubGameLabel({ ...club, my_status: "accepted" })).toBe("Joined");
    expect(clubGameLabel({ ...club, my_status: "pending" })).toBe("Requested");
    expect(clubGameLabel(club)).toBe("Full");
    expect(clubGameLabel({ ...club, closed_reason: "no_court" })).toBe("Court cancelled");
    expect(clubGameLabel({ ...club, closed_reason: "organizer" })).toBe("Private");
    expect(clubGameLabel({ ...club, status: "open" })).toBeUndefined();
    expect(asCardRow({ ...club, my_status: "pending" }).i_joined).toBe(true);
  });
  it("a game in Bookings → Games opens the Game screen; a booking still opens the booking", async () => {
    mockPush.mockReset();
    const base = { start_at: "2026-11-21T16:00:00Z", end_at: null, club_name: "Batroun", club_slug: "b", timezone: "Asia/Beirut", title: "Padel", status: "confirmed", role: null };
    await render(<><Row r={{ ...base, kind: "match", id: "g9" }} /><Row r={{ ...base, kind: "booking", id: "b9" }} /></>);
    const [game, booking] = screen.getAllByRole("button");
    await fireEvent.press(game);
    await fireEvent.press(booking);
    expect(mockPush.mock.calls).toEqual([[{ pathname: "/game/[id]", params: { id: "g9" } }], [{ pathname: "/booking/[id]", params: { id: "b9" } }]]);
  });
});

import { ActivityRow } from "../app/activity";
import { badgeText, kindIcon, relativeTime, unreadCount } from "../lib/activity";

describe("Activity (read-only)", () => {
  const n = { id: "n1", kind: "join_request", match_id: "g1", body: "Adam wants to join your match", created_at: "2026-11-19T09:55:00Z", read_at: null };
  it("an unread row says so, shows its time, and opens the game", async () => {
    mockPush.mockReset();
    await render(<ActivityRow n={n} now={NOW} />);
    const row = screen.getByTestId("notice-n1");
    expect(row.props.accessibilityLabel).toBe("Unread. Adam wants to join your game, 5 min ago");
    await fireEvent.press(row);
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/game/[id]", params: { id: "g1" } });
  });
  it("a notice without a game is not a button", async () => {
    await render(<ActivityRow n={{ ...n, match_id: null, read_at: "2026-11-19T09:56:00Z" }} now={NOW} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByTestId("notice-n1").props.accessibilityLabel).toBe("Adam wants to join your game, 5 min ago");
  });
  it("badge, unread count, icons and times", () => {
    expect([badgeText(0), badgeText(7), badgeText(120)]).toEqual([null, "7", "99+"]);
    expect(unreadCount([n, { ...n, id: "n2", read_at: "x" }])).toBe(1);
    expect([kindIcon("match_message"), kindIcon("booking_unlinked"), kindIcon("something_new")]).toEqual(["chat", "court", "bell"]);
    expect(relativeTime("2026-11-19T09:59:40Z", NOW)).toBe("Just now");
    expect(relativeTime("2026-11-19T07:00:00Z", NOW)).toBe("3 h ago");
    expect(relativeTime("2026-11-18T12:00:00Z", NOW)).toBe("Yesterday");
    expect(relativeTime("2026-11-14T12:00:00Z", NOW)).toBe("Sat 14 Nov");
  });
});

import { E2E_BOARD, E2E_SCREENS, e2eClient, e2eDetail } from "../lib/e2eGamesData";
import { gameKeys } from "../lib/games";
import { DEFAULT_FILTERS } from "../lib/gameFilters";

describe("emulator screenshot route (test builds only)", () => {
  it("is on only in the emulator test build (EXPO_PUBLIC_E2E=1)", () => expect(E2E_SCREENS).toBe(process.env.EXPO_PUBLIC_E2E === "1"));
  it("holds the sample answers fresh, so the screens make no call", () => {
    const qc = e2eClient("board", "A", "me");
    expect(qc.getQueryData(gameKeys.board(DEFAULT_FILTERS))).toBe(E2E_BOARD);
    expect(qc.getQueryState(gameKeys.board(DEFAULT_FILTERS))!.dataUpdatedAt).toBeGreaterThan(Date.now());
  });
  it.each(["A", "B", "C", "D", "E", "playing", "played", "private", "full", "cancelled", "nocourt"])("state %s renders", async (st) => {
    const { d, people } = e2eDetail(st, "me");
    await render(wrap(<GameDetailView sections={detailSections(d, people, OFF)} me="me" pendingCount={d.i_organize ? d.pending ?? 0 : null} />));
    expect(screen.getByTestId("game-hero")).toBeTruthy();
  });
});

import { activityKey, markRead, type Notice } from "../lib/activity";
import Activity from "../app/activity";

describe("Activity marks notices read (0121: mark_notices_read_v, the (id, rev) shown, own rows)", () => {
  const rows: Notice[] = [
    { id: "n1", kind: "join_request", match_id: "g1", body: "Adam wants to join your match", created_at: "2026-11-19T09:55:00Z", read_at: null, rev: 1 },
    { id: "n2", kind: "player_left", match_id: "g2", body: "Rami left", created_at: "2026-11-19T09:00:00Z", read_at: null, rev: 3 },
    { id: "n3", kind: "player_left", match_id: "g1", body: "Joe left your match", created_at: "2026-11-18T09:00:00Z", read_at: "2026-11-18T10:00:00Z", rev: 1 },
  ];
  const rpc = supabase.rpc as jest.Mock;
  const answer = (o: { marked?: number; stale?: string[] } = {}) => ({ data: { marked: o.marked ?? 1, stale: o.stale ?? [], unknown: [] }, error: null });
  beforeEach(() => { rpc.mockReset(); rpc.mockImplementation(async (fn: string) => (fn === "mark_notices_read_v" ? answer() : { data: null, error: null })); mockSession.current = { status: "signed-in", session: { user: { id: "me" } } }; });

  it("marks exactly the given (id, rev) and clears them in the cache (badges drop at once)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    qc.setQueryData(activityKey, rows);
    await markRead(qc, [{ id: "n1", rev: 1 }]);
    expect(rpc).toHaveBeenCalledWith("mark_notices_read_v", { p_items: [{ id: "n1", rev: 1 }] });
    expect(qc.getQueryData<Notice[]>(activityKey)!.map((r) => !!r.read_at)).toEqual([true, false, true]);
  });
  it("a notice refreshed since it was shown (stale) stays unread, and the list is read again", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    qc.setQueryData(activityKey, rows);
    const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    rpc.mockResolvedValueOnce(answer({ marked: 0, stale: ["n2"] }));
    await markRead(qc, [{ id: "n2", rev: 3 }]);
    expect(qc.getQueryData<Notice[]>(activityKey)![1].read_at).toBeNull();
    expect(inv).toHaveBeenCalledWith(expect.objectContaining({ queryKey: activityKey, predicate: expect.any(Function) }));   // the list; counts folded separately
  });
  it("a refused call changes nothing", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    qc.setQueryData(activityKey, rows);
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    await markRead(qc, [{ id: "n1", rev: 1 }]);
    expect(qc.getQueryData<Notice[]>(activityKey)![0].read_at).toBeNull();
  });
  // 0.8.0 read rules (Option A): opening Activity marks nothing; a row is read when IT has been on screen for 1 s
  const viewable = async (_r: unknown, ids: string[], on = true) => {
    await act(async () => { screen.getByTestId("activity-list").props.onViewableItemsChanged({ changed: ids.map((key) => ({ key, isViewable: on })), viewableItems: [] }); });
  };
  it("opening Activity marks nothing; only the rows seen for 1 s are marked (as the version shown, via app-activity)", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    try {
      const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
      qc.setQueryData(activityKey, rows, { updatedAt: Date.now() + 86_400_000 });
      const r = await render(wrap(<QueryClientProvider client={qc}><Activity /></QueryClientProvider>));
      await act(async () => { await jest.advanceTimersByTimeAsync(3_000); });
      expect(rpc.mock.calls.filter((c) => c[0] === "mark_notices_read_v")).toHaveLength(0);   // opened: nothing marked
      await viewable(r as never, ["n1"]);
      await act(async () => { await jest.advanceTimersByTimeAsync(1_100); });
      expect(rpc).toHaveBeenCalledWith("mark_notices_read_v", { p_items: [{ id: "n1", rev: 1 }], p_read_via: "app-activity" });
      expect(rpc.mock.calls.filter((c) => c[0] === "mark_notices_read_v")).toHaveLength(1);   // n2 (below the fold) not
      expect(screen.getByTestId("notice-n1").props.accessibilityLabel).toMatch(/^Unread\./);   // stays bold this visit
      expect(screen.getByTestId("notice-n3").props.accessibilityLabel).not.toMatch(/^Unread\./);
    } finally { jest.useRealTimers(); }
  });
  // review 6 Dec: the cache is updated by exact version only
  it("a refreshed version that reaches the cache during the call stays unread (id AND rev matched)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    qc.setQueryData(activityKey, rows);
    rpc.mockImplementationOnce(async () => {
      // the server refreshes n1 in place (rev 2) and the list is re-read while the mark of rev 1 is on its way
      qc.setQueryData<Notice[]>(activityKey, (r) => r!.map((n) => (n.id === "n1" ? { ...n, body: "Adam and Rami want to join", rev: 2 } : n)));
      return answer({ marked: 1 });
    });
    await markRead(qc, [{ id: "n1", rev: 1 }]);
    expect(qc.getQueryData<Notice[]>(activityKey)![0]).toMatchObject({ id: "n1", rev: 2, read_at: null });
  });
  it("an unknown notice (gone, or not this account's) is not marked locally; the list is read again", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    qc.setQueryData(activityKey, rows);
    const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    rpc.mockResolvedValueOnce({ data: { marked: 0, stale: [], unknown: ["n1"] }, error: null });
    await markRead(qc, [{ id: "n1", rev: 1 }]);
    expect(qc.getQueryData<Notice[]>(activityKey)![0].read_at).toBeNull();
    expect(inv).toHaveBeenCalledWith(expect.objectContaining({ queryKey: activityKey, predicate: expect.any(Function) }));   // the list; counts folded separately
  });
  it("a failed mark on the open Activity screen is tried again (2 s, 8 s, 30 s), then stops", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    try {
      rpc.mockImplementation(async (fn: string) => (fn === "mark_notices_read_v" ? { data: null, error: { message: "network" } } : { data: null, error: null }));
      const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
      qc.setQueryData(activityKey, rows, { updatedAt: Date.now() + 86_400_000 });
      const r = await render(wrap(<QueryClientProvider client={qc}><Activity /></QueryClientProvider>));
      const tries = () => rpc.mock.calls.filter((c) => c[0] === "mark_notices_read_v").length;
      await act(async () => { await jest.advanceTimersByTimeAsync(50); });
      expect(tries()).toBe(0);                                       // opened: nothing marked
      await viewable(r as never, ["n1"]);
      await act(async () => { await jest.advanceTimersByTimeAsync(1_050); });
      expect(tries()).toBe(1);
      await act(async () => { await jest.advanceTimersByTimeAsync(2_000); });
      expect(tries()).toBe(2);
      await act(async () => { await jest.advanceTimersByTimeAsync(8_000); });
      expect(tries()).toBe(3);
      await act(async () => { await jest.advanceTimersByTimeAsync(30_000); });
      expect(tries()).toBe(4);
      await act(async () => { await jest.advanceTimersByTimeAsync(120_000); });
      expect(tries()).toBe(4);   // bounded: no endless loop
      await r.unmount();
    } finally { jest.useRealTimers(); }
  });
});

// P4 (device test, 5 Dec): no Organiser card repeating the players list; a lower, shorter action bar.
describe("Game: the organiser is not repeated, and the action bar is compact", () => {
  const flat = (st: unknown) => jest.requireActual("react-native").StyleSheet.flatten(st);
  it("a member: the organiser is named once (in Players, with Host); the note stays, under its own heading", async () => {
    await show(g({ my_status: "accepted" }), PEOPLE);
    expect(screen.queryByTestId("organiser")).toBeNull();
    expect(screen.getAllByText("Rami")).toHaveLength(1);
    expect(screen.getByText("Host")).toBeTruthy();
    expect(screen.getByTestId("organiser-note")).toBeTruthy();
    expect(screen.getByText("“Friendly doubles, bring balls”")).toBeTruthy();
  });
  it("a member, no note: nothing about the organiser beyond the Players row", async () => {
    await show(g({ my_status: "accepted", note: null }), PEOPLE);
    expect(screen.queryByTestId("organiser")).toBeNull();
    expect(screen.queryByTestId("organiser-note")).toBeNull();
  });
  it("a non-member (no names): the Organiser card stays, with the name and the note", async () => {
    await show(g({}), []);
    expect(screen.getByTestId("organiser")).toBeTruthy();
    expect(screen.getByText("Rami")).toBeTruthy();
    expect(screen.getByText("“Friendly doubles, bring balls”")).toBeTruthy();
  });
  it("with Leave game under Chat: at most 8 pt above and none below the links (their 48 pt targets give the room)", async () => {
    await show(g({ my_status: "accepted" }), PEOPLE, ON, { onPrimary: jest.fn(), onSecondary: jest.fn() });
    const bar = flat(screen.getByTestId("action-bar").props.style);
    expect(bar.paddingTop).toBeLessThanOrEqual(8);
    expect(bar.paddingBottom).toBe(0);
    expect(bar.gap ?? 0).toBe(0);
    let n = screen.getByText("Leave game").parent;
    while (n && !flat(n.props.style)?.minHeight) n = n.parent;
    expect(flat(n?.props.style).minHeight).toBeGreaterThanOrEqual(48);
  });
});

// Device test, 5 Dec: after the organiser cancelled, an accepted player's Game screen still said "You're in" and showed
// free places beside a "Cancelled" status. Cancellation now takes precedence, for every role. The court-cancelled state
// (game still on, joining paused) is separate and checked for every role too.
describe("a cancelled game, for each role", () => {
  const CANCELLED = { status: "cancelled" as const, joined: 1, players_needed: 3 };
  const roles = [
    ["organiser", { i_organize: true, my_status: null, pending: 1 }, "You cancelled this game. It won't take place. Your players were told."],
    ["accepted player", { my_status: "accepted" as const }, "The organiser cancelled this game. It won't take place."],
    ["pending applicant", { my_status: "pending" as const }, "The organiser cancelled this game. It won't take place."],
    ["outsider", { my_status: null }, "The organiser cancelled this game. It won't take place."],
  ] as const;
  it.each(roles)("%s: one cancelled notice; no You're in, request banner, free places or join/approval actions", async (_r, o, sentence) => {
    const people = ("i_organize" in o && o.i_organize) || o.my_status === "accepted" ? PEOPLE : [];
    await show(g({ ...CANCELLED, ...o }), people, ON, { onPrimary: jest.fn(), onSecondary: jest.fn(), onDecide: jest.fn() });
    expect(screen.getByTestId("banner-cancelled")).toHaveTextContent(`Game cancelled${sentence}`);
    expect(screen.getAllByTestId(/^banner-/)).toHaveLength(1);
    expect(screen.getByTestId("game-status")).toHaveTextContent("Cancelled");
    for (const id of ["banner-accepted", "banner-pending", "banner-waiting", "banner-court_lost"]) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByText("You're in.")).toBeNull();
    expect(screen.queryByText(/spots? left/)).toBeNull();
    expect(screen.queryByText(/places filled/)).toBeNull();
    for (const t of ["Join", "Ask to join", "Withdraw request", "Leave game", "Manage game", "Accept", "Decline", "Choose what to do"]) expect(screen.queryByText(t)).toBeNull();
  });
  it("accepted player: the history stays (players list), chat stays readable, and Hide from my games is offered", async () => {
    await show(g({ ...CANCELLED, my_status: "accepted" }), PEOPLE, ON, { onPrimary: jest.fn(), onSecondary: jest.fn() });
    expect(screen.getByTestId("player-names")).toBeTruthy();
    expect(screen.getByText("2 of 4 players")).toBeTruthy();
    expect(screen.getByText("Chat")).toBeTruthy();
    expect(screen.getByText("Hide from my games")).toBeTruthy();
  });
  it("organiser: chat and Hide from my games; no Manage, no requests to decide", async () => {
    await show(g({ ...CANCELLED, i_organize: true, my_status: null, pending: 1 }), PEOPLE, ON, { onPrimary: jest.fn(), onSecondary: jest.fn(), onDecide: jest.fn() });
    expect(screen.getByText("Chat")).toBeTruthy();
    expect(screen.getByText("Hide from my games")).toBeTruthy();
    expect(screen.queryByTestId("requests")).toBeNull();
  });
});

describe("court booking cancelled, game still on (joining paused), for each role", () => {
  const LOST = { court_lost: true, status: "open" as const, joined: 1, players_needed: 3 };
  it("organiser: the paused notice for them and 'Choose what to do'; no Cancelled status", async () => {
    await show(g({ ...LOST, i_organize: true, my_status: null, pending: 0 }), PEOPLE, ON, { onPrimary: jest.fn(), onSecondary: jest.fn() });
    expect(screen.getByTestId("banner-court_lost")).toHaveTextContent(/Joining is paused until you decide\./);
    expect(screen.getByText("Choose what to do")).toBeTruthy();
    expect(screen.queryByTestId("banner-cancelled")).toBeNull();
  });
  it("accepted player: still in (You're in), told joining is paused, can chat and leave", async () => {
    await show(g({ ...LOST, my_status: "accepted" }), PEOPLE, ON, { onPrimary: jest.fn(), onSecondary: jest.fn() });
    expect(screen.getByTestId("banner-court_lost")).toBeTruthy();
    expect(screen.getByTestId("banner-accepted")).toBeTruthy();
    expect(screen.getByText("Chat")).toBeTruthy();
    expect(screen.getByText("Leave game")).toBeTruthy();
    expect(screen.queryByTestId("banner-cancelled")).toBeNull();
  });
  it("pending applicant: told joining is paused; can withdraw; no join action", async () => {
    await show(g({ ...LOST, my_status: "pending" }), [], ON, { onPrimary: jest.fn(), onSecondary: jest.fn() });
    expect(screen.getByTestId("banner-court_lost")).toBeTruthy();
    expect(screen.getByText("Withdraw request")).toBeTruthy();
    expect(screen.queryByTestId("game-primary")).toBeNull();   // no Join / Ask to join action ("How to join" stays a detail)
  });
  it("outsider: told joining is paused; no Join or Ask to join; no free places advertised", async () => {
    await show(g({ ...LOST, my_status: null }), [], ON, { onPrimary: jest.fn(), onSecondary: jest.fn() });
    expect(screen.getByTestId("banner-court_lost")).toBeTruthy();
    expect(screen.queryByTestId("game-primary")).toBeNull();
    expect(screen.queryByText(/spots? left/)).toBeNull();
    expect(screen.getByText("Joining paused")).toBeTruthy();
  });
});
