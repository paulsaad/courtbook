let mockGames: unknown[] = [];
let mockDir: unknown[] = [];
/** UX simplification (26 Dec), Home. Mocks as homeRedesign.test.tsx.
 * Home (#234, approved 4 Dec): the emblem composition (120 dp until Direction A, Paul 13 Dec: 72 dp) and stacks on narrow screens and large text;
 * pull-to-refresh renews court availability, the next booking, the games section and the playing areas.
 */
const mockRefetch = { slots: jest.fn(), agenda: jest.fn(), games: jest.fn(), prefs: jest.fn() };
const dims = { width: 393, height: 852, scale: 3, fontScale: 1 };
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: () => dims }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
// The header icons have their own tests (homeActivityBell.test.tsx); here only that Home places them in the brand's corner.
jest.mock("../components/ActivityBell", () => ({ HomeHeaderIcons: () => { const { View } = jest.requireActual("react-native"); return <View testID="home-activity-bell" />; } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() }, Stack: { Screen: () => null }, useFocusEffect: () => {} }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}) }));
jest.mock("expo-image", () => ({ Image: () => null }));
// useQuery: the A+ ticket's club logo read (initials while it has no answer)
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }), useQuery: () => ({ data: undefined, isPending: true }) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../components/HomeExtras", () => ({ AreasQuestionCard: () => null, YourClubsRow: () => null }));
jest.mock("../components/PendingReservation", () => ({ PendingReservationBanner: () => null }));
jest.mock("../lib/sportNames", () => ({ useSportName: () => (c: string) => c[0].toUpperCase() + c.slice(1) }));
const q = (data: unknown, refetch: jest.Mock) => ({ data, isPending: false, isError: false, isSuccess: true, isRefetching: false, fetchStatus: "idle", refetch });
jest.mock("../lib/playing", () => ({ usePlayingPrefs: () => q({ asked: true, areas: [{ governorate: "north", district: "batroun", town: null, label: "Batroun" }], last: null }, mockRefetch.prefs) }));
jest.mock("../lib/games", () => ({ ...jest.requireActual("../lib/games"), useAreas: () => ({ data: [] }), useOpenGames: () => q(mockGames, mockRefetch.games) }));
jest.mock("../lib/bookings", () => ({ ...jest.requireActual("../lib/bookings"), useAgenda: () => q([], mockRefetch.agenda) }));
// Home's free-today count comes from club_discovery (perf, 7 Dec), not every club's slots
jest.mock("../lib/clubDirectory", () => ({ ...jest.requireActual("../lib/clubDirectory"), useHomeDirectory: () => q(mockDir, mockRefetch.slots) }));

import { StyleSheet } from "react-native";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Home from "../app/(tabs)/index";

const show = () => render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: dims.width, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Home /></SafeAreaProvider>);
const at = (h: number) => { const d = new Date(); d.setUTCHours(h, 0, 0, 0); return d.toISOString(); };
const game = (i: number) => ({ match_id: `g${i}`, club_id: "c", club_name: `Club ${i}`, club_slug: "c", town: "Batroun", sport: "padel", start_at: at(20), end_at: at(21), level_min: 2, level_max: 4, level_legacy: false, my_level: 3, players_needed: 4, joined: 2, note: "long organiser note that stays on the game page", organizer_name: "Rana", join_mode: "open", i_joined: false, booking_id: null, court_name: null });
beforeEach(() => { mockGames = []; mockDir = []; });

