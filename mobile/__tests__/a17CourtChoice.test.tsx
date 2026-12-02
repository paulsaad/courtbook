/**
 * A17 acceptance (2 Dec), finding 3: the court row in the booking panel.
 * - Every free court is visible at once (they wrap); none is clipped at an edge, and the chosen one is always in view.
 * - Courts are radio buttons in a radio group: TalkBack/VoiceOver say which one is checked.
 * - A court the player chose is never swapped for another: if it stops being free, the choice is cleared and the
 *   player is told which court went. Before, the first other free court was selected without a word.
 */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockAt = new Date(Date.UTC(2030, 0, 15, 9, 0)).toISOString();   // 11:00 in Beirut
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: () => {},
  useLocalSearchParams: () => ({ id: "c1", name: "Test Club", at: mockAt, date: "2030-01-15" }),
}));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", userId: "me", session: { user: { id: "me" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/myProfile", () => ({ useMyProfile: () => ({ data: { name: "Rana", phone: "+96170123456", sports: [] }, refetch: jest.fn() }), missingForBooking: () => [] }));
jest.mock("../lib/clubInfo", () => ({ useClubInfo: () => ({ data: undefined, isRefetching: false, refetch: jest.fn() }) }));
jest.mock("../lib/reservation", () => ({
  useReservation: () => ({ locked: false, pending: null, phase: "idle", problem: null, blockedBy: null, clearProblem: jest.fn(), submit: jest.fn(), check: jest.fn() }),
}));
jest.mock("../components/game/ClubGames", () => ({ ClubGames: () => null }));

const mockCourts = { list: [["k1", "Padel 1"], ["k2", "Padel 2"], ["k3", "Tennis 1"], ["k4", "Tennis 2"], ["k5", "Tennis 3"]] as [string, string][], tick: 0 };
jest.mock("../lib/queries", () => {
  const actual = jest.requireActual("../lib/queries");
  return {
    ...actual,
    useDaySlots: () => ({
      isPending: false, isError: false, isSuccess: true, isFetching: false, isRefetching: false, dataUpdatedAt: mockCourts.tick, refetch: jest.fn(),
      data: mockCourts.list.map(([id, name]) => ({
        club_id: "c1", club_name: "Test Club", slug: "test", town: null, district: null, price_from: 20, sports: ["padel", "tennis"],
        slot_minutes: 30, min_minutes: 60, max_minutes: 120, service_fee_usd: 0, hold_minutes: 10,
        cancel_cutoff_hours: 6, timezone: "Asia/Beirut", court_id: id, court_name: name, court_sport: name.startsWith("Padel") ? "padel" : "tennis",
        start_at: mockAt, free_minutes: 120, is_demo: false,
      })),
    }),
    useClubMode: () => ({ data: "at_desk", isPending: false, isSuccess: true }),
    useTilePrices: () => ({ data: undefined }),
    useQuote: () => ({ isSuccess: false, isError: false, data: undefined }),
  };
});

import Club from "../app/club/[id]";

const tree = () => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Club /></SafeAreaProvider>;
const checked = () => screen.queryAllByRole("radio").filter((c) => c.props.accessibilityState?.checked).map((c) => c.props.testID);

beforeEach(() => { mockCourts.list = [["k1", "Padel 1"], ["k2", "Padel 2"], ["k3", "Tennis 1"], ["k4", "Tennis 2"], ["k5", "Tennis 3"]]; mockCourts.tick = 0; });

describe("booking panel: the court row (A17, 2 Dec)", () => {
  it("every free court is shown at once, wrapping, as radio buttons in a radio group; one is checked", async () => {
    await render(tree());
    const group = await screen.findByTestId("court-choices");
    expect(group.props.accessibilityRole).toBe("radiogroup");
    expect(StyleSheet.flatten(group.props.style)).toMatchObject({ flexDirection: "row", flexWrap: "wrap" });
    expect(screen.getAllByRole("radio").map((c) => c.props.testID)).toEqual(["court-k1", "court-k2", "court-k3", "court-k4", "court-k5"]);
    expect(checked()).toEqual(["court-k1"]);                       // pre-selected when the time was picked
    expect(screen.getByTestId("booking-summary")).toHaveTextContent(/Padel 1/);   // the summary agrees
  });
  it("the summary always names the court that is checked", async () => {
    await render(tree());
    await fireEvent.press(await screen.findByTestId("court-k4"));
    expect(checked()).toEqual(["court-k4"]);
    expect(screen.getByTestId("booking-summary")).toHaveTextContent(/Tennis 2/);
  });
  it("a chosen court that goes is never swapped for another: cleared, and the player is told which", async () => {
    const r = await render(tree());
    await fireEvent.press(await screen.findByTestId("court-k4"));
    mockCourts.list = mockCourts.list.filter(([id]) => id !== "k4");   // someone else booked Tennis 2 at 11:00
    mockCourts.tick = 1;
    await act(async () => { r.rerender(tree()); });
    expect(await screen.findByText("Tennis 2 is no longer free at 11:00. Pick a time and court again.")).toBeTruthy();
    expect(checked()).toEqual([]);                                  // no other court silently chosen
    expect(screen.queryByTestId("booking-summary")).toBeNull();     // nothing left to reserve until the player chooses
  });
  it("courts that are already booked are not offered", async () => {
    mockCourts.list = [["k1", "Padel 1"], ["k3", "Tennis 1"]];
    await render(tree());
    await screen.findByTestId("court-choices");
    expect(screen.getAllByRole("radio").map((c) => c.props.testID)).toEqual(["court-k1", "court-k3"]);
  });
});
