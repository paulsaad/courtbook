/**
 * WS3 (overnight 7→8 Dec): a booking recovered after a lost answer whose details did not match the reservation the
 * player made ("unverified") is opened on the booking screen with the server's own details and a notice. From there
 * nothing can start a payment and nothing claims "booked"; the same booking opened from Bookings behaves as usual.
 * The matching itself (court, not just club; payment model; amounts; identifiers) is tested in reservation.test.tsx.
 */
// 0.9.0 reschedule proposals (draft 0149) have their own tests (rescheduleUI); this file tests the screen around them
jest.mock("../components/RescheduleProposal", () => ({ RescheduleProposal: () => null }));
jest.mock("../components/ProposalsBanner", () => ({ ProposalsBanner: () => null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockParams: { current: Record<string, string> } = { current: { id: "b1" } };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams.current, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
// WS2 (8 Dec): the per-account record of unverified recoveries, as the screen reads it
const mockMark: { current: unknown } = { current: { kind: "read", mark: null } };
// useQuery: the A+ ticket's club logo read (initials while it has no answer)
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: jest.fn() }), useQuery: () => ({ data: undefined, isPending: true }) }));
const mockClear = jest.fn();
jest.mock("../lib/useUnverifiedMark", () => ({ useUnverifiedMark: () => ({ read: mockMark.current, clear: mockClear }) }));
// the booking screen marks its notices read (useMarkGameRead): not what this test is about
jest.mock("../lib/activity", () => ({ ...jest.requireActual("../lib/activity"), useMarkGameRead: jest.fn(), useScreenNotices: () => ({ data: undefined }) }));
jest.mock("../lib/seenScreen", () => jest.requireActual("./fixtures/seenOff"));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", userId: "me", session: { user: { id: "me" } } }) }));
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
import { UNVERIFIED_RECOVERY, afterReserve } from "../lib/feePayment";

const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const held = (status = "pending") => ({
  id: "b1", club_id: "c1", court_id: "11111111-1111-4111-8111-111111111111", status, start_at: inHours(30), end_at: inHours(31), price_usd: 30, fee_usd: 2,
  hold_expires_at: inHours(0.1),
  club: { name: "Fee Club", slug: "fee", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_online", lat: null, lng: null },
  court: { name: "Court 2", sport: "padel" },
});
async function show(b: unknown, params: Record<string, string>, mark: unknown = { kind: "read", mark: null }) {
  mockBooking.current = b; mockParams.current = params; mockMark.current = mark; mockClear.mockClear();
  mockPayment.current = { isPending: false, isSuccess: true, isError: false, data: { id: "p1", status: "pending", total_usd: 2, kind: "fee_only", provider: "whish" } };
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Booking /></SafeAreaProvider>);
}

it("the reservation flow routes an unverified recovery to the booking screen's unverified view, never to payment", () => {
  expect(afterReserve("unverified")).toBe("booking-unverified");
  expect(afterReserve("pending")).toBe("pay");
});

it("unverified, a held fee booking: the notice, the server's details, and NO Pay action", async () => {
  await show(held(), { id: "b1", unverified: "1" });
  expect(screen.getByTestId("booking-unverified").props.children).toBe(UNVERIFIED_RECOVERY);
  expect(screen.queryByTestId("booking-pay")).toBeNull();
  expect(screen.getAllByText(/Court 2/).length).toBeGreaterThan(0);   // the server's court: in the ticket's summary line and its Court row
});

it("unverified and confirmed: no 'booked' moment (no See it in Bookings / Done), the notice stays", async () => {
  await show(held("confirmed"), { id: "b1", unverified: "1", new: "1" });
  expect(screen.queryByText("See it in Bookings")).toBeNull();
  expect(screen.getByTestId("booking-unverified")).toBeTruthy();
});

it("the same booking opened from Bookings (no flag): Pay is offered as usual — the legitimate route to continue", async () => {
  await show(held(), { id: "b1" });
  expect(screen.getByTestId("booking-pay")).toBeTruthy();
  expect(screen.queryByTestId("booking-unverified")).toBeNull();
});

// WS2 (8 Dec): the flag no longer lives only in the address. Every way back to this booking (Bookings, a link, a restart)
// reads this phone's record for the account; a booking read again that now matches is cleared.
const recorded = (b: ReturnType<typeof held>, over: Record<string, unknown> = {}) => ({
  kind: "read",
  mark: { v: 1, bookingId: "b1", at: 0, expect: { clubId: b.club_id, courtId: b.court_id, start: b.start_at, end: b.end_at, quote: { court_id: b.court_id, payment_mode: "fee_online", court_price: b.price_usd, platform_fee: b.fee_usd, ...over } } },
});

it("recorded unverified, opened from Bookings with no flag: the notice and NO Pay (the record, not the address, decides)", async () => {
  const b = held();
  await show(b, { id: "b1" }, recorded(b, { court_price: 25 }));
  expect(screen.getByTestId("booking-unverified")).toBeTruthy();
  expect(screen.queryByTestId("booking-pay")).toBeNull();
  expect(mockClear).not.toHaveBeenCalled();
});

it("recorded unverified but the booking now matches what was accepted (the read had only failed): Pay, and the record is cleared", async () => {
  const b = held();
  await show(b, { id: "b1", unverified: "1" }, recorded(b));
  expect(screen.queryByTestId("booking-unverified")).toBeNull();
  expect(screen.getByTestId("booking-pay")).toBeTruthy();
  expect(mockClear).toHaveBeenCalled();
});

it("the record not read yet, or unreadable: no Pay (fail closed), and no false 'unverified' notice", async () => {
  await show(held(), { id: "b1" }, { kind: "loading" });
  expect(screen.queryByTestId("booking-pay")).toBeNull();
  await show(held(), { id: "b1" }, { kind: "unreadable" });
  expect(screen.queryByTestId("booking-pay")).toBeNull();
  expect(screen.queryByTestId("booking-unverified")).toBeNull();
});
