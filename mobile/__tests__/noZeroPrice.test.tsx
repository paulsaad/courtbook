/**
 * A price the club has not set (a quote of 0) is never shown as "$0" when the court is paid at the club: the panel says
 * "Set by the club", and a time tile shows no price (same rule as the website, #235 courtPrice.ts; Aux overnight, 5 Dec).
 */
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockQuote = { v: 0 as number | null, mode: "at_desk" };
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
const mockRes: { locked: boolean; pending: unknown; phase: string; submit: jest.Mock } = { locked: false, pending: null, phase: "idle", submit: jest.fn() };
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
    useClubMode: () => ({ data: mockQuote.mode, isPending: false, isSuccess: true }),
    // M12 line: the club screen reads the payment mode and the player's hold (lib/queries)
    useClubPayment: () => ({ data: { mode: mockQuote.mode, fee: null, holdMinutes: 10 }, isPending: false, isSuccess: true }),
    useActiveHold: () => ({ data: null, isPending: false, isSuccess: true }),
    useTilePrices: () => ({ data: undefined }),
    useQuote: () => ({ isSuccess: true, isError: false, data: mockQuote.v }),
  };
});

import Club from "../app/club/[id]";
import { tilePriceLabel } from "../lib/queries";

const tree = () => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Club /></SafeAreaProvider>;

it("pay at the club, quoted 0: 'Set by the club', never $0", async () => {
  mockQuote.v = 0; mockQuote.mode = "at_desk";
  await render(tree());
  const s = await screen.findByTestId("booking-summary");
  expect(s).toHaveTextContent(/Set by the club/);
  expect(s).not.toHaveTextContent(/\$0/);
});

it("pay at the club, a real price is shown as before", async () => {
  mockQuote.v = 25; mockQuote.mode = "at_desk";
  await render(tree());
  expect(await screen.findByTestId("booking-summary")).toHaveTextContent(/\$25/);
});

it("a time tile never says $0", () => {
  expect(tilePriceLabel(new Map([["a", { price: 0, error: null }]]))).toBeNull();
  expect(tilePriceLabel(new Map([["a", { price: 0, error: null }], ["b", { price: 30, error: null }]]))).toBe("$30");
});
