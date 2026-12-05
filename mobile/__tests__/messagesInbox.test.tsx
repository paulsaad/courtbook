/**
 * Messages inbox, after Main (#199): every game conversation the player can open, exactly as the server lists them
 * (my_conversations: membership, order and unread decided there; keyset pages); no message text; a tap opens the chat
 * (which still checks access). ChatGPT's #281 review: no reconstruction from my_agenda, no 200-row limit, no cap.
 */
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a), navigate: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/messages" }));
const mockState = { pages: [] as unknown[][], fail: false, failMore: false, counts: { notices: 0, messages: 0 } };
const mockRpc = jest.fn(async (fn: string, a?: { p_cursor?: { i: number } | null; p_limit?: number }) => {
  if (fn === "unread_notice_counts") return { data: mockState.counts, error: null };
  if (fn === "my_conversations") {
    const i = a?.p_cursor ? a.p_cursor.i : 0;
    if (mockState.fail || (i > 0 && mockState.failMore)) return { data: null, error: { message: "network" } };
    return { data: mockState.pages[i] ?? [], error: null };
  }
  return { data: null, error: null };
});
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => (mockRpc as (...x: unknown[]) => unknown)(...a), from: jest.fn() } }));
const mockSignedIn = { v: true };
jest.mock("../lib/session", () => ({ useSession: () => (mockSignedIn.v ? { status: "signed-in", session: { user: { id: "me" } } } : { status: "signed-out" }) }));
jest.mock("../lib/sportNames", () => ({ useSportName: () => (c: string) => c }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Messages, { conversation } from "../app/messages";
import { nextCursor, PAGE_SIZE, type ConversationRow } from "../lib/conversations";
import { unreadKey } from "../lib/activity";

const NOW = new Date("2026-12-06T10:00:00Z");
const row = (id: string, o: Partial<ConversationRow> = {}, page = 0): ConversationRow => ({
  match_id: id, sport: "padel", sport_name: "Padel", start_at: "2026-12-07T16:00:00Z", end_at: null, club_name: "Batroun Club",
  timezone: "Asia/Beirut", status: "open", role: "accepted", last_message_at: null, unread: false, cursor: { i: page + 1 }, ...o,
});
const flush = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });
let qc: QueryClient;
async function show() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><QueryClientProvider client={qc}><Messages /></QueryClientProvider></SafeAreaProvider>);
  await flush();
}
beforeEach(() => { mockPush.mockClear(); mockRpc.mockClear(); mockSignedIn.v = true; Object.assign(mockState, { pages: [], fail: false, failMore: false, counts: { notices: 0, messages: 0 } }); });
afterEach(() => qc?.clear());

it("a row: the server's sport name, 'game', time, club; past and cancelled say so; unread only when the server says", () => {
  expect(conversation(row("a", { unread: true }), NOW)).toMatchObject({ id: "a", title: "Padel game", club: "Batroun Club", unread: true, past: false });
  expect(conversation(row("b", { start_at: "2026-12-01T16:00:00Z", status: "cancelled" }), NOW)).toMatchObject({ past: true, cancelled: true, unread: false });
  expect(conversation(row("c", { sport_name: null, sport: "tennis" }), NOW, () => "Tennis").title).toBe("Tennis game");
});

it("pages: the next one starts after the last row of a full page; a short page is the end", () => {
  expect(nextCursor(Array.from({ length: PAGE_SIZE }, (_, i) => row(`g${i}`, { cursor: { i: 9 } })))).toEqual({ i: 9 });
  expect(nextCursor([row("a")])).toBeUndefined();
});

it("the list in the server's order; an unread conversation is marked; a tap opens its chat", async () => {
  mockState.pages = [[row("soon", { unread: true }), row("later"), row("past", { start_at: "2026-11-01T16:00:00Z" })]];
  await show();
  expect(mockRpc).toHaveBeenCalledWith("my_conversations", { p_cursor: null, p_limit: PAGE_SIZE });
  expect(screen.getByTestId("conversation-new-soon")).toHaveTextContent("New messages");
  expect(screen.queryByTestId("conversation-new-later")).toBeNull();
  await fireEvent.press(screen.getByTestId("conversation-soon"));
  expect(mockPush).toHaveBeenCalledWith({ pathname: "/chat/[id]", params: { id: "soon" } });
});

