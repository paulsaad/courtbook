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


// Paul 26 Dec (Samsung review): Home, Profile, Bookings and Arabic refinements on the approved direction.
describe("Home refinements (26 Dec review)", () => {
  it("header: emblem, name and icons share one centred row; emblem 56 (lower header)", async () => {
    await show();
    expect(StyleSheet.flatten(screen.getByTestId("brand-emblem").props.style).width).toBe(56);
    expect(StyleSheet.flatten(screen.getByTestId("home-header-actions-corner").props.style).position).toBeUndefined();
  });
  it("Find a game / Find a coach: one line each at normal text, free to wrap at large text", async () => {
    await show();
    for (const t of ["Find a game", "Find a coach"]) expect(screen.getByText(t).props.numberOfLines).toBe(1);
    dims.fontScale = 1.6;
    await show();
    for (const t of ["Find a game", "Find a coach"]) expect(screen.getAllByText(t).pop()!.props.numberOfLines).toBeUndefined();
    dims.fontScale = 1;
  });
  it("no upcoming booking: one compact line with My bookings, no 'Your next booking' section", async () => {
    await show();
    expect(screen.getByTestId("home-no-booking-row")).toBeTruthy();
    expect(screen.getByText("My bookings")).toBeTruthy();
    expect(screen.queryByText("Your next booking")).toBeNull();
  });
  it("game rows: the club's name as written and the town through the catalogue", () => {
    const { gamePlace } = require("../app/(tabs)/index");
    expect(gamePlace("Batroun Padel Club", "Batroun")).toBe("Batroun Padel Club, Batroun");
    expect(gamePlace("Batroun Padel Club", null)).toBe("Batroun Padel Club");
  });
  it("favourites: compact rows (no sideways scroll), placed after the booking and before the games", () => {
    const fs = require("node:fs"), path = require("node:path");
    const extras = fs.readFileSync(path.join(__dirname, "../components/HomeExtras.tsx"), "utf8") as string;
    expect(extras).not.toMatch(/horizontal/);
    const home = fs.readFileSync(path.join(__dirname, "../app/(tabs)/index.tsx"), "utf8") as string;
    expect(home.indexOf("<YourClubsRow")).toBeGreaterThan(home.indexOf('testID="home-no-booking-row"'));
    expect(home.indexOf("<YourClubsRow")).toBeLessThan(home.indexOf("<GamesStrip />"));
  });
});

describe("Profile and Bookings refinements (26 Dec review)", () => {
  const fs = require("node:fs"), path = require("node:path");
  it("Notifications has its own icon, not Activity's bell", () => {
    const src = fs.readFileSync(path.join(__dirname, "../app/(tabs)/profile.tsx"), "utf8") as string;
    expect(src).toMatch(/<MenuRow icon="bell" label="Activity"/);
    expect(src).toMatch(/<MenuRow icon="phoneAlerts" label="Notifications"/);
  });
  it("a long sports list shows three, then Show all sports (four or fewer show in full)", () => {
    const src = fs.readFileSync(path.join(__dirname, "../app/(tabs)/profile.tsx"), "utf8") as string;
    expect(src).toMatch(/const PROFILE_SPORTS_FIRST = 3;/);
    expect(src).toMatch(/testID="profile-sports-all"/);
  });
  it("the four booking filters share one row up to text ×1.2, then wrap", () => {
    const src = fs.readFileSync(path.join(__dirname, "../app/(tabs)/bookings.tsx"), "utf8") as string;
    expect(src).toMatch(/const ONE_ROW_MAX_SCALE = 1\.2;/);
    expect(src).toMatch(/oneRow: \{ flexWrap: "nowrap" \}/);
  });
});

describe("Arabic wording (Paul 26 Dec)", () => {
  const AR = require("../lib/i18n/ar.json") as Record<string, string>;
  it("the five replacements", () => {
    expect(AR["Good afternoon"]).toBe("مساء الخير");
    expect(AR["Filters"]).toBe("تصفية");
    expect(AR["None this day"]).toBe("لا أوقات متاحة");
    expect(AR["Clear"]).toBe("إعادة ضبط");
    expect(AR["{0} spots left"]).toBe("{0} أماكن متاحة");
    for (const v of Object.values(AR)) { expect(v).not.toMatch(/عوامل التصفية|طاب مساؤك|لا شيء في هذا اليوم/); }
    const { agreeNumbers } = require("../lib/i18n/numbers");
    expect(agreeNumbers("2 أماكن متاحة")).toBe("مكانان متاحان");
  });
});
