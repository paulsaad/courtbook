/**
 * A17 acceptance (2 Dec), finding 3: the court row in the booking panel.
 * - Every free court is visible at once (they wrap); none is clipped at an edge, and the chosen one is always in view.
 * - Courts are radio buttons in a radio group: TalkBack/VoiceOver say which one is checked.
 * - The selected court is never swapped for another, whether the player tapped it or it was selected for them when the
 *   time was set (arriving from Courts, tapping a time): if it stops being free (a refresh, a longer length), the choice
 *   is cleared and the player is told which court went. Nothing else can be reserved until they choose.
 *   Review of #186 (2 Dec): at 528bd6b the automatic court was "the first free court" at every render, so a refresh
 *   could change it unseen. Every test in "the automatic court" fails at 528bd6b without tapping a court.
 * - While a reservation is out (in flight or unconfirmed) the selection is frozen: no refresh changes or clears it.
 */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

// P0 (0130): the authoritative quote read at the tap says what was shown (its own tests: reserveDetails, priceAcceptance)
jest.mock("../lib/quote", () => ({ ...jest.requireActual("../lib/quote"),
  fetchQuote: async (court: string, s: Date, e: Date) => ({ kind: "ok", quote: { v: 1, court_id: court, start_at: s.toISOString(), end_at: e.toISOString(), payment_mode: "at_desk", currency: "USD", court_price: 20, platform_fee: 0, online_amount: 0, at_club_amount: 20, total: 20 } }),
  matchesShown: () => true }));
jest.mock("../lib/paymentState", () => ({ ...jest.requireActual("../lib/paymentState"), paymentBlock: async () => ({ kind: "clear" }) }));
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
const mockInvalidate = jest.fn();
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: mockInvalidate }) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", userId: "me", session: { user: { id: "me" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/myProfile", () => ({ useMyProfile: () => ({ data: { name: "Rana", phone: "+96170123456", sports: [] }, refetch: jest.fn() }), missingForBooking: () => [] }));
jest.mock("../lib/clubInfo", () => ({ useClubInfo: () => ({ data: undefined, isRefetching: false, refetch: jest.fn() }) }));
const mockRes: { locked: boolean; pending: unknown; phase: string; submit: jest.Mock; refused: boolean } = { locked: false, pending: null, phase: "idle", submit: jest.fn(), refused: false };
jest.mock("../lib/reservation", () => ({
  useReservation: () => ({ ...mockRes, problem: null, blockedBy: null, clearProblem: jest.fn(), check: jest.fn() }),
}));
jest.mock("../components/game/ClubGames", () => ({ ClubGames: () => null }));

const mockCourts = { list: [["k1", "Padel 1"], ["k2", "Padel 2"], ["k3", "Tennis 1"], ["k4", "Tennis 2"], ["k5", "Tennis 3"]] as [string, string][], tick: 0, free: {} as Record<string, number> };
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
        start_at: mockAt, free_minutes: mockCourts.free[id] ?? 120, is_demo: false,
      })),
    }),
    // the club page reads one club's slots (useClubDaySlots, 7 Dec); same answer
    useClubDaySlots: () => ({
      isPending: false, isError: false, isSuccess: true, isFetching: false, isRefetching: false, dataUpdatedAt: mockCourts.tick, refetch: jest.fn(),
      data: mockCourts.list.map(([id, name]) => ({
        club_id: "c1", club_name: "Test Club", slug: "test", town: null, district: null, price_from: 20, sports: ["padel", "tennis"],
        slot_minutes: 30, min_minutes: 60, max_minutes: 120, service_fee_usd: 0, hold_minutes: 10,
        cancel_cutoff_hours: 6, timezone: "Asia/Beirut", court_id: id, court_name: name, court_sport: name.startsWith("Padel") ? "padel" : "tennis",
        start_at: mockAt, free_minutes: mockCourts.free[id] ?? 120, is_demo: false,
      })),
    }),
    useClubMode: () => ({ data: "at_desk", isPending: false, isSuccess: true }),
    // M12 line: the club screen reads the payment mode and the player's hold (lib/queries)
    useClubPayment: () => ({ data: { mode: "at_desk", fee: null, holdMinutes: 10 }, isPending: false, isSuccess: true }),
    useActiveHold: () => ({ data: null, isPending: false, isSuccess: true }),
    useTilePrices: () => ({ data: undefined }),
    useQuote: () => ({ isSuccess: true, isError: false, data: 20 }),
  };
});

import Club from "../app/club/[id]";

const tree = () => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Club /></SafeAreaProvider>;
const checked = () => screen.queryAllByRole("radio").filter((c) => c.props.accessibilityState?.checked).map((c) => c.props.testID);

beforeEach(() => {
  mockCourts.list = [["k1", "Padel 1"], ["k2", "Padel 2"], ["k3", "Tennis 1"], ["k4", "Tennis 2"], ["k5", "Tennis 3"]]; mockCourts.tick = 0; mockCourts.free = {};
  Object.assign(mockRes, { locked: false, pending: null, phase: "idle", refused: false }); mockRes.submit = jest.fn(); mockInvalidate.mockClear();
});
/** The day's availability changes and the screen re-reads it (another player booked, a refresh came back). */
async function refresh(r: { rerender: (t: React.ReactElement) => void }, change: () => void) {
  change(); mockCourts.tick += 1;
  await act(async () => { r.rerender(tree()); });
}
const summary = () => screen.queryByTestId("booking-summary");