it("more than one page: scrolling to the end loads the next page (no total limit)", async () => {
  mockState.pages = [Array.from({ length: PAGE_SIZE }, (_, i) => row(`a${i}`, {}, 0)), [row("older", { unread: true }, 1)]];
  await show();
  expect(screen.queryByTestId("conversation-older")).toBeNull();
  await act(async () => { fireEvent(screen.getByTestId("messages-list"), "onEndReached"); });
  await flush();
  expect(mockRpc).toHaveBeenCalledWith("my_conversations", { p_cursor: { i: 1 }, p_limit: PAGE_SIZE });
  const data = screen.getByTestId("messages-list").props.data as { id: string; unread: boolean }[];   // the list renders lazily
  expect(data).toHaveLength(PAGE_SIZE + 1);
  expect(data.at(-1)).toMatchObject({ id: "older", unread: true });
});

it("the next page fails: says so with Try again; the rows already shown stay", async () => {
  mockState.pages = [Array.from({ length: PAGE_SIZE }, (_, i) => row(`a${i}`, {}, 0)), [row("older", {}, 1)]];
  mockState.failMore = true;
  await show();
  await act(async () => { fireEvent(screen.getByTestId("messages-list"), "onEndReached"); });
  await flush();
  expect(screen.getByTestId("messages-more-failed")).toBeTruthy();
  expect(screen.getByTestId("conversation-a0")).toBeTruthy();
  mockState.failMore = false;
  await fireEvent.press(screen.getByTestId("messages-more-retry"));
  await flush();
  expect((screen.getByTestId("messages-list").props.data as { id: string }[]).at(-1)!.id).toBe("older");
});

it("first read fails: an error with Try again, never an empty or all-read list", async () => {
  mockState.fail = true;
  await show();
  expect(screen.queryByText("No conversations yet")).toBeNull();
  expect(screen.queryByTestId("messages-list")).toBeNull();
});

it("a later refresh fails: the last good list and its markers stay, with a note and Try again", async () => {
  mockState.pages = [[row("g1", { unread: true })]];
  await show();
  mockState.fail = true;
  await act(async () => { await qc.refetchQueries({ queryKey: ["conversations"] }).catch(() => {}); });
  await flush();
  expect(screen.getByTestId("messages-stale")).toHaveTextContent(/Showing the last update/);
  expect(screen.getByTestId("conversation-new-g1")).toBeTruthy();
  mockState.fail = false;
  await fireEvent.press(screen.getByTestId("messages-retry"));
  await flush();
  expect(screen.queryByTestId("messages-stale")).toBeNull();
});

it("membership or read state changed on another device: the counts change, the list is read again", async () => {
  mockState.pages = [[row("g1")]];
  await show();
  const before = mockRpc.mock.calls.filter((c) => c[0] === "my_conversations").length;
  mockState.pages = [[row("g2", { unread: true }), row("g1")]];   // accepted into g2 elsewhere, and a message there
  mockState.counts = { notices: 1, messages: 1 };
  await act(async () => { await qc.invalidateQueries({ queryKey: unreadKey }); });
  await flush();
  expect(mockRpc.mock.calls.filter((c) => c[0] === "my_conversations").length).toBeGreaterThan(before);
  expect(screen.getByTestId("conversation-new-g2")).toBeTruthy();
});

it("no conversations: says how to get one", async () => {
  await show();
  expect(screen.getByText("No conversations yet")).toBeTruthy();
});

it("signed out: asks to sign in, reads nothing", async () => {
  mockSignedIn.v = false;
  await show();
  expect(screen.getByText("Your messages")).toBeTruthy();
  expect(mockRpc).not.toHaveBeenCalled();
});
