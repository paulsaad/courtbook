let mockAgenda: unknown[] = [];
/**
 * Home order (15 Dec, WS14) on the harness of homeRedesign.test.tsx. Home (#234, approved 4 Dec): the emblem composition (120 dp until Direction A, Paul 13 Dec: 72 dp) and stacks on narrow screens and large text;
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
jest.mock("../components/HomeExtras", () => ({ AreasQuestionCard: () => { const { View } = jest.requireActual("react-native"); return <View testID="areas-question" />; }, YourClubsRow: () => null }));
jest.mock("../components/PendingReservation", () => ({ PendingReservationBanner: () => null }));
jest.mock("../lib/sportNames", () => ({ useSportName: () => (c: string) => c[0].toUpperCase() + c.slice(1) }));
const q = (data: unknown, refetch: jest.Mock) => ({ data, isPending: false, isError: false, isSuccess: true, isRefetching: false, fetchStatus: "idle", refetch });
jest.mock("../lib/playing", () => ({ usePlayingPrefs: () => q({ asked: true, areas: [{ governorate: "north", district: "batroun", town: null, label: "Batroun" }], last: null }, mockRefetch.prefs) }));
jest.mock("../lib/games", () => ({ ...jest.requireActual("../lib/games"), useAreas: () => ({ data: [] }), useOpenGames: () => q([], mockRefetch.games) }));
jest.mock("../lib/bookings", () => ({ ...jest.requireActual("../lib/bookings"), useAgenda: () => q(mockAgenda, mockRefetch.agenda) }));
// Home's free-today count comes from club_discovery (perf, 7 Dec), not every club's slots
jest.mock("../lib/clubDirectory", () => ({ ...jest.requireActual("../lib/clubDirectory"), useHomeDirectory: () => q([], mockRefetch.slots) }));

import { render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Home from "../app/(tabs)/index";

const show = () => render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: dims.width, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Home /></SafeAreaProvider>);
const booking = { kind: "booking", id: "b1", status: "confirmed", court_name: "Padel 2", club_name: "Batroun Padel & Tennis Club", club_id: "c1",
  start_at: new Date(Date.now() + 26 * 3600_000).toISOString(), end_at: new Date(Date.now() + 27.5 * 3600_000).toISOString(), timezone: "Asia/Beirut", sport: "padel" };
// position in the rendered tree (document order)
type N = { props?: { testID?: string }; children?: (N | string)[] | null } | string;
const flat = (n: N | N[] | null, out: string[] = []): string[] => {
  if (n == null) return out;
  if (Array.isArray(n)) { n.forEach((x) => flat(x, out)); return out; }
  if (typeof n === "string") { out.push(n); return out; }
  if (n.props?.testID) out.push(`#${n.props.testID}`);
  (n.children ?? []).forEach((x) => flat(x as N, out));
  return out;
};
const order = () => { const seq = flat(screen.toJSON() as N); return { question: seq.indexOf("#areas-question"), next: seq.indexOf("Your next booking") }; };

describe("Home order (WS14)", () => {
  it("H1 with an upcoming booking, the next booking comes before the areas question (which is still there)", async () => {
    mockAgenda = [booking];
    await show();
    const o = order();
    expect(o.question).toBeGreaterThan(-1);
    expect(o.next).toBeGreaterThan(-1);
    expect(o.next).toBeLessThan(o.question);
  });
  it("H2 without a booking, the areas question keeps its place before the (now one-line) 'No upcoming bookings.'", async () => {
    mockAgenda = [];
    await show();
    const seq = flat(screen.toJSON() as N);
    const o = { question: seq.indexOf("#areas-question"), next: seq.indexOf("No upcoming bookings.") };   // Paul 26 Dec: compact line
    expect(o.question).toBeGreaterThan(-1);
    expect(o.question).toBeLessThan(o.next);
  });
});
