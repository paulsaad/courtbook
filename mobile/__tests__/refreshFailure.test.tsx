/**
 * A failed refresh keeps what the player already has (overnight audit, 30 Nov).
 *
 * React Query keeps a query's data when a refetch fails, but sets isError. Bookings and the booking page used to test
 * isError alone, so a refresh that failed (app back in the foreground, reconnect, pull to refresh, or the cancellation
 * check) replaced the player's bookings with an error page. During a cancellation with no answer, that also hid
 * "We couldn't confirm the cancellation yet" and Check now. A first load that fails still shows the error.
 */
jest.setTimeout(20_000);
// 0.9.0 reschedule proposals (draft 0149) have their own tests (rescheduleUI); this file tests the screen around them
jest.mock("../components/RescheduleProposal", () => ({ RescheduleProposal: () => null }));
jest.mock("../components/ProposalsBanner", () => ({ ProposalsBanner: () => null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useLocalSearchParams: () => mockParams.current , useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));

import type { ReactNode } from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Bookings from "../app/(tabs)/bookings";
import Booking from "../app/booking/[id]";
import { CANCEL_MESSAGES } from "../lib/cancel";

const rpc = supabase.rpc as jest.Mock;
import { installM1Tables } from "./fixtures/m1Tables";
const from = supabase.from as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const inHours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const LOST = { message: "Failed to fetch" };
/** React Query passes cache changes to the screen on a zero-delay timer (notifyManager); let one pass. */
const flushQueryNotifications = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });               // classify: no connection / no answer

function client() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
}
async function show(ui: ReactNode, qc = client()) {
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{ui}</QueryClientProvider></SafeAreaProvider>);
  return qc;
}

beforeEach(() => { rpc.mockReset(); from.mockReset(); mockParams.current = {}; onlineManager.setOnline(true); });
afterEach(() => { onlineManager.setOnline(true); jest.restoreAllMocks(); });

describe("Bookings tab", () => {
  const ROW = { kind: "booking", id: "b1", start_at: inHours(48), end_at: inHours(49.5), club_name: "Batroun Padel Club", club_slug: "batroun", timezone: "Asia/Beirut", title: "Padel 2", status: "confirmed", role: null };

  it("a refresh that fails keeps the bookings on screen and says it couldn't refresh", async () => {
    rpc.mockResolvedValueOnce({ data: [ROW], error: null });
    const qc = await show(<Bookings />);
    expect(await screen.findByText("Batroun Padel Club")).toBeTruthy();
    expect(screen.queryByTestId("stale-note")).toBeNull();

    rpc.mockResolvedValueOnce({ data: null, error: LOST });
    await act(async () => { await qc.refetchQueries({ queryKey: ["my-agenda"] }); });
    // React Query tells the screen on its next tick: wait for what the player should see, then check the rest
    const note = await screen.findByTestId("stale-note");
    expect(note.props.children).toMatch(/^Couldn't refresh · bookings as of \d\d:\d\d$/);
    expect(screen.getByText("Batroun Padel Club")).toBeTruthy();          // not replaced by an error page
    expect(screen.queryByText("Try again")).toBeNull();

    rpc.mockResolvedValueOnce({ data: [ROW], error: null });                // the next refresh works: the note goes
    await act(async () => { await qc.refetchQueries({ queryKey: ["my-agenda"] }); });
    await waitFor(() => expect(screen.queryByTestId("stale-note")).toBeNull());
  });

  it("a first load that fails is still an error with Try again, not 'No upcoming bookings or games'", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: LOST });
    await show(<Bookings />);
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.queryByText("No upcoming bookings or games")).toBeNull();
  });
});

