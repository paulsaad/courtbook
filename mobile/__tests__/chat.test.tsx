/**
 * Game chat (J8, §5.4): reads never lose a message (overlap + de-duplication, full reloads), a send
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
  chatKey, chatRows, composerState, dayLabel, FULL_RELOAD_MS, highestSeq, maxViewedSeq, mergeMessages, newMessageId, PAGE, readChat, sendFailure, sendMessage,
  type ChatMessage, type ServerMessage,
} from "../lib/chat";
import { gameKeys } from "../lib/games";
import Chat from "../app/chat/[id]";
import type { GameDetail } from "../lib/gameTypes";

// 0121: every server message has its number (commit order); here derived from the time unless given
const msg = (id: string, at: string, o: Partial<ServerMessage> = {}): ServerMessage => ({ id, seq: Math.floor(Date.parse(at) / 1000) % 10_000_000, profile_id: "nour", name: "Nour", body: `text ${id}`, created_at: at, deleted: false, ...o });
const qc = () => new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });

describe("reading: nothing lost, nothing doubled", () => {
  it("an incremental read adds and de-duplicates; order is the server's number (commit order), not the time", () => {
    const cur = [msg("a", "2026-11-20T10:00:00Z", { seq: 1 }), msg("b", "2026-11-20T10:00:05Z", { seq: 3 })];
    // c was stamped before b but committed after it: number 4
    const out = mergeMessages(cur, [msg("b", "2026-11-20T10:00:05Z", { seq: 3 }), msg("c", "2026-11-20T10:00:03Z", { seq: 4 })], false);
    expect(out.map((m) => m.id)).toEqual(["a", "b", "c"]);
  });
  it("a full read is the truth: a deleted message becomes deleted; a message still sending stays, after the server's", () => {
    const local: ChatMessage = { id: "x", profile_id: "me", name: "Me", body: "hi", created_at: "2026-11-20T09:00:00Z", deleted: false, local: "sending" };
    const out = mergeMessages([msg("a", "2026-11-20T10:00:00Z"), local], [msg("a", "2026-11-20T10:00:00Z", { body: "", deleted: true })], true);
    expect(out).toEqual([expect.objectContaining({ id: "a", deleted: true }), expect.objectContaining({ id: "x", local: "sending" })]);
  });
  it("the highest number on screen: where the next read starts and what may be marked read; never a message still sending", () => {
    expect(highestSeq([msg("a", "2026-11-20T10:00:30Z", { seq: 7 }), msg("b", "2026-11-20T10:00:10Z", { seq: 9 })])).toBe(9);
    expect(highestSeq([{ id: "x", profile_id: "me", name: null, body: "", created_at: "2026-11-20T11:00:00Z", deleted: false, local: "sending" }])).toBeNull();
    expect(highestSeq(undefined)).toBeNull();
  });
  it("full read when opening and every 60 s; in between, everything after the highest number", async () => {
    const rpc = jest.fn(async () => ({ data: [msg("a", "2026-11-20T10:00:30Z", { seq: 12 })], error: null }));
    const first = await readChat("m1", undefined, 1_000_000, rpc);
    expect(rpc).toHaveBeenLastCalledWith("conversation_messages", { p_match: "m1", p_after_seq: null, p_before_seq: null, p_limit: PAGE });
    await readChat("m1", first, 1_000_000 + 4_000, rpc);
    expect(rpc).toHaveBeenLastCalledWith("conversation_messages", { p_match: "m1", p_after_seq: 12, p_before_seq: null, p_limit: PAGE });
    await readChat("m1", first, 1_000_000 + FULL_RELOAD_MS, rpc);
    expect(rpc).toHaveBeenLastCalledWith("conversation_messages", { p_match: "m1", p_after_seq: null, p_before_seq: null, p_limit: PAGE });
  });
  it("full pages are followed without a gap (older pages on a full read, newer pages on an incremental one)", async () => {
    const page = (from: number) => Array.from({ length: PAGE }, (_, i) => msg(`m${from + i}`, "2026-11-20T10:00:00Z", { seq: from + i }));
    const rpc = jest.fn(async (_f: string, a: Record<string, unknown>) => ({ data: a.p_before_seq == null && a.p_after_seq == null ? page(201) : a.p_before_seq === 201 ? page(1).slice(1) : [], error: null }));
    const full = await readChat("m1", undefined, 1, rpc as never);
    expect(rpc).toHaveBeenCalledWith("conversation_messages", { p_match: "m1", p_after_seq: null, p_before_seq: 201, p_limit: PAGE });
    expect(full.messages).toHaveLength(PAGE * 2 - 1);
    expect(full.messages[0].seq).toBe(2);
    expect(highestSeq(full.messages)).toBe(400);
    const inc = jest.fn(async (_f: string, a: Record<string, unknown>) => ({ data: a.p_after_seq === 400 ? page(401) : a.p_after_seq === 600 ? [msg("z", "2026-11-20T10:00:00Z", { seq: 601 })] : [], error: null }));
    const next = await readChat("m1", full, 2, inc as never);
    expect(inc).toHaveBeenCalledWith("conversation_messages", { p_match: "m1", p_after_seq: 600, p_before_seq: null, p_limit: PAGE });
    expect(highestSeq(next.messages)).toBe(601);
  });
  it("my message just sent (no number yet) is kept: the next read adds the newest page instead of replacing", async () => {
    const mine: ChatMessage = { id: "x", profile_id: "me", name: "Me", body: "hi", created_at: "2026-11-20T10:00:00Z", deleted: false };
    const rpc = jest.fn(async () => ({ data: [], error: null }));
    const next = await readChat("m1", { messages: [mine], fullAt: 1_000 }, 2_000, rpc as never);
    expect(rpc).toHaveBeenLastCalledWith("conversation_messages", { p_match: "m1", p_after_seq: null, p_before_seq: null, p_limit: PAGE });
    expect(next.messages.map((m) => m.id)).toEqual(["x"]);
  });
  it("an answer without numbers is refused (never a guessed cursor)", async () => {
    const rpc = jest.fn(async () => ({ data: [{ id: "a", body: "x" }], error: null }));
    await expect(readChat("m1", undefined, 1, rpc as never)).rejects.toThrow(/unexpected/);
  });
});

describe("sending: one message, whatever happens to the answer", () => {
  it("message ids are UUID v4, different each time", () => {
    const a = newMessageId(), b = newMessageId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });
  it("the phone's id is sent; a retry whose first attempt did arrive hits the primary key and counts as sent", async () => {
    const insert = jest.fn(async () => ({ error: { code: "23505", message: "duplicate key value violates unique constraint \"match_messages_pkey\"" } }));
    await expect(sendMessage(qc(), "m1", "me", { id: "id-1", body: "hi" }, insert)).resolves.toEqual({ kind: "sent" });
    expect(insert).toHaveBeenCalledWith({ id: "id-1", match_id: "m1", profile_id: "me", body: "hi" });
  });
  it("no connection: failed, may be retried with the same id", async () => {
    const out = await sendMessage(qc(), "m1", "me", { id: "id-2", body: "hi" }, async () => { throw new TypeError("Network request failed"); });
    expect(out).toMatchObject({ kind: "failed", retry: true });
  });
  it.each([
    [{ code: "P0001", message: "slow_down" }, "You're sending messages quickly. Wait a moment."],
    [{ code: "P0001", message: "match_cancelled" }, "This game was cancelled."],
    [{ code: "42501", message: "new row violates row-level security policy for table \"match_messages\"" }, "You're no longer in this game."],
  ])("refused %o: explained, not retried", async (error, sentence) => {
    const out = await sendMessage(qc(), "m1", "me", { id: `r-${sentence.length}`, body: "hi" }, async () => ({ error }));
    expect(out).toMatchObject({ kind: "failed", retry: false, failure: { message: sentence } });
    expect(sendFailure(error).message).toBe(sentence);
  });
});

describe("who may write, and when", () => {
  it.each([
    [{ member: false, cancelled: false, finished: false }, true, false, "You're no longer in this game."],
    [{ member: true, cancelled: true, finished: false }, true, false, "This game was cancelled."],
    [{ member: true, cancelled: false, finished: true }, true, false, "This game has been played. The conversation is read-only."],
    [{ member: true, cancelled: false, finished: false }, false, false, "You're offline"],
    [{ member: true, cancelled: false, finished: false }, true, true, null],
  ])("%o online=%s", (g, online, canSend, reason) => {
    expect(composerState(g, online)).toMatchObject({ canSend, reason });
  });
  it("day separators and runs", () => {
    const now = new Date("2026-11-21T12:00:00Z");
    const rows = chatRows([
      msg("a", "2026-11-20T08:00:00Z"), msg("b", "2026-11-21T08:00:00Z"), msg("c", "2026-11-21T08:01:00Z"), msg("d", "2026-11-21T08:02:00Z", { profile_id: "me" }),
    ], "Asia/Beirut", now);
    expect(rows.map((r) => (r.kind === "day" ? r.label : `${r.key}${r.first ? "^" : ""}${r.last ? "$" : ""}`))).toEqual(["Yesterday", "a^$", "Today", "b^", "c$", "d^$"]);
    expect(dayLabel("2026-11-18T08:00:00Z", "Asia/Beirut", now)).toBe("Wed 18 Nov");
  });
});

// ---- the screen ----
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

describe("chat screen", () => {
  beforeEach(() => jest.clearAllMocks());

  it("the organiser alone: told that others see the messages after they join; can still write (A17, 28 Nov)", async () => {
    await show({ ...game, joined: 0 }, []);
    expect(await screen.findByText("You're the only player here. Other players can see messages after they join.")).toBeTruthy();
    await show({ ...game, joined: 0 }, [msg("b", "2026-11-20T10:01:00Z", { profile_id: "me", name: "Emma", body: "Court booked for 18:00" })]);
    expect(await screen.findByTestId("chat-alone")).toBeTruthy();
  });
  it("with another player in: no such hint", async () => {
    await show(game, [msg("b", "2026-11-20T10:01:00Z", { profile_id: "me", name: "Emma", body: "Hi" })]);
    expect(await screen.findByText("Hi")).toBeTruthy();
    expect(screen.queryByTestId("chat-alone")).toBeNull();
  });

  it("members see the messages, with names on others' runs and a composer", async () => {
    await show(game, [msg("a", "2026-11-20T10:00:00Z", { body: "Running 5 minutes late" }), msg("b", "2026-11-20T10:01:00Z", { profile_id: "me", name: "Emma", body: "No problem" })]);
    expect(await screen.findByText("Running 5 minutes late")).toBeTruthy();
    expect(screen.getByText("Nour")).toBeTruthy();
    expect(screen.queryByText("Emma")).toBeNull(); // own messages carry no name
    expect(screen.getByLabelText("Message the group")).toBeTruthy();
  });

  it("an empty chat says so", async () => {
    await show(game, []);
    expect(await screen.findByText("No messages yet")).toBeTruthy();
  });

  it("sending: the message appears at once and goes to the server with its own id", async () => {
    const insert = jest.fn(async () => ({ error: null }));
    (supabase.from as jest.Mock).mockReturnValue({ insert });
    await show(game, []);
    await fireEvent.changeText(await screen.findByLabelText("Message the group"), "See you at 6");
    await fireEvent.press(screen.getByTestId("chat-send"));
    expect(await screen.findByText("See you at 6")).toBeTruthy();
    await waitFor(() => expect(insert).toHaveBeenCalledTimes(1));
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ match_id: "m1", profile_id: "me", body: "See you at 6", id: expect.stringMatching(/^[0-9a-f-]{36}$/) }));
  });

  it("a refused message is taken back into the composer with the reason", async () => {
    (supabase.from as jest.Mock).mockReturnValue({ insert: jest.fn(async () => ({ error: { code: "P0001", message: "slow_down" } })) });
    await show(game, []);
    await fireEvent.changeText(await screen.findByLabelText("Message the group"), "one more");
    await fireEvent.press(screen.getByTestId("chat-send"));
    expect(await screen.findByText("You're sending messages quickly. Wait a moment.")).toBeTruthy();
    expect(screen.getByLabelText("Message the group").props.value).toBe("one more");
  });

  it("not in the game: no chat, no composer", async () => {
    await show({ ...game, i_organize: false, my_status: "pending" }, []);
    expect(await screen.findByText("You're no longer in this game.")).toBeTruthy();
    expect(screen.queryByLabelText("Message the group")).toBeNull();
  });

  it("cancelled: read-only, and the player may delete the conversation for themselves", async () => {
    await show({ ...game, status: "cancelled" }, [msg("a", "2026-11-20T10:00:00Z")]);
    expect(await screen.findByText("This game was cancelled.")).toBeTruthy();
    expect(screen.queryByLabelText("Message the group")).toBeNull();
    expect(screen.getByText("Delete conversation")).toBeTruthy();
  });

  it("long press: only my own messages can be deleted", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show(game, [msg("a", "2026-11-20T10:00:00Z"), msg("b", "2026-11-20T10:01:00Z", { profile_id: "me" })]);
    await fireEvent(await screen.findByTestId("msg-a"), "longPress");
    expect(alert).not.toHaveBeenCalled();
    await fireEvent(screen.getByTestId("msg-b"), "longPress");
    expect(alert).toHaveBeenCalledWith("Delete this message?", expect.any(String), expect.any(Array));
    alert.mockRestore();
  });

  it("with 0074: long press on another player's message offers Report and Block", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show(game, [msg("a", "2026-11-20T10:00:00Z")], true);
    await waitFor(async () => {
      await fireEvent(screen.getByTestId("msg-a"), "longPress");
      expect(alert).toHaveBeenCalledWith("Nour", undefined, expect.arrayContaining([expect.objectContaining({ text: "Report message" }), expect.objectContaining({ text: "Block Nour" })]));
    });
    alert.mockRestore();
  });

  it("before the app knows 0074 is there, a rules refusal still shows the rules (chat never sticks)", async () => {
    (supabase.from as jest.Mock).mockReturnValue({ insert: jest.fn(async () => ({ error: { code: "P0001", message: "rules_not_accepted" } })) });
    await show(game, []);
    await fireEvent.changeText(await screen.findByLabelText("Message the group"), "Hello");
    await fireEvent.press(screen.getByTestId("chat-send"));
    expect(await screen.findByText(/Keep it about sports/)).toBeTruthy();
    expect(screen.getByLabelText("Message the group").props.value).toBe("Hello");
  });

  it("a deleted message reads “Message deleted”", async () => {
    await show(game, [msg("a", "2026-11-20T10:00:00Z", { body: "", deleted: true })]);
    expect(await screen.findByText("Message deleted")).toBeTruthy();
  });
});

describe("chat accessibility: actions that touch reaches by long press (release pass, 1 Dec)", () => {
  beforeEach(() => jest.clearAllMocks());
  const action = (el: { props: Record<string, unknown> }) => el.props.accessibilityActions as { name: string; label: string }[] | undefined;

  it("my message: a named 'Delete message' action that opens the same confirmation", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show(game, [msg("b", "2026-11-20T10:01:00Z", { profile_id: "me" })]);
    const bubble = await screen.findByTestId("msg-b");
    expect(action(bubble)).toEqual([{ name: "delete", label: "Delete message" }]);
    expect(bubble.props.accessibilityHint).toBe("Opens: Delete message");
    expect(bubble.props.accessibilityRole).toBe("button");   // a tap opens the same choices (A17, 2 Dec)
    await fireEvent(bubble, "accessibilityAction", { nativeEvent: { actionName: "delete" } });
    expect(alert).toHaveBeenCalledWith("Delete this message?", expect.any(String), expect.any(Array));
    alert.mockRestore();
  });

  it("another player's message, with reporting available: 'Report or block' opens Report and Block", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show(game, [msg("a", "2026-11-20T10:00:00Z")], true);
    await waitFor(() => expect(action(screen.getByTestId("msg-a"))).toEqual([{ name: "reportOrBlock", label: "Report or block" }]));
    await fireEvent(screen.getByTestId("msg-a"), "accessibilityAction", { nativeEvent: { actionName: "reportOrBlock" } });
    expect(alert).toHaveBeenCalledWith("Nour", undefined, expect.arrayContaining([expect.objectContaining({ text: "Report message" }), expect.objectContaining({ text: "Block Nour" })]));
    alert.mockRestore();
  });

  it("custom actions only: no standard action name (longpress is Android-only), and another action name does nothing", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show(game, [msg("b", "2026-11-20T10:01:00Z", { profile_id: "me" })]);
    const bubble = await screen.findByTestId("msg-b");
    const standard = ["activate", "longpress", "increment", "decrement", "expand", "collapse", "magicTap", "escape"];
    for (const a of action(bubble) ?? []) expect(standard).not.toContain(a.name);
    await fireEvent(bubble, "accessibilityAction", { nativeEvent: { actionName: "longpress" } });
    await fireEvent(bubble, "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    expect(alert).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it("no action where a long press does nothing: another player's message before reporting exists, a deleted message", async () => {
    await show(game, [msg("a", "2026-11-20T10:00:00Z"), msg("d", "2026-11-20T10:02:00Z", { profile_id: "me", body: "", deleted: true })]);
    expect(action(await screen.findByTestId("msg-a"))).toBeUndefined();
    expect(action(screen.getByTestId("msg-d"))).toBeUndefined();
    expect(screen.getByTestId("msg-a").props.accessibilityRole).toBeUndefined();
  });

  it("a message that failed to send is a button that sends it again", async () => {
    (supabase.from as jest.Mock).mockReturnValue({ insert: jest.fn(async () => { throw new TypeError("Network request failed"); }) });
    await show(game, []);
    await fireEvent.changeText(await screen.findByLabelText("Message the group"), "Running late");
    await fireEvent.press(screen.getByTestId("chat-send"));
    expect(await screen.findByText("Couldn't confirm it was sent. Tap to retry.")).toBeTruthy();
    expect(screen.queryByText(/Not sent/)).toBeNull();   // no answer: it may have arrived (2 Dec)
    const bubble = screen.getByLabelText(/^You, .*: Running late\. Couldn't confirm it was sent. Tap to retry.$/);
    expect(bubble.props.accessibilityRole).toBe("button");
    expect(bubble.props.accessibilityHint).toBe("Sends it again");
    expect(action(bubble)).toBeUndefined();
  });
});

describe("A17 acceptance (2 Dec): message actions, placeholders, a removed player", () => {
  beforeEach(() => jest.clearAllMocks());
  const { StyleSheet } = jest.requireActual("react-native");
  const { router } = jest.requireMock("expo-router");

  it("5: a tap on another player's message opens Report and Block; nothing is reported or blocked by the tap itself", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show(game, [msg("a", "2026-11-20T10:00:00Z", { body: "ok" })], true);
    await waitFor(() => expect(screen.getByTestId("msg-a").props.accessibilityRole).toBe("button"));
    await fireEvent.press(screen.getByTestId("msg-a"));
    expect(alert).toHaveBeenCalledWith("Nour", undefined, expect.arrayContaining([expect.objectContaining({ text: "Report message" }), expect.objectContaining({ text: "Block Nour" })]));
    expect(supabase.rpc).not.toHaveBeenCalledWith(expect.stringMatching(/report|block/), expect.anything());
    alert.mockRestore();
  });
  it("5: a tap on my own message asks before deleting; nothing is deleted by the tap", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    await show(game, [msg("b", "2026-11-20T10:01:00Z", { profile_id: "me", body: "ok" })]);
    await fireEvent.press(await screen.findByTestId("msg-b"));
    expect(alert).toHaveBeenCalledWith("Delete this message?", expect.any(String), expect.any(Array));
    expect(supabase.rpc).not.toHaveBeenCalledWith(expect.stringMatching(/delete/), expect.anything());
    alert.mockRestore();
  });
  it("5: even a one-word message is a comfortable target (48 dp row with its padding)", async () => {
    await show(game, [msg("a", "2026-11-20T10:00:00Z", { body: "ok" })], true);
    const s = StyleSheet.flatten((await screen.findByTestId("msg-a")).props.style);
    expect(s.minHeight).toBeGreaterThanOrEqual(44);
    expect(s.minWidth).toBeGreaterThanOrEqual(64);
  });
  it("6: placeholders are in the regular face (no synthetic italic, which Android clips) and are never the hidden text", async () => {
    await show(game, [
      msg("d", "2026-11-20T10:00:00Z", { body: "", deleted: true }),
      msg("x", "2026-11-20T10:01:00Z", { body: "secret words", blocked: true } as Partial<ServerMessage>),
    ]);
    for (const text of ["Message deleted", "Message from a player you blocked"]) {
      const el = await screen.findByText(text);
      expect(StyleSheet.flatten(el.props.style).fontStyle).not.toBe("italic");
      expect(el.props.numberOfLines).toBeUndefined();                          // wraps, never cut to "Message…"
    }
    expect(screen.queryByText("secret words")).toBeNull();
  });
  it("4: a player who is no longer in the game gets no messages and a way back to the game", async () => {
    await show({ ...game, i_organize: false, my_status: "declined" }, [msg("a", "2026-11-20T10:00:00Z", { body: "members only" })]);
    expect(await screen.findByText("You're no longer in this game.")).toBeTruthy();
    expect(screen.queryByText("members only")).toBeNull();
    expect(screen.queryByLabelText("Message the group")).toBeNull();
    await fireEvent.press(screen.getByText("Open the game"));
    expect(router.replace).toHaveBeenCalledWith({ pathname: "/game/[id]", params: { id: "m1" } });
  });
});

/**
 * Review 6 Dec (blocker): the chat reads up to the highest message number actually ON SCREEN, never the highest
 * downloaded. A player reading older messages has not seen the new one the "New messages" pill announces.
 */
