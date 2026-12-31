/**
 * PR-9b: the booking screen's cancellation notice. When it asks the player to tell the club (a pay-at-the-club booking
 * inside the club's cutoff), the club-contact action is there; otherwise it is not.
 */
// 0.9.0 reschedule proposals (draft 0149) have their own tests (rescheduleUI); this file tests the screen around them
jest.mock("../components/RescheduleProposal", () => ({ RescheduleProposal: () => null }));
jest.mock("../components/ProposalsBanner", () => ({ ProposalsBanner: () => null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: "b1" }) , useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
// useQuery: the A+ ticket's club logo read (initials while it has no answer)
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }), useQuery: () => ({ data: undefined, isPending: true }) }));
// the booking screen marks its notices read (useMarkGameRead): not what this test is about
jest.mock("../lib/activity", () => ({ ...jest.requireActual("../lib/activity"), useMarkGameRead: jest.fn(), useScreenNotices: () => ({ data: undefined }) }));
jest.mock("../lib/seenScreen", () => jest.requireActual("./fixtures/seenOff"));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", userId: "me" }) }));
jest.mock("../lib/cancel", () => ({ useCancellation: () => ({ phase: "idle", problem: null, submit: jest.fn(), check: jest.fn() }) }));
jest.mock("../components/ClubContactAction", () => {
  const { Text } = jest.requireActual("react-native");
  return { ClubContactAction: ({ clubId }: { clubId: string }) => <Text>{`contact-action:${clubId}`}</Text> };
});
const mockBooking: { current: unknown } = { current: null };
const mockPayment: { current: unknown } = { current: { isPending: false, isSuccess: true, isError: false, data: null } };
jest.mock("../lib/bookings", () => ({
  ...jest.requireActual("../lib/bookings"),
  useBooking: () => ({ isPending: false, isError: false, data: mockBooking.current, refetch: jest.fn() }),
  // the booking's own payment record decides (round 7): none, read successfully — a pay-at-the-club booking
  usePayment: () => mockPayment.current,
  // 0114 extra-payment read (#199): none here (a database without my_booking_money)
  useBookingMoney: () => ({ isPending: false, isError: false, fetchStatus: "idle", data: { kind: "unavailable" } }),
}));

import { render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Booking from "../app/booking/[id]";

const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
function booking(startInHours: number, mode = "at_desk", clubId: string | null = "c1") {
  return {
    id: "b1", club_id: clubId, status: "confirmed", start_at: inHours(startInHours), end_at: inHours(startInHours + 1.5), price_usd: 30, fee_usd: 0,
    club: { name: "Test Club", slug: "test", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: mode, lat: null, lng: null },
    court: { name: "Court 1", sport: "padel" },
  };
}
beforeEach(() => { mockPayment.current = { isPending: false, isSuccess: true, isError: false, data: null }; });
async function show(b: unknown) {
  mockBooking.current = b;
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Booking /></SafeAreaProvider>);
}

describe("booking screen: a way to tell the club (PR-9b)", () => {
  it("pay at the club, inside the cutoff: the notice says to tell the club, and the contact action is there", async () => {
    await show(booking(2));
    expect(screen.getByText(/Please tell the club\.$/)).toBeTruthy();
    expect(screen.getByText("contact-action:c1")).toBeTruthy();
  });
  it("still free to cancel: no contact action", async () => {
    await show(booking(48));
    expect(screen.queryByText(/^contact-action:/)).toBeNull();
  });
  it("a booking paid in the app (its payment record), inside the cutoff (no 'tell the club' notice): no contact action", async () => {
    mockPayment.current = { isPending: false, isSuccess: true, isError: false, data: { id: "p1", status: "paid", total_usd: 31, kind: "court_and_fee", provider: "simulated" } };
    await show(booking(2, "simulated"));
    expect(screen.queryByText(/Please tell the club\.$/)).toBeNull();
    expect(screen.queryByText(/^contact-action:/)).toBeNull();
  });
  it("the booking's club id did not load: no action (never a guessed club)", async () => {
    await show(booking(2, "at_desk", null));
    expect(screen.queryByText(/^contact-action:/)).toBeNull();
  });
});
