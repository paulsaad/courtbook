/**
 * Home (#234, approved 4 Dec): the large emblem composition stays at 120 dp and stacks on narrow screens and large text;
 * pull-to-refresh renews court availability, the next booking, the games section and the playing areas.
 */
const mockRefetch = { slots: jest.fn(), agenda: jest.fn(), games: jest.fn(), prefs: jest.fn() };
const dims = { width: 393, height: 852, scale: 3, fontScale: 1 };
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: () => dims }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
// The bell has its own tests (homeActivityBell.test.tsx); here only that Home places it, top right, above the brand.
jest.mock("../components/ActivityBell", () => ({ ActivityBell: () => { const { View } = jest.requireActual("react-native"); return <View testID="home-activity-bell" />; } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() }, Stack: { Screen: () => null }, useFocusEffect: () => {} }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}) }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../components/HomeExtras", () => ({ AreasQuestionCard: () => null, YourClubsRow: () => null }));
jest.mock("../components/PendingReservation", () => ({ PendingReservationBanner: () => null }));
jest.mock("../lib/sportNames", () => ({ useSportName: () => (c: string) => c[0].toUpperCase() + c.slice(1) }));
const q = (data: unknown, refetch: jest.Mock) => ({ data, isPending: false, isError: false, isSuccess: true, isRefetching: false, fetchStatus: "idle", refetch });
jest.mock("../lib/playing", () => ({ usePlayingPrefs: () => q({ asked: true, areas: [{ governorate: "north", district: "batroun", town: null, label: "Batroun" }], last: null }, mockRefetch.prefs) }));
jest.mock("../lib/games", () => ({ ...jest.requireActual("../lib/games"), useAreas: () => ({ data: [] }), useOpenGames: () => q([], mockRefetch.games) }));
jest.mock("../lib/bookings", () => ({ ...jest.requireActual("../lib/bookings"), useAgenda: () => q([], mockRefetch.agenda) }));
jest.mock("../lib/queries", () => ({ ...jest.requireActual("../lib/queries"), useDaySlots: () => q([], mockRefetch.slots) }));

import { StyleSheet } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Home from "../app/(tabs)/index";

const show = () => render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: dims.width, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Home /></SafeAreaProvider>);
const emblemWidth = () => StyleSheet.flatten(screen.getByTestId("brand-emblem").props.style).width;

afterEach(() => { dims.width = 393; dims.fontScale = 1; Object.values(mockRefetch).forEach((f) => f.mockClear()); });

describe("Home branding", () => {
  it("393 pt, normal text: emblem 120 beside MatchSlot and the slogan", async () => {
    await show();
    expect(StyleSheet.flatten(screen.getByTestId("home-brand").props.style).flexDirection).toBe("row");
    expect(emblemWidth()).toBe(120);
    expect(screen.getByText("MatchSlot")).toBeTruthy();
    expect(["FIND", "BOOK", "PLAY"].every((w) => screen.getByText(w))).toBe(true);
    expect(screen.getByText("Book a court")).toBeTruthy();
    expect(screen.getByTestId("home-activity-bell")).toBeTruthy();   // Activity, top right (5 Dec)
  });
  it.each([[320, 1], [393, 1.3], [393, 1.6]])("%d pt at ×%d text: stacked, the emblem still 120", async (w, s) => {
    dims.width = w; dims.fontScale = s;
    await show();
    const stacked = screen.getByTestId("home-brand-stacked");
    expect(StyleSheet.flatten(stacked.props.style).alignItems).toBe("center");   // emblem, name and slogan on one centred axis
    expect(emblemWidth()).toBe(120);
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
