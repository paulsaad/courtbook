/**
 * §1 (7 Dec): a club's price changed between the club page and Reserve; the booking keeps the database's price. The
 * confirmation says so, with both amounts (it used to be silent). The same on the real database: e2e/journeys AV-4.
 */
const mockParams: { current: Record<string, string> } = { current: { id: "b1" } };
// 0.9.0 reschedule proposals (draft 0149) have their own tests (rescheduleUI); this file tests the screen around them
jest.mock("../components/RescheduleProposal", () => ({ RescheduleProposal: () => null }));
jest.mock("../components/ProposalsBanner", () => ({ ProposalsBanner: () => null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams.current, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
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
const booking = (price: number) => ({
  id: "b1", club_id: "c1", status: "confirmed", start_at: inHours(48), end_at: inHours(49), price_usd: price, fee_usd: 0,
  club: { name: "Test Club", slug: "test", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "at_desk", lat: null, lng: null },
  court: { name: "Court 1", sport: "padel" },
});
async function show(b: unknown, params: Record<string, string>) {
  mockBooking.current = b; mockParams.current = params;
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Booking /></SafeAreaProvider>);
}

describe("booking confirmation: the price changed while booking", () => {
  it("seen $25, booked at $40: says so with both amounts, as an alert", async () => {
    await show(booking(40), { id: "b1", new: "1", seen: "25" });
    const note = screen.getByTestId("booking-price-changed");
    expect(note.props.children).toMatch(/\$40, not the \$25 shown before/);
    expect(note.props.accessibilityRole).toBe("alert");
  });
  it.each([
    ["the same price", { id: "b1", new: "1", seen: "40" }],
    ["no price passed (an older club page, a link)", { id: "b1", new: "1" }],
    ["not the confirmation (opened later from Bookings)", { id: "b1", seen: "25" }],
    ["a value that is not a number", { id: "b1", new: "1", seen: "abc" }],
  ])("%s: no note", async (_n, params) => {
    await show(booking(40), params as Record<string, string>);
    expect(screen.queryByTestId("booking-price-changed")).toBeNull();
  });
  it("cents: $30.50 seen, $30.50 booked: no note; $30.00 booked: a note", async () => {
    await show(booking(30.5), { id: "b1", new: "1", seen: "30.5" });
    expect(screen.queryByTestId("booking-price-changed")).toBeNull();
    await show(booking(30), { id: "b1", new: "1", seen: "30.5" });
    expect(screen.getByTestId("booking-price-changed")).toBeTruthy();
  });
});

describe("D4: the booking says its times are Lebanon time only on a phone whose clock differs", () => {
  const labels = jest.requireActual("../lib/timeLabels");
  afterEach(() => jest.restoreAllMocks());
  it("phone in India: the line is shown", async () => {
    jest.spyOn(labels, "deviceTimeZone").mockReturnValue("Asia/Kolkata");
    await show(booking(40), { id: "b1" });
    expect(screen.getByTestId("zone-note").props.children).toMatch(/^Times are Lebanon time \(now \d\d:\d\d there\)$/);
  });
  it("phone in Lebanon: nothing", async () => {
    jest.spyOn(labels, "deviceTimeZone").mockReturnValue("Asia/Beirut");
    await show(booking(40), { id: "b1" });
    expect(screen.queryByTestId("zone-note")).toBeNull();
  });
});
