/**
 * Offline on first open (#141 follow-up, 30 Nov): when the phone is offline before a screen's first answer,
 * React Query pauses the read (fetchStatus "paused") instead of failing. Each screen says "You're offline"
 * instead of spinning, makes no call, and loads by itself when the connection returns (onlineManager).
 */
jest.setTimeout(20_000);
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { getUser: jest.fn(), onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
const mockParams = { current: {} as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useLocalSearchParams: () => mockParams.current }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/gameActions", () => ({ ...jest.requireActual("../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));

import type { ComponentType } from "react";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Bookings from "../app/(tabs)/bookings";
import Booking from "../app/booking/[id]";
import Activity from "../app/activity";
import Chat from "../app/chat/[id]";
import PostGame from "../app/games/post";
import EditGame from "../app/games/edit";

const rpc = supabase.rpc as jest.Mock;
const from = supabase.from as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

/** Once online, the server answers with nothing: empty lists, no single row. */
function emptyServer() {
  rpc.mockImplementation(async () => ({ data: [], error: null }));
  from.mockImplementation(() => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "is", "gte", "lte", "gt", "lt", "order", "limit"]) chain[m] = () => chain;
    chain.maybeSingle = async () => ({ data: null, error: null });
    chain.single = async () => ({ data: null, error: null });
    chain.then = (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok, no);
    return chain;
  });
}
const calls = () => rpc.mock.calls.length + from.mock.calls.length;

beforeEach(() => { rpc.mockReset(); from.mockReset(); emptyServer(); onlineManager.setOnline(true); });
afterEach(() => onlineManager.setOnline(true));

type Case = {
  name: string; Screen: ComponentType; params?: Record<string, string>;
  offline: string;          // the screen's own offline line
  spinner: string;          // the loading label it must not be stuck on
  read: () => void;         // the first read it makes once back online
  after: string | null;     // what it shows with an empty answer (null: only that it left the offline state)
};
const CASES: Case[] = [
  { name: "Bookings", Screen: Bookings, offline: "Connect to the internet to see your bookings.", spinner: "Loading your bookings",
    read: () => expect(rpc).toHaveBeenCalledWith("my_agenda"), after: "No bookings yet" },
  { name: "Booking detail", Screen: Booking, params: { id: "b1" }, offline: "Connect to the internet to see this booking.", spinner: "Loading your booking",
    read: () => expect(from).toHaveBeenCalledWith("bookings"), after: "Booking not found" },
  { name: "Activity", Screen: Activity, offline: "Connect to the internet to see your activity.", spinner: "Loading activity",
    read: () => expect(from).toHaveBeenCalledWith("notifications"), after: "Nothing here yet" },
  { name: "Match chat", Screen: Chat, params: { id: "m1" }, offline: "Connect to the internet to see the chat.", spinner: "Loading the chat",
    read: () => expect(rpc).toHaveBeenCalledWith("match_detail", { p_match: "m1" }), after: "Chat is for the players in this game" },
  { name: "Post a game", Screen: PostGame, offline: "Connect to the internet to post a game.", spinner: "Loading clubs and your bookings",
    read: () => { expect(from).toHaveBeenCalledWith("clubs"); expect(from).toHaveBeenCalledWith("bookings"); }, after: null },
  { name: "Edit a game", Screen: EditGame, params: { id: "m1" }, offline: "Connect to the internet to edit your game.", spinner: "Loading the game",
    read: () => expect(rpc).toHaveBeenCalledWith("match_detail", { p_match: "m1" }), after: "Game not available" },
];

describe.each(CASES)("$name, opened offline", ({ Screen, params, offline, spinner, read, after }) => {
  it("says it is offline (no endless spinner), makes no call, and loads on reconnect", async () => {
    mockParams.current = params ?? {};
    onlineManager.setOnline(false);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Screen /></QueryClientProvider></SafeAreaProvider>);

    expect(await screen.findByText("You're offline")).toBeTruthy();
    expect(screen.getByText(offline)).toBeTruthy();
    expect(screen.queryByLabelText(spinner)).toBeNull();
    expect(calls()).toBe(0);

    await act(async () => { onlineManager.setOnline(true); });
    await waitFor(read);
    await waitFor(() => expect(screen.queryByText(offline)).toBeNull());
    if (after) expect(await screen.findByText(after)).toBeTruthy();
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
    expect(await screen.findByText("No bookings yet")).toBeTruthy();
  });
});