describe("Booking page", () => {
  const row = (status = "confirmed") => ({
    id: "b1", club_id: "c1", status, start_at: inHours(48), end_at: inHours(49.5), price_usd: 30, fee_usd: 0,
    clubs: { name: "Batroun Padel Club", slug: "batroun", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "at_desk", lat: null, lng: null },
    courts: { name: "Padel 2", sport: "padel" },
  });
  /** The booking read answers in turn with these. */
  function reads(...answers: { data: unknown; error: unknown }[]) {
    from.mockImplementation((table: string) => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain; chain.eq = () => chain;
      // the booking's own payment record (read for every booking since round 7): none — a pay-at-the-club booking;
      // the sports catalogue (#205): its own read, empty
      chain.order = async () => ({ data: [], error: null });
      chain.maybeSingle = async () => table === "payments" ? { data: null, error: null } : answers.length > 1 ? answers.shift()! : answers[0];
      return chain;
    });
    installM1Tables(supabase as never);   // M1: my_booking and my_booking_payment answered from these tables
  }
  const bookingReads = () => from.mock.calls.filter(([t]) => t === "bookings").length;

  it("a refresh that fails keeps the booking on screen and says it couldn't refresh", async () => {
    mockParams.current = { id: "b1" };
    reads({ data: row(), error: null }, { data: null, error: LOST });
    const qc = await show(<Booking />);
    expect(await screen.findByText("Batroun Padel Club")).toBeTruthy();
    await act(async () => { await qc.refetchQueries({ queryKey: ["booking", "b1"] }); });
    const note = await screen.findByTestId("stale-note");
    expect(note.props.children).toMatch(/^Couldn't refresh · booking as of \d\d:\d\d$/);
    expect(screen.getByText("Batroun Padel Club")).toBeTruthy();
    expect(screen.getByText("Cancel booking")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("cancelling with no answer, and the check can't read the booking either: the booking, the 'couldn't confirm' message and Check now stay; Check now then shows Cancelled", async () => {
    mockParams.current = { id: "b1" };
    // cancel_booking: no answer (by name: the booking reads go through rpc too since M1)
    rpc.mockImplementation(async (fn: string) => { if (fn === "cancel_booking") throw new TypeError("Network request failed"); return undefined; });
    reads({ data: row(), error: null }, { data: null, error: LOST });       // loads, then the check's read fails
    jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => { buttons?.[1]?.onPress?.(); });
    const qc = await show(<Booking />);
    const qcState = () => qc.getQueryState(["booking", "b1", "me"])?.status;   // key: booking, id, account (M1)
    expect(await screen.findByText("Batroun Padel Club")).toBeTruthy();

    fireEvent.press(screen.getByText("Cancel booking"));
    expect(await screen.findByText(CANCEL_MESSAGES.uncertain)).toBeTruthy();
    await waitFor(() => expect(bookingReads()).toBe(2));                      // the check re-read the booking, and failed
    expect(await screen.findByText("Check now")).toBeTruthy();                // the check ended: unknown, ask again
    await waitFor(() => expect(qcState()).toBe("error"));                     // the read failed in the cache…
    await flushQueryNotifications();                                          // …and React Query has told the screen
    expect(screen.getByText(CANCEL_MESSAGES.uncertain)).toBeTruthy();
    expect(screen.getByText("Batroun Padel Club")).toBeTruthy();              // still the booking, not an error page
    expect(screen.queryByText("Try again")).toBeNull();
    expect(screen.queryByTestId("stale-note")).toBeNull();                   // the cancellation message says it all
    expect(screen.getByText("Check now")).toBeTruthy();

    reads({ data: row("cancelled"), error: null });                          // the cancellation had gone through
    fireEvent.press(screen.getByText("Check now"));
    expect(await screen.findByText("CANCELLED")).toBeTruthy();                // the red Cancelled badge
    expect(screen.getByTestId("status-badge")).toBeTruthy();
    expect(screen.queryByText(CANCEL_MESSAGES.uncertain)).toBeNull();
    expect(screen.queryByText("Check now")).toBeNull();
    expect(rpc.mock.calls.filter((c) => c[0] === "cancel_booking")).toHaveLength(1);   // cancel_booking was sent once, never again
  });

  it("a first load that fails is still an error with Try again, not 'Booking not found'", async () => {
    mockParams.current = { id: "b1" };
    reads({ data: null, error: LOST });
    await show(<Booking />);
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.queryByText("Booking not found")).toBeNull();
  });
});
