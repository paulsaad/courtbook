/**
 * Offline on first open (#141 follow-up, 30 Nov): when the phone is offline before a screen's first answer,
 * React Query pauses the read (fetchStatus "paused") instead of failing. Each screen says "You're offline"
 * instead of spinning, makes no call, and loads by itself when the connection returns (onlineManager).
 */
jest.setTimeout(20_000);
// 0.9.0 reschedule proposals (draft 0149) have their own tests (rescheduleUI); this file tests the screen around them
jest.mock("../components/RescheduleProposal", () => ({ RescheduleProposal: () => null }));
jest.mock("../components/ProposalsBanner", () => ({ ProposalsBanner: () => null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { getUser: jest.fn(), onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useLocalSearchParams: () => mockParams.current , useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/gameActions", () => ({ ...jest.requireActual("../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));

import type { ComponentType } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Bookings from "../app/(tabs)/bookings";
import Booking from "../app/booking/[id]";
import Activity from "../app/activity";
import Chat from "../app/chat/[id]";
import PostGame from "../app/games/post";
import EditGame from "../app/games/edit";
import { installM1Tables } from "./fixtures/m1Tables";

const rpc = supabase.rpc as jest.Mock;
const from = supabase.from as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

type Answer = { data: unknown; error: unknown };
/** Once online, the server answers with nothing (empty lists, no single row) unless a table is given an answer. */
function emptyServer(tables: Record<string, () => Answer> = {}) {
  rpc.mockImplementation(async () => ({ data: [], error: null }));
  from.mockImplementation((table: string) => {
    const answer = (): Answer => tables[table]?.() ?? { data: [], error: null };
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "gte", "lte", "gt", "lt", "order", "limit"]) chain[m] = () => chain;
    chain.maybeSingle = async () => ({ data: null, error: null });
    chain.single = async () => ({ data: null, error: null });
    chain.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, no);
    return chain;
  });
  installM1Tables(supabase as never);   // M1: my_booking and my_postable_bookings answered from these tables
}
/** Post a game's two reads: one club with an active padel court, one upcoming booking there without a game. */
const CLUB_ROW = { id: "c1", name: "Batroun Padel Club", timezone: "Asia/Beirut", open_time: "08:00:00", close_time: "23:00:00", slot_minutes: 30, town: { name_en: "Batroun" }, courts: [{ sport: "padel", active: true }] };
const BOOKING_ROW = { id: "b1", club_id: "c1", start_at: "2030-01-05T16:00:00Z", end_at: "2030-01-05T17:30:00Z", clubs: { name: "Batroun Padel Club", timezone: "Asia/Beirut" }, courts: { name: "Padel 2", sport: "padel" } };
const POST_TABLES = { clubs: () => ({ data: [CLUB_ROW], error: null }), bookings: () => ({ data: [BOOKING_ROW], error: null }) };

const calls = () => rpc.mock.calls.length + from.mock.calls.length;

beforeEach(() => { rpc.mockReset(); from.mockReset(); emptyServer(); onlineManager.setOnline(true); });
afterEach(() => onlineManager.setOnline(true));

