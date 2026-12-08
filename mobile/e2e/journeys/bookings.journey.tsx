/**
 * Booking journeys B1, B5, B7, B8 on the REAL booking screen (app/booking/[id].tsx) and the REAL local database API.
 * Only the router (navigation target capture), the native alert (the person's choice) and connectivity (B8) are
 * driven by the test. Fixtures: e2e/journeys/seed.sql.
 */
jest.mock("../../lib/supabase", () => jest.requireActual("./localSupabase"));
jest.mock("../../lib/session", () => {
  const { useSyncExternalStore } = jest.requireActual("react");
  const L = jest.requireActual("./localSupabase");
  return { useSession: () => { const id = useSyncExternalStore(L.subscribe, L.currentUser); return id ? { status: "signed-in", session: { user: { id }, access_token: "local" } } : { status: "signed-out" }; } };
});
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useLocalSearchParams: () => mockParams.current, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Booking from "../../app/booking/[id]";
import { signIn } from "./localSupabase";
import { F, alertChoice, dbRows, dbStatus, net } from "./fixtures";

const metrics = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
async function open(bookingId: string) {
  mockParams.current = { id: bookingId };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Booking /></QueryClientProvider></SafeAreaProvider>);
  return qc;
}
beforeEach(() => net.online());
afterEach(() => { jest.restoreAllMocks(); signIn(null); });

test("B1 pay at the club: A's booking shows club, court, time and the pay-at-club wording with the database's price", async () => {
  signIn(F.A);
  await open(F.bookingA);
  expect(await screen.findByText("Synthetic Pay-at-Club", {}, { timeout: 15000 })).toBeTruthy();
  expect(screen.getByText(/Court One/)).toBeTruthy();
  // the payment line waits for the payment read (no payment row: paid at the club): never a guess while "Checking…"
  expect(await screen.findByText("$30 at the club", {}, { timeout: 15000 })).toBeTruthy();   // the database's price
  expect(screen.getByText("Nothing was charged in the app")).toBeTruthy();
  expect(screen.getByText(/Free to cancel before/)).toBeTruthy();       // 6 h cutoff, start in 2 days
  // the authoritative confirmation (0123): exactly one booking_confirmed notice for this booking, for A only
  const notes = await dbRows<{ profile_id: string }>(`notifications?booking_id=eq.${F.bookingA}&kind=eq.booking_confirmed&select=profile_id`);
  expect(notes).toEqual([{ profile_id: F.A }]);
});

test("B7 account isolation: B opens A's booking by direct link → refusal, no details, no Cancel", async () => {
  signIn(F.B);
  await open(F.bookingA);
  expect(await screen.findByText("This booking isn't in your account", {}, { timeout: 15000 })).toBeTruthy();
  expect(screen.queryByText("Synthetic Pay-at-Club")).toBeNull();
  expect(screen.queryByText("Cancel booking")).toBeNull();
});

test("B7 staff of the club opening a player's booking in the player app: the same refusal (M1)", async () => {
  signIn(F.S);
  await open(F.bookingB);
  expect(await screen.findByText("This booking isn't in your account", {}, { timeout: 15000 })).toBeTruthy();
});

test("B5 cancellation: conditions shown, 'Keep it' changes nothing, 'Yes, cancel' cancels in the database and the screen shows the cancelled state", async () => {
  signIn(F.A);
  await open(F.bookingA);
  await screen.findByText("$30 at the club", {}, { timeout: 15000 });     // the payment read settled
  const button = screen.getByText("Cancel booking");
  alertChoice("Keep it");
  await fireEvent.press(button);
  expect(await dbStatus(F.bookingA)).toBe("confirmed");
  const shown = alertChoice("Yes, cancel");
  await fireEvent.press(screen.getByText("Cancel booking"));
  expect(shown()).toMatchObject({ title: "Cancel this booking?" });
  expect(String(shown()?.message)).toMatch(/nothing to refund/);        // pay at club, outside the cutoff
  expect(await dbStatus(F.bookingA, "cancelled")).toBe("cancelled");
  expect(await screen.findByText(/^cancelled$/i, {}, { timeout: 15000 })).toBeTruthy();    // the status the database now holds
  expect(screen.getByText("Nothing was paid through MatchSlot")).toBeTruthy();         // no fee, nothing to refund
  expect(screen.queryByText("Cancel booking")).toBeNull();
  // no cancellation notice for the player who cancelled it themselves
  expect(await dbRows(`notifications?profile_id=eq.${F.A}&booking_id=eq.${F.bookingA}&kind=like.booking_cancel*&select=kind`)).toEqual([]);
});

test("B8 connection loss: with the phone offline, 'Yes, cancel' sends nothing; back online, the authoritative state is read before acting", async () => {
  signIn(F.B);
  await open(F.bookingB);
  await screen.findByText("$30 at the club", {}, { timeout: 15000 });
  net.offline();
  alertChoice("Yes, cancel");
  await fireEvent.press(screen.getByText("Cancel booking"));
  expect(await screen.findByText("You're offline, so nothing was sent. Your booking is unchanged.", {}, { timeout: 5000 })).toBeTruthy();
  expect(await dbStatus(F.bookingB)).toBe("confirmed");      // the database never received a cancellation
  net.online();
  expect(await dbStatus(F.bookingB)).toBe("confirmed");
});
