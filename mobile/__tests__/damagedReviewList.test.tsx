/**
 * Review of #405 (round 3): the bookings read for the damaged-record check are ALL listed before the player can confirm
 * (the first version showed six). More than six upcoming bookings at several clubs, plus past and cancelled ones.
 */
import { fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  Stack: { Screen: () => null },
  useFocusEffect: () => {},
  useLocalSearchParams: () => ({ id: "c1", name: "Test Club" }),
}));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", userId: "me", session: { user: { id: "me" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/myProfile", () => ({ useMyProfile: () => ({ data: { name: "Rana", phone: "+96170123456", sports: [] }, refetch: jest.fn() }), missingForBooking: () => [] }));
jest.mock("../lib/clubInfo", () => ({ useClubInfo: () => ({ data: undefined, isRefetching: false, refetch: jest.fn() }) }));
jest.mock("../lib/reservation", () => ({ ...jest.requireActual("../lib/reservation"), useReservation: jest.fn() }));
jest.mock("../components/game/ClubGames", () => ({ ClubGames: () => null }));

jest.mock("../lib/queries", () => ({ ...jest.requireActual("../lib/queries") }));
import { DamagedCheck } from "../app/club/[id]";

const M = { frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const hour = 3600_000;
const rows = [
  ...Array.from({ length: 9 }, (_, i) => ({ id: `up-${i}`, start_at: new Date(Date.now() + (i + 1) * 24 * hour).toISOString(), end_at: null,
    club_name: ["Batroun Padel", "Tripoli Tennis", "Koura Courts"][i % 3], status: "confirmed" })),
  { id: "past", start_at: new Date(Date.now() - 48 * hour).toISOString(), end_at: new Date(Date.now() - 47 * hour).toISOString(), club_name: "Old Club", status: "confirmed" },
  { id: "gone", start_at: new Date(Date.now() + 30 * hour).toISOString(), end_at: null, club_name: "Cancelled Club", status: "cancelled" },
];
const res = (review: unknown) => ({ damaged: true, problem: "damaged", damagedReview: review, damagedWaitUntil: 0,
  reviewDamaged: jest.fn(async () => "ready"), acknowledgeDamaged: jest.fn(async () => true) }) as never;

test("all nine upcoming bookings at three clubs are listed (none hidden); past and cancelled are not; then the confirmation", async () => {
  const r = res({ readAt: Date.now(), rows });
  await render(<SafeAreaProvider initialMetrics={M}><DamagedCheck res={r} /></SafeAreaProvider>);
  const listed = screen.getAllByTestId("reservation-damaged-row");
  expect(listed).toHaveLength(9);
  expect(screen.getByText("MatchSlot shows 9 upcoming bookings:")).toBeTruthy();
  for (const c of ["Batroun Padel", "Tripoli Tennis", "Koura Courts"]) expect(screen.getAllByText(new RegExp(`^${c} ·`))).toHaveLength(3);
  expect(screen.queryByText(/^Old Club/)).toBeNull();
  expect(screen.queryByText(/^Cancelled Club/)).toBeNull();
  await fireEvent.press(screen.getByText("I've reviewed my bookings"));
  expect((r as unknown as { acknowledgeDamaged: jest.Mock }).acknowledgeDamaged).toHaveBeenCalledTimes(1);
});

test("before a review exists there is nothing to confirm: only 'Check my bookings'", async () => {
  await render(<SafeAreaProvider initialMetrics={M}><DamagedCheck res={res(null)} /></SafeAreaProvider>);
  expect(screen.queryByText("I've reviewed my bookings")).toBeNull();
  expect(screen.getByText("Check my bookings")).toBeTruthy();
});