type Case = {
  name: string; Screen: ComponentType; params?: Record<string, string>;
  offline: string;          // the screen's own offline line
  spinner: string;          // the loading label it must not be stuck on
  read: () => void;         // the first read it makes once back online
  server?: Record<string, () => Answer>;   // answers once online (default: nothing)
  ready: () => Promise<unknown>;          // the screen has finished loading: what it shows once its reads are answered
};
const CASES: Case[] = [
  { name: "Bookings", Screen: Bookings, offline: "Connect to the internet to see your bookings.", spinner: "Loading your bookings",
    read: () => expect(rpc).toHaveBeenCalledWith("my_agenda"), ready: () => screen.findByText("No upcoming bookings or games") },
  { name: "Booking detail", Screen: Booking, params: { id: "b1" }, offline: "Connect to the internet to see this booking.", spinner: "Loading your booking",
    read: () => expect(from).toHaveBeenCalledWith("bookings"), ready: () => screen.findByText("This booking isn't in your account") },
  { name: "Activity", Screen: Activity, offline: "Connect to the internet to see your activity.", spinner: "Loading activity",
    read: () => expect(from).toHaveBeenCalledWith("notifications"), ready: () => screen.findByText("Nothing here yet") },
  { name: "Match chat", Screen: Chat, params: { id: "m1" }, offline: "Connect to the internet to see the chat.", spinner: "Loading the chat",
    read: () => expect(rpc).toHaveBeenCalledWith("match_detail", { p_match: "m1" }), ready: () => screen.findByText("Chat is for the players in this game") },
  { name: "Post a game", Screen: PostGame, offline: "Connect to the internet to post a game.", spinner: "Loading clubs and your bookings",
    read: () => { expect(from).toHaveBeenCalledWith("clubs"); expect(from).toHaveBeenCalledWith("bookings"); },
    // both reads answered: the form, with the player's booking and the club offered
    server: POST_TABLES, ready: async () => { await screen.findByTestId("post-game"); expect(screen.getByTestId("booking-b1")).toBeTruthy(); expect(screen.getByTestId("club-c1")).toBeTruthy(); } },
  { name: "Edit a game", Screen: EditGame, params: { id: "m1" }, offline: "Connect to the internet to edit your game.", spinner: "Loading the game",
    read: () => expect(rpc).toHaveBeenCalledWith("match_detail", { p_match: "m1" }), ready: () => screen.findByText("Game not available") },
];

describe.each(CASES)("$name, opened offline", ({ Screen, params, offline, spinner, read, server, ready }) => {
  it("says it is offline (no endless spinner), makes no call, and loads on reconnect", async () => {
    mockParams.current = params ?? {};
    if (server) emptyServer(server);
    onlineManager.setOnline(false);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Screen /></QueryClientProvider></SafeAreaProvider>);

    expect(await screen.findByText("You're offline")).toBeTruthy();
    expect(screen.getByText(offline)).toBeTruthy();
    expect(screen.queryByLabelText(spinner)).toBeNull();
    expect(calls()).toBe(0);

    await act(async () => { onlineManager.setOnline(true); });
    await waitFor(read);
    await ready();                                   // loaded, not just past the offline state
    expect(screen.queryByText(offline)).toBeNull();
    expect(screen.queryByLabelText(spinner)).toBeNull();
  });
});

describe("online: unchanged", () => {
  it("a screen still shows its spinner while the first read is in flight online", async () => {
    let answer!: (v: unknown) => void;
    rpc.mockImplementation(() => new Promise((r) => { answer = r; }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Bookings /></QueryClientProvider></SafeAreaProvider>);
    expect(await screen.findByLabelText("Loading your bookings")).toBeTruthy();
    expect(screen.queryByText("You're offline")).toBeNull();
    await act(async () => { answer({ data: [], error: null }); });
    expect(await screen.findByText("No upcoming bookings or games")).toBeTruthy();
  });
});

describe("Post a game: the player's bookings fail to load", () => {
  it("clubs load but bookings fail: an error with Try again, not a form without the bookings; Try again loads them", async () => {
    let bookingsFail = true;
    emptyServer({
      clubs: () => ({ data: [CLUB_ROW], error: null }),
      bookings: () => (bookingsFail ? { data: null, error: { message: "boom", code: "500" } } : { data: [BOOKING_ROW], error: null }),
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><PostGame /></QueryClientProvider></SafeAreaProvider>);
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.queryByTestId("post-game")).toBeNull();
    expect(from).toHaveBeenCalledWith("clubs");
    bookingsFail = false;
    fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByTestId("booking-b1")).toBeTruthy();
    expect(screen.getByTestId("club-c1")).toBeTruthy();
  });
});
