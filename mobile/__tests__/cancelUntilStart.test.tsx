/**
 * 12 Dec (device test): Cancel stayed on the booking screen after the start, until the end; the server then refused it
 * (booking_started). Now Cancel is offered only until the start, inside the cutoff too (the approved rule), and a screen
 * left open across the start switches at that moment. The server's rules are unchanged.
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
const mockPhase = { current: "idle" };
jest.mock("../lib/cancel", () => ({ useCancellation: () => ({ phase: mockPhase.current, problem: null, submit: jest.fn(), check: jest.fn() }) }));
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

import { act, render, screen } from "@testing-library/react-native";
import { render as plainRender } from "@testing-library/react-native";
import { Text } from "react-native";
import { BeforeStart } from "../components/BeforeStart";
import { ERRORS } from "../shared/types";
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
beforeEach(() => { mockPhase.current = "idle"; mockPayment.current = { isPending: false, isSuccess: true, isError: false, data: null }; });
async function show(b: unknown) {
  mockBooking.current = b;
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Booking /></SafeAreaProvider>);
}

describe("Cancel only until the start", () => {
  it("C1 inside the cutoff, before the start: Cancel is offered with the late-cancellation text (the approved rule)", async () => {
    await show(booking(2));
    expect(screen.getByText("Cancel booking")).toBeTruthy();
    expect(screen.getAllByText(/Less than 6 h before start/).length).toBeGreaterThan(0);
  });
  it("C2 after the start (still playing): no Cancel; the server's own sentence says why", async () => {
    await show(booking(-0.5));
    expect(screen.queryByText("Cancel booking")).toBeNull();
    expect(screen.getByTestId("cancel-started").props.children).toBe(ERRORS.booking_started);
  });
  it("C3 the screen left open across the start: Cancel goes at the start time", async () => {
    jest.useFakeTimers();
    try {
      await show(booking(1 / 60));                                       // starts in one minute
      expect(screen.getByText("Cancel booking")).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(61_000); });
      expect(screen.queryByText("Cancel booking")).toBeNull();
      expect(screen.getByTestId("cancel-started")).toBeTruthy();
    } finally { jest.useRealTimers(); }
  });
  it("C4 a cancellation already being sent when the start passes keeps its box (its outcome stays on screen)", async () => {
    mockPhase.current = "sending";
    await show(booking(-0.1));
    expect(screen.getByLabelText("Cancelling…").props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.queryByTestId("cancel-started")).toBeNull();
  });
  it("C5 BeforeStart: shows the children until the start, then the alternative", async () => {
    const t = { n: 1_000 };
    const r = await plainRender(<BeforeStart startAt={new Date(2_000).toISOString()} after={<Text>after</Text>} now={() => t.n}><Text>before</Text></BeforeStart>);
    expect(r.getByText("before")).toBeTruthy();
    t.n = 2_000;
    await r.rerender(<BeforeStart startAt={new Date(2_000).toISOString()} after={<Text>after</Text>} now={() => t.n}><Text>before</Text></BeforeStart>);
    expect(r.getByText("after")).toBeTruthy();
  });
  it("C6 the server rule is untouched: the cancellation request and its error words are the same as before", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../lib/cancel.ts"), "utf8");
    expect(src).toMatch(/cancel_booking/);
    expect(ERRORS.booking_started).toBe("This booking has already started, so it can no longer be cancelled here. Contact the club.");
  });
});
