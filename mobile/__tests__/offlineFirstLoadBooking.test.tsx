/**
 * Offline on first open, booking journey (overnight audit, 30 Nov; #142 covered six other screens).
 *
 * Offline before a screen's first answer, React Query pauses the read (fetchStatus "paused") instead of failing.
 * Courts, a club's Book and Info tabs, Home's "Your next booking", My details, Areas and the booking picker showed a
 * spinner (or "Loading…") for as long as the phone stayed offline. Each now says it is offline, makes no call, and
 * loads by itself when the connection returns. The booking picker also showed nothing at all when its read failed;
 * it now says so and offers Try again.
 */
jest.setTimeout(30_000);
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useFocusEffect: jest.fn(), useLocalSearchParams: () => mockParams.current }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("expo-image", () => ({ Image: () => null }));
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItemAsync: async (k: string) => mockStore.get(k) ?? null, setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); }, deleteItemAsync: async (k: string) => { mockStore.delete(k); } }));
jest.mock("expo-location", () => ({ getForegroundPermissionsAsync: jest.fn(async () => ({ status: "undetermined", canAskAgain: true })), requestForegroundPermissionsAsync: jest.fn(async () => ({ status: "denied", canAskAgain: false })), getCurrentPositionAsync: jest.fn(), Accuracy: { Balanced: 3 } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../components/HomeExtras", () => ({ AreasQuestionCard: () => null, YourClubsRow: () => null }));
jest.mock("../components/PendingReservation", () => ({ PendingReservationBanner: () => null }));
jest.mock("../components/game/ClubGames", () => ({ ClubGames: () => null }));

import type { ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Courts from "../app/(tabs)/courts";
import Club from "../app/club/[id]";
import Home from "../app/(tabs)/index";
import MyDetails from "../app/my-details";
import Areas from "../app/areas";
import { BookingPicker } from "../components/game/BookingPicker";
import { __setSummaryFn } from "../lib/courtsList";
// an older server (before 0129): the Courts list reads club_day_slots; the summary path is courtsSummary.test.tsx
beforeEach(() => __setSummaryFn(false));

const rpc = supabase.rpc as jest.Mock;
const from = supabase.from as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
type Answer = { data: unknown; error: unknown };
const ok = (data: unknown): Answer => ({ data, error: null });

type Table = { list?: () => Answer; single?: () => Answer };
/** Once online: an empty day, no bookings, no saved areas; any table read answers with nothing unless given. */
function server(rpcs: Record<string, () => Answer> = {}, tables: Record<string, Table> = {}) {
  rpc.mockImplementation(async (fn: string) => rpcs[fn]?.() ?? (
    fn === "my_playing_prefs" ? ok({ asked: true, areas: [], last: null }) : ok([])
  ));
  from.mockImplementation((table: string) => {
    const t = tables[table] ?? {};
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "gt", "gte", "lt", "lte", "order", "limit"]) chain[m] = () => chain;
    chain.maybeSingle = async () => ok(null);
    chain.single = async () => t.single?.() ?? { data: null, error: { code: "PGRST116", message: "no rows" } };   // default: no such club
    chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(t.list?.() ?? ok([])).then(res, rej);
    return chain;
  });
}
const calls = () => rpc.mock.calls.length + from.mock.calls.length;
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });   // let React Query's notification tick pass

beforeEach(() => { rpc.mockReset(); from.mockReset(); mockStore.clear(); mockParams.current = {}; server(); onlineManager.setOnline(true); });
afterEach(() => onlineManager.setOnline(true));

