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
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: "m1" }) , useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
const mockUser = { id: "me" };
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: mockUser.id } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/gameActions", () => ({ ...jest.requireActual("../lib/gameActions"), GAME_WRITES_AVAILABLE: true }));

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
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
    if (fn === "conversation_messages") return { data: [], error: null };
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

// P5 (5 Dec): an answer that arrives after another account has signed in over the screen must not put the first
// account's words (or its error) into the new account's composer, where they could be sent as the new account.
it("a late refusal after an account switch: the new account's composer stays empty, no message from the old send", async () => {
  let answer!: (r: { error: unknown }) => void;
  (supabase.from as jest.Mock).mockReturnValue({ insert: jest.fn(() => new Promise((r) => { answer = r; })) });
  const s = await show();
  await fireEvent.changeText(await screen.findByLabelText("Message the group"), "the old account's words");
  await fireEvent.press(screen.getByTestId("chat-send"));
  await waitFor(() => expect(answer).toBeDefined());
  mockUser.id = "someone-else";
  await s.rerender();
  await act(async () => { answer({ error: { code: "42501", message: "new row violates row-level security policy" } }); });
  expect(screen.getByLabelText("Message the group").props.value).toBe("");
  expect(screen.queryByText("You're no longer in this game.")).toBeNull();
  expect(screen.queryByText("the old account's words")).toBeNull();
});

it("a late session-ended answer after an account switch: nothing goes back into the new account's composer", async () => {
  let answer!: (r: { error: unknown }) => void;
  (supabase.from as jest.Mock).mockReturnValue({ insert: jest.fn(() => new Promise((r) => { answer = r; })) });
  const s = await show();
  await fireEvent.changeText(await screen.findByLabelText("Message the group"), "the old account's words");
  await fireEvent.press(screen.getByTestId("chat-send"));
  await waitFor(() => expect(answer).toBeDefined());
  mockUser.id = "someone-else";
  await s.rerender();
  await act(async () => { answer({ error: { message: "JWT expired", status: 401 } }); });
  expect(screen.getByLabelText("Message the group").props.value).toBe("");
});

// P5 (5 Dec): a report started by one account (its chosen message and typed note) is closed when another account signs
// in over the chat, and starts empty if opened again: the new account can never send the old account's report.
it("a report sheet left open across an account switch closes, and opens again empty", async () => {
  const { Alert } = jest.requireActual("react-native") as typeof import("react-native");
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  const q = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  q.setQueryData(gameKeys.detail("m1"), game, { updatedAt: Date.now() + 864e5 });
  q.setQueryData(["activity"], [], { updatedAt: Date.now() + 864e5 });
  (supabase.rpc as jest.Mock).mockImplementation(async (fn: string) => {
    if (fn === "conversation_messages") return { data: [{ id: "a", seq: 1, profile_id: "nour", name: "Nour", body: "hello", created_at: "2026-11-20T10:00:00Z", deleted: false }], error: null };
    if (fn === "match_detail") return { data: [game], error: null };
    if (fn === "my_account_status") return { data: "active", error: null };
    if (fn === "my_rules_accepted") return { data: true, error: null };
    return { data: null, error: null };
  });
  const tree = () => <SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={q}><Chat /></QueryClientProvider></SafeAreaProvider>;
  const r = await render(tree());
  type Btn = { text: string; onPress?: () => void };
  await waitFor(async () => {
    await fireEvent(screen.getByTestId("msg-a"), "longPress");
    expect(alert).toHaveBeenCalled();
  });
  const report = (alert.mock.calls.at(-1)![2] as Btn[]).find((b) => b.text === "Report message")!;
  await act(async () => { report.onPress!(); });
  await fireEvent.changeText(await screen.findByLabelText("Note for the report"), "the old account's note");
  mockUser.id = "someone-else";
  await r.rerender(tree());
  await waitFor(() => expect(screen.queryByLabelText("Note for the report")).toBeNull());
  alert.mockClear();
  await waitFor(async () => {
    await fireEvent(screen.getByTestId("msg-a"), "longPress");
    expect(alert).toHaveBeenCalled();
  });
  const again = (alert.mock.calls.at(-1)![2] as Btn[]).find((b) => b.text === "Report message")!;
  await act(async () => { again.onPress!(); });
  expect((await screen.findByLabelText("Note for the report")).props.value).toBe("");
  alert.mockRestore();
});

// 5 Dec review: generation safeguards, not only the account id. In the app, SessionProvider bumps the cache generation
// at every change of signed-in person (sign-out included); these tests do the same at each switch.
import { nextCacheGeneration } from "../lib/cacheGeneration";
describe("late answers across A to B to A, and A out and back in", () => {
  const pendingInsert = () => {
    let answer!: (r: { error: unknown }) => void;
    (supabase.from as jest.Mock).mockReturnValue({ insert: jest.fn(() => new Promise((r) => { answer = r; })) });
    return (r: { error: unknown }) => answer(r);
  };
  it("A to B to A: the first A session's late refusal does not overwrite what A has typed since", async () => {
    const answer = pendingInsert();
    const s = await show();
    await fireEvent.changeText(await screen.findByLabelText("Message the group"), "old words");
    await fireEvent.press(screen.getByTestId("chat-send"));
    mockUser.id = "someone-else"; nextCacheGeneration(); await s.rerender();
    mockUser.id = "me"; nextCacheGeneration(); await s.rerender();
    await fireEvent.changeText(screen.getByLabelText("Message the group"), "new words");
    await act(async () => { answer({ error: { code: "42501", message: "new row violates row-level security policy" } }); });
    expect(screen.getByLabelText("Message the group").props.value).toBe("new words");
    expect(screen.queryByText("You're no longer in this game.")).toBeNull();
  });
  it("A signs out and back in while sending: the old session's late 'session ended' starts no recovery", async () => {
    const answer = pendingInsert();
    const s = await show();
    await fireEvent.changeText(await screen.findByLabelText("Message the group"), "old words");
    await fireEvent.press(screen.getByTestId("chat-send"));
    nextCacheGeneration(); nextCacheGeneration(); await s.rerender();   // out, then the same account in again
    await act(async () => { answer({ error: { message: "JWT expired", status: 401 } }); });
    expect(mockRecover).not.toHaveBeenCalled();
    expect(screen.queryByText("Sending…")).toBeNull();
  });
});