describe("Home (UX 26 Dec)", () => {
  it("no separate date line; a short greeting; Book a court is the main action, Find a game and Find a coach beside each other", async () => {
    await show();
    expect(screen.queryByText(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) \d/)).toBeNull();
    expect(within(screen.getByTestId("home-greeting")).getByText(/^Good (morning|afternoon|evening)$/)).toBeTruthy();
    const primary = screen.getByTestId("home-find-court");
    expect(StyleSheet.flatten(primary.props.style).backgroundColor).toBe("#063D30");
    for (const id of ["home-find-game", "home-coaches"]) expect(screen.getByTestId(id)).toBeTruthy();
  });
  // "free today" is the club's (Beirut) day: pin the clock to midday so "in an hour" is still today whenever CI runs
  // (the test failed after 23:00 Beirut, 27 Dec). Only Date is faked; timers stay real.
  const midday = () => jest.useFakeTimers({ now: new Date("2026-12-27T10:00:00Z"), doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout", "queueMicrotask", "hrtime", "performance", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback"] });
  afterEach(() => jest.useRealTimers());
  it("every sport with free courts today is reachable on the screen: chips wrap (no sideways scroll); past five, +N more shows the rest in place", async () => {
    midday();
    const soon = new Date(Date.now() + 3600_000).toISOString();
    mockDir = [{ next_free_at: soon, sports: ["padel", "tennis", "football", "basketball", "squash", "volleyball", "badminton"] }];
    await show();
    const row = screen.getByTestId("home-sports");
    expect(row.props.horizontal).toBeUndefined();
    expect(StyleSheet.flatten(row.props.style).flexWrap).toBe("wrap");
    for (const s of ["Padel", "Tennis", "Football", "Basketball"]) expect(within(row).getByText(s)).toBeTruthy();
    expect(within(row).getByText("+3 more")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("home-sports-more"));
    for (const s of ["Squash", "Volleyball", "Badminton"]) expect(within(screen.getByTestId("home-sports")).getByText(s)).toBeTruthy();
    expect(screen.queryByTestId("home-sports-more")).toBeNull();
  });
  it("five sports or fewer: all shown, no +N chip", async () => {
    midday();
    mockDir = [{ next_free_at: new Date(Date.now() + 3600_000).toISOString(), sports: ["padel", "tennis", "football", "basketball", "squash"] }];
    await show();
    expect(within(screen.getByTestId("home-sports")).getByText("Squash")).toBeTruthy();
    expect(screen.queryByTestId("home-sports-more")).toBeNull();
  });
  it("the areas are one compact line that opens the area flow", async () => {
    await show();
    const line = screen.getByTestId("home-areas");
    expect(within(line).getByText("Batroun")).toBeTruthy();
    expect(within(line).getByText("Change")).toBeTruthy();
  });
  it("open games: at most three compact rows (no organiser note), then See all", async () => {
    mockGames = [1, 2, 3, 4, 5].map(game);
    await show();
    expect(screen.getAllByTestId("home-game")).toHaveLength(3);
    expect(screen.queryByText(/organiser note/)).toBeNull();
    expect(within(screen.getByTestId("home-games")).getByText("See all")).toBeTruthy();
  });
  it("no open games: one line and Post a game", async () => {
    await show();
    expect(screen.getByText("No open games right now.")).toBeTruthy();
    expect(screen.getByTestId("home-post-game")).toBeTruthy();
  });
  it("no upcoming booking: one line, no second Find a court button", async () => {
    await show();
    expect(screen.getByTestId("home-no-booking")).toBeTruthy();
    expect(screen.queryByText("Find a court")).toBeNull();
  });
});

describe("Games board filters (Paul 26 Dec)", () => {
  it("one compact Filters button opens sport, area and level; no sideways row; When stays on screen", () => {
    const src = require("fs").readFileSync(require("path").join(__dirname, "../components/game/FindAGameScreen.tsx"), "utf8") as string;
    expect(src).not.toMatch(/<ScrollView horizontal[^>]*accessibilityLabel=\{tr\("Sport"\)\}/);
    expect(src).toMatch(/testID="games-filters-toggle"/);
    expect(src).toMatch(/\{filtersOpen \? \(\s*<View style=\{\{ gap: space\.sm \}\} testID="games-filters-panel">/);
  });
});

describe("Arabic header (Paul 26 Dec): the slogan stays FIND • BOOK • PLAY; brand and icons share one plain row", () => {
  it("the slogan row is forced left to right, FIND • BOOK • PLAY in that order; the icons are the row's last item (no absolute offset), so right to left mirrors the row without overlap", async () => {
    await show();
    const slogan = screen.getByTestId("home-slogan");
    expect(StyleSheet.flatten(slogan.props.style).direction).toBe("ltr");
    expect(within(slogan).getAllByText(/^(FIND|BOOK|PLAY)$/).map((t) => t.props.children)).toEqual(["FIND", "BOOK", "PLAY"]);
    const corner = StyleSheet.flatten(screen.getByTestId("home-header-actions-corner").props.style);
    expect(corner.position).toBeUndefined();
    expect(corner.right).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByTestId("home-brand-text").props.style).paddingRight).toBeUndefined();
  });
});