type Case = {
  name: string; ui: () => ReactElement; params?: Record<string, string>;
  offline: string;               // the line that says it is offline
  spinner?: string;              // the loading label it must not be stuck on
  read: () => void;              // the first read it makes once back online
  ready: () => Promise<unknown>; // what it shows once that read is answered
};
const CASES: Case[] = [
  { name: "Courts", ui: () => <Courts />, offline: "Connect to the internet to see free courts.", spinner: "Loading courts",
    read: () => expect(rpc).toHaveBeenCalledWith("club_day_slots", expect.anything()), ready: () => screen.findByText("Nothing free that day") },
  { name: "Club, Book tab", ui: () => <Club />, params: { id: "c1", name: "Batroun Padel Club" }, offline: "Connect to the internet to see free times.", spinner: "Loading times",
    // the slots read (club_slots, 0129) waits for the club's own read; an unknown club is "Club not available" with no slots read
    read: () => expect(from).toHaveBeenCalledWith("clubs"), ready: () => screen.findByText("Club not available") },
  { name: "Club, Info tab", ui: () => <Club />, params: { id: "c1", name: "Batroun Padel Club", tab: "info" }, offline: "Connect to the internet to see the club's details.", spinner: "Loading club details",
    read: () => expect(from).toHaveBeenCalledWith("clubs"), ready: () => screen.findByText(/Club not found|Couldn't load this|No connection/) },
  { name: "Home, your next booking", ui: () => <Home />, offline: "You're offline. Your next booking shows when you're back online.",
    read: () => expect(rpc).toHaveBeenCalledWith("my_agenda"), ready: () => screen.findByText("No upcoming bookings.") },
  { name: "My details", ui: () => <MyDetails />, offline: "Connect to the internet to see your details.", spinner: "Loading your details",
    read: () => expect(from).toHaveBeenCalledWith("profiles"), ready: () => screen.findByTestId("details-save") },
  { name: "Areas", ui: () => <Areas />, offline: "Connect to the internet to see your areas.", spinner: "Loading your areas",
    read: () => { expect(rpc).toHaveBeenCalledWith("my_playing_prefs"); expect(rpc).toHaveBeenCalledWith("areas"); }, ready: () => screen.findByTestId("areas-add") },
  { name: "Booking picker", ui: () => <BookingPicker visible sport="padel" onPick={jest.fn()} onClose={jest.fn()} />,
    offline: "You're offline. Connect to the internet to see your bookings.",
    read: () => expect(rpc).toHaveBeenCalledWith("my_agenda"), ready: () => screen.findByText("You have no upcoming confirmed bookings.") },
];

async function show(ui: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{ui}</QueryClientProvider></SafeAreaProvider>);
  return qc;
}

describe.each(CASES)("$name, opened offline", ({ ui, params, offline, spinner, read, ready }) => {
  it("says it is offline (no endless loading), makes no call, and loads on reconnect", async () => {
    mockParams.current = params ?? {};
    onlineManager.setOnline(false);
    await show(ui());
    expect(await screen.findByText(offline)).toBeTruthy();
    if (spinner) expect(screen.queryByLabelText(spinner)).toBeNull();
    expect(calls()).toBe(0);

    await act(async () => { onlineManager.setOnline(true); });
    await waitFor(read);
    await ready();                                     // loaded, not just past the offline state
    await settle();
    expect(screen.queryByText(offline)).toBeNull();
    if (spinner) expect(screen.queryByLabelText(spinner)).toBeNull();
  });
});

describe("Booking picker: the player's bookings fail to load", () => {
  it("says so and offers Try again (it used to show nothing), and Try again loads them", async () => {
    let fail = true;
    const ROW = { kind: "booking", id: "b1", start_at: new Date(Date.now() + 2 * 864e5).toISOString(), end_at: new Date(Date.now() + 2 * 864e5 + 5_400_000).toISOString(),
      club_name: "Batroun Padel Club", club_slug: "batroun", timezone: "Asia/Beirut", title: "Padel 2", status: "confirmed", role: null };
    server({ my_agenda: () => (fail ? { data: null, error: { message: "Failed to fetch" } } : ok([ROW])) });
    await show(<BookingPicker visible sport="padel" onPick={jest.fn()} onClose={jest.fn()} />);
    expect(await screen.findByTestId("picker-error")).toBeTruthy();
    expect(screen.getByText("Couldn't load your bookings.")).toBeTruthy();
    expect(screen.queryByText("You have no upcoming confirmed bookings.")).toBeNull();
    fail = false;
    fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Batroun Padel Club · Padel 2")).toBeTruthy();
    expect(screen.queryByTestId("picker-error")).toBeNull();
  });
});

describe("online: unchanged", () => {
  it("Courts still shows its spinner while the first read is in flight online", async () => {
    let answer!: (v: Answer) => void;
    server({ club_day_slots: () => undefined as unknown as Answer });
    rpc.mockImplementation((fn: string) => fn === "club_day_slots" ? new Promise<Answer>((r) => { answer = r; }) : Promise.resolve(fn === "my_playing_prefs" ? ok({ asked: true, areas: [], last: null }) : ok([])));
    await show(<Courts />);
    expect(await screen.findByLabelText("Loading courts")).toBeTruthy();
    expect(screen.queryByText("You're offline")).toBeNull();
    await act(async () => { answer(ok([])); });
    expect(await screen.findByText("Nothing free that day")).toBeTruthy();
  });
});


/* ---------- #145 review: Areas' governorates and towns, and a club whose details fail to load ---------- */
const LOST: Answer = { data: null, error: { message: "Failed to fetch" } };
const GOVS = [{ code: "N", name_en: "North", districts: [{ code: "BAT", name_en: "Batroun" }] }];

async function openDistrict() {
  fireEvent.press(await screen.findByTestId("areas-add"));
  fireEvent.press(await screen.findByTestId("gov-N"));
  fireEvent.press(await screen.findByTestId("district-BAT"));
}

describe("Areas: the governorates fail to load while the player's areas load", () => {
  it("Add an area says so with Try again (not an empty picker), and Try again lists them", async () => {
    let fail = true;
    server({ areas: () => (fail ? LOST : ok(GOVS)) });
    await show(<Areas />);
    fireEvent.press(await screen.findByTestId("areas-add"));
    expect(await screen.findByTestId("govs-error")).toBeTruthy();
    expect(screen.getByText("Couldn't load the areas.")).toBeTruthy();
    expect(screen.queryByTestId("gov-N")).toBeNull();
    fail = false;
    fireEvent.press(screen.getByTestId("govs-error-retry"));
    expect(await screen.findByTestId("gov-N")).toBeTruthy();
    expect(screen.queryByTestId("govs-error")).toBeNull();
  });
});

describe("Areas: the towns of a district", () => {
  it("offline: says towns show when back online (no endless spinner), keeps the whole district, and lists towns on reconnect", async () => {
    server({ areas: () => ok(GOVS) }, { towns: { list: () => ok([{ id: "t1", name_en: "Kfar Abida" }]) } });
    await show(<Areas />);
    fireEvent.press(await screen.findByTestId("areas-add"));
    fireEvent.press(await screen.findByTestId("gov-N"));
    onlineManager.setOnline(false);
    fireEvent.press(await screen.findByTestId("district-BAT"));
    expect(await screen.findByTestId("towns-offline")).toBeTruthy();
    expect(screen.queryByLabelText("Loading towns")).toBeNull();
    expect(screen.getByTestId("whole-BAT")).toBeTruthy();
    expect(from).not.toHaveBeenCalledWith("towns");
    await act(async () => { onlineManager.setOnline(true); });
    expect(await screen.findByTestId("town-t1")).toBeTruthy();
    expect(screen.queryByTestId("towns-offline")).toBeNull();
  });

  it("a failed read: says so with Try again (not an empty list), keeps the whole district, and Try again lists them", async () => {
    let fail = true;
    server({ areas: () => ok(GOVS) }, { towns: { list: () => (fail ? LOST : ok([{ id: "t1", name_en: "Kfar Abida" }])) } });
    await show(<Areas />);
    await openDistrict();
    expect(await screen.findByTestId("towns-error")).toBeTruthy();
    expect(screen.getByText("Couldn't load the towns.")).toBeTruthy();
    expect(screen.getByTestId("whole-BAT")).toBeTruthy();
    fail = false;
    fireEvent.press(screen.getByTestId("towns-error-retry"));
    expect(await screen.findByTestId("town-t1")).toBeTruthy();
    expect(screen.queryByTestId("towns-error")).toBeNull();
  });
});

describe("Club, Book tab: no times that day and the club's details fail to load", () => {
  const CLUB = { id: "c1", name: "Batroun Padel Club", slug: "batroun", timezone: "Asia/Beirut", active: true };

  it("an error with Try again, not 'Nothing free on this day'; after Try again, a real answer", async () => {
    mockParams.current = { id: "c1", name: "Batroun Padel Club" };
    let fail = true;
    server({}, { clubs: { single: () => (fail ? LOST : ok(CLUB)) } });
    await show(<Club />);
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.queryByText("Nothing free on this day")).toBeNull();
    expect(screen.queryByText("Club not available")).toBeNull();
    fail = false;
    fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Nothing free on this day")).toBeTruthy();   // the club exists and has no times
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("a club that does not exist (PGRST116) is still 'Club not available'", async () => {
    mockParams.current = { id: "gone", name: "Old club" };
    await show(<Club />);
    expect(await screen.findByText("Club not available")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });
});
