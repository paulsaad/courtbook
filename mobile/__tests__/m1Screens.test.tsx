/**
 * M1 (security defect, 0.8.0), screen level: a staff or admin account opening another player's booking (a link, a
 * notification tap, a payment return) sees "This booking isn't in your account", with no booking details, no Cancel
 * and no payment read. The server is the boundary (my_booking returns no row); a forged answer that names another
 * owner is refused the same way. Personal reads are per account: switching account never shows the first account's
 * answer.
 */
jest.setTimeout(20_000);
const mockRpc = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string, args: unknown) => mockRpc(fn, args), from: () => { throw new Error("M1: no direct table reads"); },
  auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockParams = { current: { id: "b-other" } as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useLocalSearchParams: () => mockParams.current, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
const mockUser = { id: "staff-1" };
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: mockUser.id } } }) }));

import { act, render, screen, waitFor } from "@testing-library/react-native";
import type React from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Booking from "../app/booking/[id]";
import Pay from "../app/pay/[id]";

const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const own = (owner: string, id = "b-own") => ({ id, player_id: owner, club_id: "c1", status: "confirmed",
  start_at: new Date(Date.now() + 48 * 3600_000).toISOString(), end_at: new Date(Date.now() + 49.5 * 3600_000).toISOString(),
  hold_expires_at: null, price_usd: 30, fee_usd: 0, club_name: "Batroun Padel Club", club_slug: "batroun", club_timezone: "Asia/Beirut",
  club_cancel_cutoff_hours: 6, club_location_url: null, club_payment_mode: "at_desk", club_lat: null, club_lng: null, court_name: "Padel 2", court_sport: "padel" });
const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
const called = (fn: string) => mockRpc.mock.calls.filter((c) => c[0] === fn);

async function show(el: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{el}</QueryClientProvider></SafeAreaProvider>);
  return qc;
}
beforeEach(() => { mockRpc.mockReset(); mockUser.id = "staff-1"; mockParams.current = { id: "b-other" }; });

describe.each([["staff of the club", "staff-1"], ["an admin", "admin-1"]])("%s opens another player's booking", (_who, id) => {
  beforeEach(() => { mockUser.id = id; });
  it("booking link or notification tap: refusal, no details, no Cancel, no payment read", async () => {
    mockRpc.mockImplementation(async (fn: string) => (fn === "my_booking" ? { data: [], error: null } : { data: null, error: null }));
    await show(<Booking />);
    expect(await screen.findByText("This booking isn't in your account")).toBeTruthy();
    expect(screen.queryByText("Cancel booking")).toBeNull();
    expect(screen.queryByText("Batroun Padel Club")).toBeNull();
    expect(called("my_booking")).toEqual([["my_booking", { p_booking: "b-other" }]]);
    expect(called("my_booking_payment")).toHaveLength(0);
    expect(called("cancel_booking")).toHaveLength(0);
  });
  it("payment return or pay link: the same refusal, no payment read", async () => {
    mockRpc.mockImplementation(async (fn: string) => (fn === "my_booking" ? { data: [], error: null } : { data: null, error: null }));
    await show(<Pay />);
    expect(await screen.findByText("This booking isn't in your account")).toBeTruthy();
    expect(called("my_booking_payment")).toHaveLength(0);
  });
  it("a forged answer naming another owner: refused the same way", async () => {
    mockRpc.mockImplementation(async (fn: string) => (fn === "my_booking" ? { data: [{ ...own("player-9"), id: "b-other" }], error: null } : { data: null, error: null }));
    await show(<Booking />);
    expect(await screen.findByText("This booking isn't in your account")).toBeTruthy();
    expect(screen.queryByText("Cancel booking")).toBeNull();
    expect(screen.queryByText("Batroun Padel Club")).toBeNull();
  });
});

it("staff and admins' OWN bookings still work: details, payment read, Cancel", async () => {
  mockParams.current = { id: "b-own" };
  mockRpc.mockImplementation(async (fn: string) => (fn === "my_booking" ? { data: [own("staff-1")], error: null } : fn === "my_booking_payment" ? { data: [], error: null } : { data: null, error: null }));
  await show(<Booking />);
  expect(await screen.findByText("Batroun Padel Club")).toBeTruthy();
  expect(screen.getByText("Cancel booking")).toBeTruthy();
  await waitFor(() => expect(called("my_booking_payment")).toEqual([["my_booking_payment", { p_booking: "b-own" }]]));
});

