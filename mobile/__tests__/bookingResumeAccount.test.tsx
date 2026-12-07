/**
 * WP4 (3 Dec): a first booking goes to "Before you book" for the contact details, and the chosen selection is reserved
 * on return. It is reserved only for the account that chose it: if the session ended there and another account signed
 * in, nothing is reserved on return (Reserve asks again). Same account: reserved, exactly that selection.
 */
// P0 (0130): the authoritative quote read at the tap says what was shown (its own tests: reserveDetails, priceAcceptance)
jest.mock("../lib/quote", () => ({ ...jest.requireActual("../lib/quote"),
  fetchQuote: async (court: string, s: Date, e: Date) => ({ kind: "ok", quote: { v: 1, court_id: court, start_at: s.toISOString(), end_at: e.toISOString(), payment_mode: "at_desk", currency: "USD", court_price: 20, platform_fee: 0, online_amount: 0, at_club_amount: 20, total: 20 } }),
  matchesShown: () => true }));
jest.mock("../lib/paymentState", () => ({ ...jest.requireActual("../lib/paymentState"), paymentBlock: async () => ({ kind: "clear" }) }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockFocus: { current: (() => void) | null } = { current: null };
const mockAt = new Date(Date.UTC(2030, 0, 15, 9, 0)).toISOString();   // 11:00 in Beirut
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: (cb: () => void) => { mockFocus.current = cb; },
  useLocalSearchParams: () => ({ id: "c1", name: "Test Club", at: mockAt, date: "2030-01-15" }),
}));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
const mockWho = { id: "me" as string | null };
jest.mock("../lib/session", () => ({ useSession: () => (mockWho.id ? { status: "signed-in", session: { user: { id: mockWho.id } } } : { status: "signed-out" }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
const mockDetails = { missing: ["phone"] as string[] };
const mockProfile: { data: unknown; refetch: jest.Mock } = { data: { name: "Rana", phone: null, sports: [] }, refetch: jest.fn() };
jest.mock("../lib/myProfile", () => ({ useMyProfile: () => mockProfile, missingForBooking: () => mockDetails.missing }));
jest.mock("../lib/clubInfo", () => ({ useClubInfo: () => ({ data: undefined, isRefetching: false, refetch: jest.fn() }) }));
const mockRes: { locked: boolean; pending: unknown; phase: string; submit: jest.Mock } = { locked: false, pending: null, phase: "idle", submit: jest.fn() };
jest.mock("../lib/reservation", () => ({
  useReservation: () => ({ ...mockRes, problem: null, blockedBy: null, clearProblem: jest.fn(), check: jest.fn() }),
}));
jest.mock("../components/game/ClubGames", () => ({ ClubGames: () => null }));

const mockCourts = { list: [["k1", "Padel 1"], ["k2", "Padel 2"], ["k3", "Tennis 1"], ["k4", "Tennis 2"], ["k5", "Tennis 3"]] as [string, string][], tick: 0, free: {} as Record<string, number> };
const mockHold: { current: unknown } = { current: null };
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
    // M12 club screen reads the mode through useClubPayment and checks for an active hold (same shape as a17CourtChoice)
    useClubPayment: () => ({ data: { mode: "at_desk", fee: null, holdMinutes: 10 }, isPending: false, isSuccess: true }),
    useActiveHold: () => ({ data: mockHold.current, isPending: false, isSuccess: true }),
    useTilePrices: () => ({ data: undefined }),
    useQuote: () => ({ isSuccess: true, isError: false, data: 20 }),
  };
});

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { router } from "expo-router";
import Club from "../app/club/[id]";

const tree = () => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Club /></SafeAreaProvider>;

beforeEach(() => {
  jest.clearAllMocks(); mockWho.id = "me"; mockDetails.missing = ["phone"]; mockRes.submit = jest.fn(); mockHold.current = null;
  mockProfile.data = { name: "Rana", phone: null, sports: [] }; mockProfile.refetch = jest.fn();
});

async function toDetails() {
  const r = await render(tree());
  await screen.findByTestId("court-choices");
  await fireEvent.press(screen.getByTestId("reserve-button"));
  await act(async () => {});
  expect(router.push).toHaveBeenCalledWith({ pathname: "/my-details", params: { for: "booking" } });
  expect(mockRes.submit).not.toHaveBeenCalled();
  return r;
}

it("same account, details saved: the chosen selection is reserved on return", async () => {
  const r = await toDetails();
  mockDetails.missing = [];
  await act(async () => { r.rerender(tree()); });
  await act(async () => { mockFocus.current?.(); });
  expect(mockRes.submit).toHaveBeenCalledTimes(1);
  expect(mockRes.submit).toHaveBeenCalledWith(expect.objectContaining({ courtId: "k1" }), "me");
});

it("another account signed in meanwhile: nothing is reserved on return", async () => {
  const r = await toDetails();
  mockWho.id = "someone-else";
  mockDetails.missing = [];
  await act(async () => { r.rerender(tree()); });
  await act(async () => { mockFocus.current?.(); });
  expect(mockRes.submit).not.toHaveBeenCalled();
});

it("signed out meanwhile: nothing is reserved on return", async () => {
  const r = await toDetails();
  mockWho.id = null;
  await act(async () => { r.rerender(tree()); });
  await act(async () => { mockFocus.current?.(); });
  expect(mockRes.submit).not.toHaveBeenCalled();
});

describe("review of #197 (3 Dec): the details are being re-read when the account changes", () => {
  async function tapWhileDetailsLoad() {
    let answer: (v: { data: unknown }) => void = () => {};
    mockProfile.data = undefined;                                   // not loaded yet: Reserve re-reads them
    mockProfile.refetch = jest.fn(() => new Promise((r) => { answer = r; }));
    mockDetails.missing = [];
    const r = await render(tree());
    await screen.findByTestId("court-choices");
    await fireEvent.press(screen.getByTestId("reserve-button"));
    expect(mockProfile.refetch).toHaveBeenCalledTimes(1);
    return { r, answer: (v: { data: unknown }) => answer(v) };
  }
  it("same account: the selection is reserved once the details arrive", async () => {
    const { answer } = await tapWhileDetailsLoad();
    await act(async () => { answer({ data: { name: "Rana", phone: "+96170123456", sports: [] } }); });
    expect(mockRes.submit).toHaveBeenCalledTimes(1);
  });
  it("another account signed in while they were read: nothing reserved, no details screen", async () => {
    const { r, answer } = await tapWhileDetailsLoad();
    mockWho.id = "someone-else";
    await act(async () => { r.rerender(tree()); });
    await act(async () => { answer({ data: { name: "Other", phone: "+96170999999", sports: [] } }); });
    expect(mockRes.submit).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalledWith({ pathname: "/my-details", params: { for: "booking" } });
  });
});

it("M12 + #197 (3 Dec): a court held for its fee meanwhile: nothing is reserved on return, even for the same account", async () => {
  const r = await toDetails();
  mockDetails.missing = [];
  mockHold.current = { booking_id: "b-held", expires_at: new Date(Date.now() + 600_000).toISOString() };
  await act(async () => { r.rerender(tree()); });
  await act(async () => { mockFocus.current?.(); });
  expect(mockRes.submit).not.toHaveBeenCalled();
});
