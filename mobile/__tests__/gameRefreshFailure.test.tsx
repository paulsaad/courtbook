/**
 * Chat and Edit a game: a game refresh that fails keeps the screen (mobile audit, 1 Dec; same cause as #144).
 *
 * The game is re-read when it is more than 5 s old (back to the app, reconnect) and after every action. Both screens
 * tested `game.error` alone, so a re-read that failed replaced the chat (messages and what the player was typing) or the
 * edit form (and, after a save with no answer, "We couldn't confirm the change") with an error page.
 */
jest.setTimeout(20_000);
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
const mockParams = { current: { id: "m1" } as Record<string, string> };
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams.current , useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/gameActions", () => ({ ...jest.requireActual("../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { gameKeys } from "../lib/games";
import Chat from "../app/chat/[id]";
import EditGame from "../app/games/edit";
import type { GameDetail } from "../lib/gameTypes";

const rpc = supabase.rpc as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const LOST = { data: null, error: { message: "Failed to fetch" } };
const KEY = gameKeys.detail("m1");
const game: GameDetail = {
  match_id: "m1", club_id: "c1", club_name: "Batroun Padel & Tennis Club", club_slug: "batroun", club_timezone: "Asia/Beirut", town: "Batroun",
  sport: "padel", start_at: "2030-01-05T16:00:00Z", end_at: "2030-01-05T17:30:00Z", level_min: null, level_max: null, level_legacy: false, my_level: null,
  players_needed: 3, joined: 2, pending: 0, status: "open", closed_reason: null, court_lost: false, note: "Friendly", join_mode: "open",
  organizer_id: "me", organizer_name: "Emma", my_status: null, i_organize: true, has_court: false, booking_id: null, court_name: null,
  started: false, finished: false, hidden: false,
};
const MESSAGE = { id: "a", seq: 1, profile_id: "nour", name: "Nour", body: "See you at six", created_at: "2026-11-20T10:00:00Z", deleted: false };

/** match_detail answers with `detail()`; everything else as the chat tests do. */
function server(detail: () => unknown, extra: Record<string, () => unknown> = {}) {
  rpc.mockImplementation(async (fn: string) => {
    if (extra[fn]) return extra[fn]();
    if (fn === "match_detail") return detail();
    if (fn === "conversation_messages") return { data: [MESSAGE], error: null };
    if (fn === "my_account_status") return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    if (fn === "my_rules_accepted") return { data: true, error: null };
    return { data: null, error: null };
  });
}
/** Every client a test made: stopped after it, so the chat's timed re-reads can't reach the next test (isolation). */
const clients: QueryClient[] = [];
async function show(ui: React.ReactElement, seeded = true) {
  // useGame keeps its own retry rule (two more tries on a network error); no delay between tries in tests
  const qc = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false, retryDelay: 0 } } });
  clients.push(qc);
  if (seeded) qc.setQueryData(KEY, game);
  qc.setQueryData(["activity"], [], { updatedAt: Date.now() + 864e5 });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}>{ui}</QueryClientProvider></SafeAreaProvider>);
  return qc;
}
/** React Query passes cache changes to the screen on a zero-delay timer (notifyManager); let one pass. */
/** Edit and Chat mark parts of the screen hidden from accessibility while a sheet can open; query them as the other tests do. */
const H = { includeHiddenElements: true } as const;
const flushQueryNotifications = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
async function failGameRefresh(qc: QueryClient) {
  server(() => LOST);
  await act(async () => { await qc.refetchQueries({ queryKey: KEY }); });
  await waitFor(() => expect(qc.getQueryState(KEY)?.status).toBe("error"));   // failed in the cache…
  await flushQueryNotifications();                                            // …and the screen was told
}

beforeEach(() => { rpc.mockReset(); mockParams.current = { id: "m1" }; });
afterEach(async () => {
  for (const qc of clients.splice(0)) { await qc.cancelQueries(); qc.clear(); }
});

describe("Chat", () => {
  it("a game refresh that fails keeps the messages and what the player is typing (no error page)", async () => {
    server(() => ({ data: [game], error: null }));
    const qc = await show(<Chat />);
    expect(await screen.findByText("See you at six")).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId("chat-input"), "Running 5 min late");

    await failGameRefresh(qc);
    expect(screen.queryByText("Try again", H)).toBeNull();
    expect(screen.getByText("See you at six")).toBeTruthy();
    expect(screen.getByTestId("chat-input").props.value).toBe("Running 5 min late");
  });

  it("a first load that fails is still an error page with Try again, and Try again opens the chat", async () => {
    let fail = true;
    server(() => (fail ? LOST : { data: [game], error: null }));
    await show(<Chat />, false);
    expect(await screen.findByText("Try again", H)).toBeTruthy();
    expect(screen.queryByTestId("chat-input", H)).toBeNull();
    fail = false;
    await fireEvent.press(screen.getByText("Try again", H));
    expect(await screen.findByTestId("chat-input", H)).toBeTruthy();
  });
});

describe("Edit a game", () => {
  it("a game refresh that fails keeps the form and the change being made (no error page)", async () => {
    server(() => ({ data: [game], error: null }));
    const qc = await show(<EditGame />);
    expect(await screen.findByText("Players needed", H)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("players-plus", { includeHiddenElements: true }));   // 3 → 4

    await failGameRefresh(qc);
    expect(screen.queryByText("Try again", H)).toBeNull();
    expect(screen.getByTestId("edit-save", H)).toBeTruthy();
    expect(screen.getByTestId("players", H).props.accessibilityValue.now).toBe(4);                  // the change is still there
  });

  it("a save with no answer, then a re-read that fails: the form and 'We couldn't confirm the change' stay", async () => {
    server(() => ({ data: [game], error: null }));
    await show(<EditGame />);
    await screen.findByText("Players needed", H);
    await fireEvent.press(screen.getByTestId("players-plus", { includeHiddenElements: true }));
    // update_match gets no answer, and the game can't be re-read either
    server(() => LOST, { update_match: () => { throw new TypeError("Network request failed"); } });
    await fireEvent.press(screen.getByTestId("edit-save", H));
    expect(await screen.findByText("We couldn't confirm the change. Check the game, then save again if needed.", H)).toBeTruthy();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("match_detail", expect.anything()));
    await flushQueryNotifications();
    expect(screen.getByText("We couldn't confirm the change. Check the game, then save again if needed.", H)).toBeTruthy();
    expect(screen.getByTestId("edit-save", H)).toBeTruthy();
    expect(screen.queryByText("Try again", H)).toBeNull();
  });
});