describe("after a refusal (D9, 20 Dec)", () => {
  it("slot_taken: the free times are re-read at once; not before", async () => {
    const r = await render(tree());
    await screen.findByTestId("court-choices");
    expect(mockInvalidate).not.toHaveBeenCalledWith({ queryKey: ["day-slots"] });
    mockRes.refused = true;
    await act(async () => { r.rerender(tree()); });
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["day-slots"] });
  });
});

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
    await refresh(r, () => { mockCourts.list = mockCourts.list.filter(([id]) => id !== "k4"); });   // someone else booked Tennis 2 at 11:00
    expect(await screen.findByText("Tennis 2 is no longer free at 11:00 for 1 h. Pick a time and court again.")).toBeTruthy();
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

describe("the automatic court (review of #186, 2 Dec): selected for the player, protected like a tapped one", () => {
  it("arriving from Courts with a time: the first free court is selected, and stays when a court that sorts first frees up", async () => {
    mockCourts.list = mockCourts.list.slice(1);                      // Padel 1 is taken: Padel 2 is first
    const r = await render(tree());                                  // arrived with ?at=11:00; no court tapped
    await screen.findByTestId("court-choices");
    expect(checked()).toEqual(["court-k2"]);
    expect(summary()).toHaveTextContent(/Padel 2/);
    await refresh(r, () => { mockCourts.list = [["k1", "Padel 1"], ...mockCourts.list]; });   // a cancellation frees Padel 1
    expect(checked()).toEqual(["court-k2"]);                       // still Padel 2, not "whichever is first now"
    expect(summary()).toHaveTextContent(/Padel 2/);
  });

  it("arriving from Courts: the automatic court is booked by someone else → cleared and named, never Padel 2", async () => {
    const r = await render(tree());
    await screen.findByTestId("court-choices");
    await refresh(r, () => { mockCourts.list = mockCourts.list.filter(([id]) => id !== "k1"); });
    expect(await screen.findByText("Padel 1 is no longer free at 11:00 for 1 h. Pick a time and court again.")).toBeTruthy();
    expect(checked()).toEqual([]);
    expect(summary()).toBeNull();
    expect(screen.queryByTestId("reserve-button")).toBeNull();     // nothing can be sent until the player chooses
    expect(mockRes.submit).not.toHaveBeenCalled();
  });

  it("a time tapped on the club page: same protection", async () => {
    const r = await render(tree());
    await fireEvent.press(await screen.findByTestId("time-11:00"));
    expect(checked()).toEqual(["court-k1"]);
    await refresh(r, () => { mockCourts.list = mockCourts.list.filter(([id]) => id !== "k1"); });
    expect(await screen.findByText("Padel 1 is no longer free at 11:00 for 1 h. Pick a time and court again.")).toBeTruthy();
    expect(checked()).toEqual([]);
  });

  it("a longer length the automatic court can't take: cleared and named, never moved to a court that can", async () => {
    mockCourts.free = { k1: 60 };                                    // Padel 1 is free for 1 h only; the others for 2 h
    await render(tree());
    await screen.findByTestId("court-choices");
    expect(checked()).toEqual(["court-k1"]);
    await fireEvent.press(screen.getByText("1 h 30"));
    expect(await screen.findByText("Padel 1 is no longer free at 11:00 for 1 h 30. Pick a time and court again.")).toBeTruthy();
    expect(checked()).toEqual([]);
    expect(summary()).toBeNull();
  });

  it("a longer length the court can take: kept", async () => {
    await render(tree());
    await screen.findByTestId("court-choices");
    await fireEvent.press(screen.getByText("1 h 30"));
    expect(checked()).toEqual(["court-k1"]);
    expect(summary()).toHaveTextContent(/Padel 1/);
  });

  it("Reserve sends the court on screen, and only that one", async () => {
    mockCourts.list = mockCourts.list.slice(1);
    const r = await render(tree());
    await screen.findByTestId("court-choices");
    await refresh(r, () => { mockCourts.list = [["k1", "Padel 1"], ...mockCourts.list]; });   // Padel 1 frees up and sorts first
    await fireEvent.press(screen.getByTestId("reserve-button"));
    await act(async () => {});
    expect(mockRes.submit).toHaveBeenCalledTimes(1);
    expect(mockRes.submit).toHaveBeenCalledWith(expect.objectContaining({ courtId: "k2", courtName: "Padel 2" }), "me");
  });

  it("while a reservation is out the selection is frozen: a refresh that takes the court changes and clears nothing", async () => {
    const r = await render(tree());
    await screen.findByTestId("court-choices");
    Object.assign(mockRes, { locked: true, phase: "sending", pending: { date: "2030-01-15", start: mockAt, minutes: 60, courtId: "k1", courtName: "Padel 1", price: null } });
    await refresh(r, () => { mockCourts.list = mockCourts.list.filter(([id]) => id !== "k1"); });   // the slot may have gone to this very player
    expect(screen.queryByText(/no longer free/)).toBeNull();
    expect(summary()).toHaveTextContent(/Padel 1/);
    Object.assign(mockRes, { locked: false, phase: "idle", pending: null });
  });
});
