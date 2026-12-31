/**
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
jest.mock("../lib/games", () => ({ ...jest.requireActual("../lib/games"), useAreas: () => ({ data: [] }), useOpenGames: () => q([], mockRefetch.games) }));
jest.mock("../lib/bookings", () => ({ ...jest.requireActual("../lib/bookings"), useAgenda: () => q([], mockRefetch.agenda) }));
// Home's free-today count comes from club_discovery (perf, 7 Dec), not every club's slots
jest.mock("../lib/clubDirectory", () => ({ ...jest.requireActual("../lib/clubDirectory"), useHomeDirectory: () => q([], mockRefetch.slots) }));

import { StyleSheet } from "react-native";
import { act, render, screen, within } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Home from "../app/(tabs)/index";

const show = () => render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: dims.width, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Home /></SafeAreaProvider>);
const emblemWidth = () => StyleSheet.flatten(screen.getByTestId("brand-emblem").props.style).width;

afterEach(() => { dims.width = 393; dims.fontScale = 1; Object.values(mockRefetch).forEach((f) => f.mockClear()); });

describe("Home branding (Direction A+ revision 2, amendment 6)", () => {
  it("393 pt, normal text: emblem 56 (Paul 26 Dec, lower header) beside MatchSlot 24 and the slogan 12; the three actions follow", async () => {
    await show();
    expect(StyleSheet.flatten(screen.getByTestId("home-brand").props.style).flexDirection).toBe("row");
    expect(emblemWidth()).toBe(56);
    expect(StyleSheet.flatten(screen.getByText("MatchSlot").props.style).fontSize).toBe(24);
    for (const w of ["FIND", "BOOK", "PLAY"]) expect(StyleSheet.flatten(screen.getByText(w).props.style).fontSize).toBe(12);
    for (const t of ["Book a court", "Find a game", "Find a coach"]) expect(screen.getByText(t)).toBeTruthy();
    // device test 5 Dec: the header icons share the brand's row, not a row of their own. Paul 26 Dec: they are the row's
    // last item (no absolute corner), centred with the emblem, and the brand takes the rest of the row
    expect(within(screen.getByTestId("home-header-actions-corner")).getByTestId("home-activity-bell")).toBeTruthy();
    expect(screen.queryByTestId("home-header-actions-row")).toBeNull();
    const corner = StyleSheet.flatten(screen.getByTestId("home-header-actions-corner").props.style);
    expect(corner.position).toBeUndefined();
    expect(corner.flexShrink).toBe(0);
    expect(StyleSheet.flatten(screen.getByTestId("home-brand").props.style)).toMatchObject({ flexDirection: "row", alignItems: "center", flex: 1 });
  });
  it.each([[393, 1.3], [393, 1.6]])("%d pt at ×%d text: the lockup keeps its size and stays beside the icons (it is artwork)", async (w, s) => {
    dims.width = w; dims.fontScale = s;
    await show();
    expect(screen.getByTestId("home-brand")).toBeTruthy();
    expect(emblemWidth()).toBe(56);
    for (const t of ["MatchSlot", "FIND", "BOOK", "PLAY"]) expect(screen.getByText(t).props.maxFontSizeMultiplier).toBe(1);
    expect(within(screen.getByTestId("home-header-actions-corner")).getByTestId("home-activity-bell")).toBeTruthy();
  });
  it("very narrow (320 pt): stacked, the emblem still 56, the icons on a compact row above", async () => {
    dims.width = 320;
    await show();
    expect(StyleSheet.flatten(screen.getByTestId("home-brand-stacked").props.style).alignItems).toBe("center");
    expect(emblemWidth()).toBe(56);
    expect(within(screen.getByTestId("home-header-actions-row")).getByTestId("home-activity-bell")).toBeTruthy();
  });
});

describe("Home pull-to-refresh", () => {
  it("renews courts, the next booking, the games section and the playing areas", async () => {
    await show();
    await act(async () => { screen.getByTestId("home-scroll").props.refreshControl.props.onRefresh(); });
    for (const f of Object.values(mockRefetch)) expect(f).toHaveBeenCalled();
  });
  it("shows Find a coach and the player's areas", async () => {
    await show();
    expect(screen.getByLabelText(/^Find a coach/)).toBeTruthy();
    expect(screen.getByLabelText("Your areas: Batroun. Change")).toBeTruthy();
  });
});
