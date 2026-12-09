/**
 * Back navigation after sign-out (campaign item 9, 7 Dec): a protected screen still in the navigation stack (booking,
 * pay) never shows the signed-out account's booking, its price or its Cancel button, and never reads or acts for it.
 * Two ways back: the screen stays mounted while the session ends; the screen is opened again from history.
 */
jest.setTimeout(20_000);
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string, args: unknown) => mockRpc(fn, args), from: () => { throw new Error("no direct table reads"); },
  auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockParams = { current: { id: "b-own" } as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useLocalSearchParams: () => mockParams.current, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
const mockSession = { current: { status: "signed-in", session: { user: { id: "me" } } } as Record<string, unknown> };
jest.mock("../lib/session", () => ({ useSession: () => mockSession.current }));

import { act, render, screen } from "@testing-library/react-native";
import type React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Booking from "../app/booking/[id]";
import Pay from "../app/pay/[id]";

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const own = { id: "b-own", player_id: "me", club_id: "c1", status: "confirmed",
  start_at: new Date(Date.now() + 48 * 3600_000).toISOString(), end_at: new Date(Date.now() + 49.5 * 3600_000).toISOString(),
  hold_expires_at: null, price_usd: 30, fee_usd: 0, club_name: "Batroun Padel Club", club_slug: "batroun", club_timezone: "Asia/Beirut",
  club_cancel_cutoff_hours: 6, club_location_url: null, club_payment_mode: "at_desk", club_lat: null, club_lng: null, court_name: "Padel 2", court_sport: "padel" };
const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
const SIGNED_OUT = { status: "signed-out", session: null };
const MUTATION = /^(cancel|hold|book|release|pay|confirm|move|start)/;
let qc: QueryClient;
const tree = (el: React.ReactElement) => <SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{el}</QueryClientProvider></SafeAreaProvider>;
beforeEach(() => {
  mockRpc.mockReset(); mockSession.current = { status: "signed-in", session: { user: { id: "me" } } };
  mockRpc.mockImplementation(async (fn: string) => (fn === "my_booking" ? { data: [own], error: null } : { data: null, error: null }));
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});

describe.each([["booking", () => <Booking />], ["pay", () => <Pay />]])("%s screen", (_n, el) => {
  test("still mounted when the session ends: the booking disappears; nothing is read or done for the old account", async () => {
    const r = await render(tree(el()));
    await flush();
    expect(mockRpc.mock.calls.map((c) => c[0])).toContain("my_booking");          // non-vacuous: the booking was read
    const before = mockRpc.mock.calls.length;
    mockSession.current = SIGNED_OUT;
    qc.clear();                                                // what SessionProvider does on an owner change
    await r.rerender(tree(el()));
    await flush();
    expect(screen.queryByText(/Batroun Padel Club/)).toBeNull();
    expect(screen.queryByText("Cancel booking")).toBeNull();
    expect(mockRpc.mock.calls.slice(before).map((c) => c[0]).filter((f) => f === "my_booking" || MUTATION.test(f))).toEqual([]);
  });
  test("opened again from history after sign-out: no read, no details", async () => {
    mockSession.current = SIGNED_OUT;
    await render(tree(el()));
    await flush();
    expect(mockRpc.mock.calls.map((c) => c[0])).not.toContain("my_booking");
    expect(screen.queryByText(/Batroun Padel Club/)).toBeNull();
  });
});
