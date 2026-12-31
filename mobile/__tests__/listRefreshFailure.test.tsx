/**
 * Blocked players and Help's "who do you want to report?": a refresh that fails keeps the list (release pass, 1 Dec;
 * the cause #144/#151 fixed elsewhere). Both tested `isError` alone, so a failed reload replaced a loaded list (and its
 * Unblock / Report buttons) with "Couldn't load…". A first load that fails still says so.
 */
jest.setTimeout(20_000);
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/gameActions", () => ({ ...jest.requireActual("../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));
jest.mock("../lib/buildInfo", () => ({ currentBuild: () => [{ label: "Version", value: "0.5.0 (build 3)" }] }));

import type { ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { BlockedPlayers } from "../components/BlockedPlayers";
import Help from "../app/help";

const rpc = supabase.rpc as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 360, height: 780 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const LOST = { data: null, error: { message: "Failed to fetch" } };
type Answer = { data: unknown; error: unknown };

/** `fn` answers in turn with `answers` (the last one repeats); anything else answers with nothing. */
function server(fn: string, ...answers: Answer[]) {
  rpc.mockImplementation(async (name: string) => name === fn ? (answers.length > 1 ? answers.shift()! : answers[0]) : { data: [], error: null });
}
async function show(ui: ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{ui}</QueryClientProvider></SafeAreaProvider>);
  return qc;
}
/** React Query passes cache changes to the screen on a zero-delay timer (notifyManager); let one pass. */
const flushQueryNotifications = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function failRefresh(qc: QueryClient, key: readonly string[]) {
  await act(async () => { await qc.refetchQueries({ queryKey: key }); });
  await waitFor(() => expect(qc.getQueryState(key)?.status).toBe("error"));
  await flushQueryNotifications();
}

beforeEach(() => rpc.mockReset());

describe("Blocked players", () => {
  const ROWS = [{ profile_id: "p1", name: "Nour", created_at: "2026-11-20T10:00:00Z" }];

  it("a refresh that fails keeps the list and its Unblock buttons", async () => {
    server("my_blocked_players", { data: ROWS, error: null }, LOST);
    const qc = await show(<BlockedPlayers />);
    expect(await screen.findByText("Nour")).toBeTruthy();
    await failRefresh(qc, ["blocked-players"]);
    expect(screen.getByText("Nour")).toBeTruthy();
    expect(screen.getByTestId("unblock-p1")).toBeTruthy();
    expect(screen.queryByText(/Couldn't load the list/)).toBeNull();
  });

  it("a first load that fails says so, not 'You haven't blocked anyone'", async () => {
    server("my_blocked_players", LOST);
    await show(<BlockedPlayers />);
    expect(await screen.findByText(/Couldn't load the list/)).toBeTruthy();
    expect(screen.queryByText("You haven't blocked anyone.")).toBeNull();
  });
});

describe("Help: report a player", () => {
  const ROWS = [{ profile_id: "p2", name: "Karim" }];

  it("a refresh that fails keeps the recent players to choose from", async () => {
    server("my_recent_players", { data: ROWS, error: null }, LOST);
    const qc = await show(<Help />);
    await fireEvent.press(await screen.findByTestId("help-report-player"));
    expect(await screen.findByTestId("recent-p2")).toBeTruthy();
    await failRefresh(qc, ["recent-players"]);
    expect(screen.getByTestId("recent-p2")).toBeTruthy();
    expect(screen.queryByText(/Couldn't load your recent players/)).toBeNull();
  });

  it("a first load that fails says so, not 'No players from your recent games'", async () => {
    server("my_recent_players", LOST);
    await show(<Help />);
    await fireEvent.press(await screen.findByTestId("help-report-player"));
    expect(await screen.findByText(/Couldn't load your recent players/)).toBeTruthy();
    expect(screen.queryByText("No players from your recent games.")).toBeNull();
  });
});