describe("read-through follows what is on screen", () => {
  const two = [msg("a", "2026-11-20T10:00:00Z", { seq: 1, body: "older" }), msg("b", "2026-11-20T10:05:00Z", { seq: 2, body: "newest" })];
  const rowOf = (m: ServerMessage) => ({ item: { kind: "msg", key: m.id, m }, isViewable: true });
  const marks = () => (supabase.rpc as jest.Mock).mock.calls.filter((c) => c[0] === "mark_conversation_read").map((c) => c[1].p_upto_seq);
  const view = async (...ms: ServerMessage[]) => {
    await act(async () => { screen.getByTestId("chat-list").props.onViewableItemsChanged({ viewableItems: ms.map(rowOf), changed: [] }); });
    await act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });
  };
  beforeEach(() => { jest.clearAllMocks(); mockUser.id = "me"; });

  it("the numbers of the rows on screen; a message still sending and day headers never count", () => {
    expect(maxViewedSeq([rowOf(two[0]), rowOf(two[1])])).toBe(2);
    expect(maxViewedSeq([{ item: { kind: "day", key: "d" }, isViewable: true }])).toBeNull();
    expect(maxViewedSeq([{ item: { kind: "msg", m: { ...two[1], seq: undefined, local: "sending" } }, isViewable: true }])).toBeNull();
    expect(maxViewedSeq([{ ...rowOf(two[1]), isViewable: false }])).toBeNull();
  });
  it("downloaded but nothing on screen yet: nothing is marked", async () => {
    await show(game, two);
    expect(await screen.findByText("newest")).toBeTruthy();
    await act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });
    expect(marks()).toEqual([]);
  });
  it("reading older messages while a newer one is loaded: marked up to the older one only; up to the newest once it is on screen (pill or scroll)", async () => {
    await show(game, two);
    await screen.findByText("newest");
    await view(two[0]);
    await waitFor(() => expect(marks()).toEqual([1]));
    await view(two[1]);   // the pill scrolls to the end, or the player scrolls down
    await waitFor(() => expect(marks()).toEqual([1, 2]));
  });
  it("scrolling back up never lowers what was read", async () => {
    await show(game, two);
    await screen.findByText("newest");
    await view(two[1]);
    await waitFor(() => expect(marks()).toEqual([2]));
    await view(two[0]);
    await act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });
    expect(marks().every((n) => n === 2)).toBe(true);
  });
  it("in the background: a message that comes on screen is not marked while away", async () => {
    const listeners: ((s: string) => void)[] = [];
    // react-native's jest setup already makes this a mock: keep its own implementation to put back
    const add = AppState.addEventListener as unknown as jest.Mock;
    const original = add.getMockImplementation();
    add.mockImplementation((_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: () => {} }; });
    try {
      await show(game, two);
      await screen.findByText("newest");
      await act(async () => { listeners.forEach((f) => f("background")); });
      await view(two[1]);
      expect(marks()).toEqual([]);
    } finally { if (original) add.mockImplementation(original); else add.mockImplementation(() => ({ remove: () => {} })); }
  });
  it("another account on this screen starts from nothing: the previous account's view never marks for it", async () => {
    const q = await show(game, two);
    await screen.findByText("newest");
    await view(two[1]);
    await waitFor(() => expect(marks()).toEqual([2]));
    (supabase.rpc as jest.Mock).mockClear();
    mockUser.id = "karim";
    q.setQueryData(gameKeys.detail("m1"), { ...game }, { updatedAt: Date.now() + 864e5 });
    await act(async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)); });
    expect(marks()).toEqual([]);
  });
  it("removed while the chat is open: the messages leave the phone, and nothing more is marked", async () => {
    const player = { ...game, i_organize: false, organizer_id: "nour", my_status: "accepted" as const };
    const q = await show(player, two);
    await screen.findByText("newest");
    (supabase.rpc as jest.Mock).mockClear();
    live.d = { ...player, my_status: null };   // removed by the organiser: no longer a player (the next game read says so)
    await act(async () => { q.setQueryData(gameKeys.detail("m1"), live.d, { updatedAt: Date.now() + 864e5 }); });
    expect(await screen.findByText("Chat is for the players in this game")).toBeTruthy();
    expect(screen.queryByText("newest")).toBeNull();
    await waitFor(() => expect(q.getQueryData(chatKey("m1"))).toBeUndefined());
    expect(marks()).toEqual([]);
  });
});
