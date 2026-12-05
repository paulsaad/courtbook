/**
 * A chat message sent after the session has ended (revoked by "Sign out everywhere" on another phone, or an account
 * closed elsewhere) — native audit, 5 Dec. Before: the composer was cleared, the bubble stayed "Sending" for ever, and
 * the screen pushed /sign-in without signing this phone out or returning here. Now: the words go back into the
 * composer, the bubble goes, and the shared recovery runs (sign out on this phone, sign in over this chat). The kept
 * draft is the typing account's own: another account signing in over the screen starts with an empty composer.
 */
jest.setTimeout(20_000);
jest.mock("../components/NameSheet", () => ({ useNameGate: () => ({ check: () => true, sheet: null }) }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
const mockRecover = jest.fn(async () => {});
jest.mock("../lib/authRecovery", () => ({ recoverFromAuthFailure: () => mockRecover(), trackPath: jest.fn() }));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: "m1" }) }));
const mockUser = { id: "me" };
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: mockUser.id } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/gameActions", () => ({ ...jest.requireActual("../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));

import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { gameKeys } from "../lib/games";
import Chat from "../app/chat/[id]";
import type { GameDetail } from "../lib/gameTypes";

const game: GameDetail = {
  match_id: "m1", club_id: "c1", club_name: "Batroun Padel & Tennis Club", club_slug: "batroun", club_timezone: "Asia/Beirut", town: "Batroun",
  sport: "padel", start_at: "2030-01-05T16:00:00Z", end_at: "2030-01-05T17:30:00Z", level_min: null, level_max: null, level_legacy: false, my_level: null,
  players_needed: 3, joined: 1, pending: 0, status: "open", closed_reason: null, court_lost: false, note: null, join_mode: "open",
  organizer_id: "me", organizer_name: "Emma", my_status: null, i_organize: true, has_court: false, booking_id: null, court_name: null,
  started: false, finished: false, hidden: false,
};
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

async function show(d: GameDetail = game) {
  const q = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  q.setQueryData(gameKeys.detail("m1"), d, { updatedAt: Date.now() + 864e5 });
  q.setQueryData(["activity"], [], { updatedAt: Date.now() + 864e5 });
  (supabase.rpc as jest.Mock).mockImplementation(async (fn: string) => {
    if (fn === "match_messages_list") return { data: [], error: null };
    if (fn === "match_detail") return { data: [d], error: null };
    if (fn === "my_rules_accepted") return { data: true, error: null };
    if (fn === "my_account_status") return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    return { data: null, error: null };
  });
  const tree = () => <SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={q}><Chat /></QueryClientProvider></SafeAreaProvider>;
  const r = await render(tree());
  return { rerender: () => r.rerender(tree()) };
}

beforeEach(() => { jest.clearAllMocks(); mockUser.id = "me"; });
const expiredInsert = () => (supabase.from as jest.Mock).mockReturnValue({ insert: jest.fn(async () => ({ error: { message: "JWT expired", status: 401 } })) });

it("the session ended while sending: the words are kept, no bubble stays 'Sending', and the shared recovery runs", async () => {
  expiredInsert();
  await show();
  await fireEvent.changeText(await screen.findByLabelText("Message the group"), "See you at 6");
  await fireEvent.press(screen.getByTestId("chat-send"));
  await waitFor(() => expect(mockRecover).toHaveBeenCalledTimes(1));
  expect(screen.getByLabelText("Message the group").props.value).toBe("See you at 6");
  expect(screen.queryByText("See you at 6")).toBeNull();          // no bubble: the words are only in the composer
  expect(screen.queryByText("Sending…")).toBeNull();
  expect(mockPush).not.toHaveBeenCalledWith("/sign-in");
});

it("the same account signs in again: its words are still there; another account signs in over the screen: empty", async () => {
  expiredInsert();
  const s = await show();
  await fireEvent.changeText(await screen.findByLabelText("Message the group"), "private plan");
  await fireEvent.press(screen.getByTestId("chat-send"));
  await waitFor(() => expect(mockRecover).toHaveBeenCalled());
  await s.rerender();                                              // "me" again
  expect(screen.getByLabelText("Message the group").props.value).toBe("private plan");
  mockUser.id = "someone-else";
  await s.rerender();
  await waitFor(() => expect(screen.getByLabelText("Message the group").props.value).toBe(""));
});
