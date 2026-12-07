/**
 * Game chat keyboard behaviour; setup as chat.test.tsx (J8, §5.4): reads never lose a message (overlap + de-duplication, full reloads), a send
 * can never be doubled (phone-made id; the copy hits the primary key), refusals are explained, and
 * the screen only lets members write — and only while the game takes messages.
 */
// the first test renders the whole chat screen cold; on a busy CI runner that can pass 5 s
jest.setTimeout(20_000);
// The name rule has its own tests (nameGate.test.tsx); here the account has a name.
jest.mock("../components/NameSheet", () => ({ useNameGate: () => ({ check: () => true, sheet: null }) }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
const mockParams = { current: { id: "m1" } as Record<string, string> };
const mockBack = jest.fn();
jest.mock("expo-router", () => ({ router: { push: jest.fn(), replace: jest.fn(), back: () => mockBack(), navigate: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams.current , useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
const mockUser = { id: "me" };
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: mockUser.id } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/gameActions", () => ({ ...jest.requireActual("../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));

import type { ReactNode } from "react";
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AppState } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import {
  chatKey, chatRows, composerState, dayLabel, FULL_RELOAD_MS, highestSeq, mergeMessages, newerOrSame, newMessageId, PAGE, readChat, readThrough, sendFailure, sendMessage,
  type ChatMessage, type ServerMessage,
} from "../lib/chat";
import { gameKeys } from "../lib/games";
import Chat from "../app/chat/[id]";
import { NoAccess } from "../lib/access";
import type { GameDetail } from "../lib/gameTypes";

// 0121: every server message has its number (commit order); here derived from the time unless given
const msg = (id: string, at: string, o: Partial<ServerMessage> = {}): ServerMessage => ({ id, seq: Math.floor(Date.parse(at) / 1000) % 10_000_000, profile_id: "nour", name: "Nour", body: `text ${id}`, created_at: at, deleted: false, ...o });
const qc = () => new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });

const game: GameDetail = {
  match_id: "m1", club_id: "c1", club_name: "Batroun Padel & Tennis Club", club_slug: "batroun", club_timezone: "Asia/Beirut", town: "Batroun",
  sport: "padel", start_at: "2030-01-05T16:00:00Z", end_at: "2030-01-05T17:30:00Z", level_min: null, level_max: null, level_legacy: false, my_level: null,
  players_needed: 3, joined: 1, pending: 0, status: "open", closed_reason: null, court_lost: false, note: null, join_mode: "open",
  organizer_id: "me", organizer_name: "Emma", my_status: null, i_organize: true, has_court: false, booking_id: null, court_name: null,
  started: false, finished: false, hidden: false,
};
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
/** `has0074`: the database has the safety functions (my_account_status answers); otherwise PostgREST's "not found". */
// the game the server returns (a test can change it: removal while the chat is open)
const live: { d: GameDetail | null } = { d: null };
async function show(d: GameDetail, messages: ServerMessage[], has0074 = false) {
  live.d = d;
  const q = qc();
  q.setQueryData(gameKeys.detail("m1"), d, { updatedAt: Date.now() + 864e5 });
  q.setQueryData(["activity"], [], { updatedAt: Date.now() + 864e5 });
  (supabase.rpc as jest.Mock).mockImplementation(async (fn: string) => {
    if (fn === "conversation_messages") return { data: messages, error: null };
    if (fn === "match_detail") return { data: live.d ? [live.d] : [], error: null };
    if (fn === "my_account_status") return has0074 ? { data: "active", error: null } : { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    if (fn === "my_rules_accepted") return { data: true, error: null };
    if (fn === "unread_notice_counts") return { data: { notices: 0, messages: 1 }, error: null };
    if (fn === "mark_conversation_read") return { data: { read_seq: 0, unread: false }, error: null };
    return { data: null, error: null };
  });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={q}><Chat /></QueryClientProvider></SafeAreaProvider>);
  return q;
}


/** Keyboard obstruction (device reports 5-6 Dec): the reader at the newest message stays there when the keyboard
 *  opens; a reader scrolled back to older messages is not moved. */
import { FlatList, Keyboard } from "react-native";
describe("keyboard", () => {
  const listeners: Record<string, () => void> = {};
  let toEnd: jest.SpyInstance;
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Keyboard, "addListener").mockImplementation(((ev: string, cb: () => void) => { listeners[ev] = cb; return { remove: () => { delete listeners[ev]; } }; }) as never);
    toEnd = jest.spyOn(FlatList.prototype, "scrollToEnd").mockImplementation(() => {});
    jest.spyOn(global, "requestAnimationFrame").mockImplementation((cb: FrameRequestCallback) => { cb(0); return 0; });
  });
  afterEach(() => jest.restoreAllMocks());
  const many = Array.from({ length: 30 }, (_, i) => msg(`k${i}`, new Date(Date.UTC(2026, 10, 20, 10, i)).toISOString()));

  it("at the newest message: the keyboard opening keeps the newest message in view", async () => {
    await show(game, many);
    await screen.findByText("text k0");
    toEnd.mockClear();
    await act(async () => { listeners.keyboardDidShow?.(); });
    expect(toEnd).toHaveBeenCalled();
  });
  it("reading older messages: the keyboard opening does not move the list", async () => {
    await show(game, many);
    await screen.findByText("text k0");
    await act(async () => { fireEvent.scroll(screen.getByTestId("chat-list"), { nativeEvent: { contentOffset: { y: 0 }, contentSize: { height: 3000, width: 390 }, layoutMeasurement: { height: 600, width: 390 } } }); });
    toEnd.mockClear();
    await act(async () => { listeners.keyboardDidShow?.(); });
    expect(toEnd).not.toHaveBeenCalled();
  });
  it("the listeners go away with the screen", async () => {
    await show(game, many);
    await screen.findByText("text k0");
    await act(async () => { await screen.unmount(); });
    expect(listeners.keyboardDidShow).toBeUndefined();
    expect(listeners.keyboardDidChangeFrame).toBeUndefined();
  });
});