it("a database without M1-expand: the screen says it couldn't load (fail closed), never a table read", async () => {
  mockParams.current = { id: "b-own" };
  mockRpc.mockImplementation(async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.my_booking" } }));
  await show(<Booking />);
  expect(await screen.findByText("Try again")).toBeTruthy();
  expect(screen.queryByText("Batroun Padel Club")).toBeNull();
});

it("account switch: the second account never sees the first account's booking (account id in the key)", async () => {
  mockParams.current = { id: "b-own" };
  mockRpc.mockImplementation(async (fn: string) => (fn === "my_booking" ? { data: mockUser.id === "staff-1" ? [own("staff-1")] : [], error: null } : { data: [], error: null }));
  const qc = await show(<Booking />);
  expect(await screen.findByText("Batroun Padel Club")).toBeTruthy();
  mockUser.id = "player-2";
  screen.rerender(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Booking /></QueryClientProvider></SafeAreaProvider>);
  expect(await screen.findByText("This booking isn't in your account")).toBeTruthy();
  expect(screen.queryByText("Batroun Padel Club")).toBeNull();
});

describe("overnight review §3.2: deferred answers across an account switch", () => {
  const rerenderWith = (qc: QueryClient, el: React.ReactElement) =>
    screen.rerender(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{el}</QueryClientProvider></SafeAreaProvider>);
  it("A opens a booking, the answer is delayed, A signs out and B signs in, then A's answer arrives: B never sees it", async () => {
    mockParams.current = { id: "b-own" };
    let answerA!: (v: unknown) => void;
    mockRpc.mockImplementation((fn: string) => {
      if (fn !== "my_booking") return Promise.resolve({ data: [], error: null });
      if (mockUser.id === "player-a") return new Promise((r) => { answerA = r; });
      return Promise.resolve({ data: [], error: null });        // B has no such booking
    });
    mockUser.id = "player-a";
    const qc = await show(<Booking />);
    mockUser.id = "player-b";
    rerenderWith(qc, <Booking />);
    expect(await screen.findByText("This booking isn't in your account")).toBeTruthy();
    await act(async () => { answerA({ data: [own("player-a")], error: null }); });
    await flush();
    expect(screen.queryByText("Batroun Padel Club")).toBeNull();
    expect(screen.getByText("This booking isn't in your account")).toBeTruthy();
    expect(qc.getQueryData(["booking", "b-own", "player-b"])).toBeNull();
  });
  it("A opens the payment screen, B signs in before the payment answer returns: B never sees A's payment or booking", async () => {
    mockParams.current = { id: "b-own" };
    let payA!: (v: unknown) => void;
    mockRpc.mockImplementation((fn: string) => {
      if (fn === "my_booking") return Promise.resolve({ data: mockUser.id === "player-a" ? [{ ...own("player-a"), status: "pending" }] : [], error: null });
      if (fn === "my_booking_payment" && mockUser.id === "player-a") return new Promise((r) => { payA = r; });
      return Promise.resolve({ data: [], error: null });
    });
    mockUser.id = "player-a";
    const qc = await show(<Pay />);
    await waitFor(() => expect(called("my_booking_payment")).toHaveLength(1));
    mockUser.id = "player-b";
    rerenderWith(qc, <Pay />);
    expect(await screen.findByText("This booking isn't in your account")).toBeTruthy();
    await act(async () => { payA({ data: [{ id: "p1", booking_id: "b-own", profile_id: "player-a", status: "pending", total_usd: 2, kind: "fee_only", provider: "whish" }], error: null }); });
    await flush();
    expect(screen.getByText("This booking isn't in your account")).toBeTruthy();
    expect(screen.queryByText(/Pay \$/)).toBeNull();
  });
  it("a staff account moving from its own booking to a foreign one by a direct link: refused, no earlier booking shown", async () => {
    mockUser.id = "staff-1";
    mockRpc.mockImplementation(async (fn: string, args: { p_booking?: string }) => (fn === "my_booking" ? { data: args?.p_booking === "b-own" ? [own("staff-1")] : [], error: null } : { data: [], error: null }));
    mockParams.current = { id: "b-own" };
    const qc = await show(<Booking />);
    expect(await screen.findByText("Batroun Padel Club")).toBeTruthy();
    mockParams.current = { id: "b-foreign" };
    rerenderWith(qc, <Booking />);
    expect(await screen.findByText("This booking isn't in your account")).toBeTruthy();
    expect(screen.queryByText("Batroun Padel Club")).toBeNull();
    expect(screen.queryByText("Cancel booking")).toBeNull();
  });
});
