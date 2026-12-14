/**
 * N5 (Session B's pilot acceptance package; Paul 26 Nov: should-fix before the A17 test, checklist step 6.2): a cancelled
 * pay-at-desk booking still showed "Payment | $30 at the club | Nothing was charged in the app". As the website (#93, H9):
 * the pay-at-club line only while the booking is confirmed.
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

describe("booking screen: what a pay-at-desk booking says about paying (N5)", () => {
  it("confirmed: $30 at the club, nothing charged in the app (unchanged)", async () => {
    await show(booking(48));
    expect(screen.getByText("$30 at the club")).toBeTruthy();
    expect(screen.getByText("Nothing was charged in the app")).toBeTruthy();
  });
  it.each(["cancelled", "no_show", "expired"])("%s: no 'at the club' payment line; 'Nothing was paid through MatchSlot'", async (status) => {
    await show({ ...booking(48), status });
    expect(screen.queryByText(/at the club/)).toBeNull();
    expect(screen.queryByText("Nothing was charged in the app")).toBeNull();
    expect(screen.getByText("Nothing was paid through MatchSlot")).toBeTruthy();
  });
  it("cancelled by the desk, seen on return (same booking row, status changed): no pay line", async () => {
    await show({ ...booking(2), status: "cancelled" });
    expect(screen.queryByText(/\$30 at the club/)).toBeNull();
  });
  it("its payment record not read yet (any club): no pay-at-the-club line, no 'nothing was paid', never 'Paid'", async () => {
    // round 7: what a booking says about money comes from its own payment record, so until it is read nothing is claimed
    mockPayment.current = { isPending: true, isSuccess: false, isError: false, fetchStatus: "fetching", data: undefined };
    await show({ ...booking(48, "simulated"), status: "cancelled" });
    expect(screen.queryByText("Nothing was paid through MatchSlot")).toBeNull();
    expect(screen.queryByText(/\$30 at the club/)).toBeNull();
    expect(screen.getByText("Checking…")).toBeTruthy();
    expect(screen.queryByText("Paid")).toBeNull();
  });
});

describe("a missing court price is never shown as $0 (review, 4 Dec)", () => {
  it.each([null, 0])("price %s at a desk club: the payment row says 'At the club', no $0", async (p) => {
    await show({ ...booking(48), price_usd: p });
    expect(screen.queryByText(/\$0/)).toBeNull();
    expect(screen.getByText("At the club")).toBeTruthy();
  });
});
