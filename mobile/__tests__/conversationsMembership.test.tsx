/**
 * Review 5 Dec (#281, should-fix 2 and 3): the Messages badge and inbox follow membership changes made on another
 * device without a restart, never drop a conversation my_agenda cut off at its 200-row limit, and never show an unknown
 * unread state as a confirmed zero.
 */
const mockState = { bell: 0, chats: [] as { match_id: string }[], agenda: [] as unknown[], detail: {} as Record<string, unknown>, chatsFail: false };
const mockFrom = jest.fn(() => ({ select: (_c: string, o?: { head?: boolean }) => (o?.head
  ? { is: () => ({ neq: async () => ({ count: mockState.bell, error: null }) }) }
  : { eq: () => ({ is: async () => (mockState.chatsFail ? { data: null, error: { message: "network" } } : { data: mockState.chats, error: null }) }) }) }));
const mockRpc = jest.fn(async (fn: string, args?: { p_match?: string }) => {
  if (fn === "my_agenda") return { data: mockState.agenda, error: null };
  if (fn === "match_detail") { const d = mockState.detail[args!.p_match!]; return d === "pending" ? new Promise(() => {}) : { data: d ? [d] : [], error: null }; }
  return { data: [], error: null };
});
jest.mock("../lib/supabase", () => ({ supabase: { from: (...a: unknown[]) => (mockFrom as (...x: unknown[]) => unknown)(...a), rpc: (...a: unknown[]) => (mockRpc as (...x: unknown[]) => unknown)(...a) } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), navigate: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/", useFocusEffect: () => {} }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "amira" } } }) }));
jest.mock("../lib/sportNames", () => ({ useSportName: () => (c: string) => (c === "padel" ? "Padel" : c) }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { HomeHeaderIcons } from "../components/ActivityBell";
import Messages, { conversations } from "../app/messages";
import { unreadChatsKey, unreadKey } from "../lib/activity";
import { AGENDA_LIMIT, canChat, unreadStateOf } from "../lib/conversations";
import { agendaKey } from "../lib/bookings";
import fs from "node:fs";
import path from "node:path";

const game = (id: string, role: string, o: Record<string, unknown> = {}) => ({ kind: "match", id, start_at: "2026-12-07T16:00:00Z", end_at: null, club_name: "Club", club_slug: "c", timezone: "Asia/Beirut", title: "Padel match", status: "open", role, ...o });
const booking = (i: number) => ({ kind: "booking", id: `b${i}`, start_at: "2026-12-07T10:00:00Z", end_at: null, club_name: "Club", club_slug: "c", timezone: "Asia/Beirut", title: "Court 1", status: "confirmed", role: "player" });
const detail = (id: string, o: Record<string, unknown> = {}) => ({ match_id: id, club_id: "c", club_name: "Old Club", club_slug: "o", club_timezone: "Asia/Beirut", town: null, sport: "padel", start_at: "2026-01-10T16:00:00Z", end_at: null, status: "open", i_organize: false, my_status: "accepted", hidden: false, ...o });
const wrap = (qc: QueryClient, el: React.ReactElement) => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 360, height: 800 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><QueryClientProvider client={qc}>{el}</QueryClientProvider></SafeAreaProvider>;
const flush = () => act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); });

beforeEach(() => { mockFrom.mockClear(); mockRpc.mockClear(); Object.assign(mockState, { bell: 0, chats: [], agenda: [], detail: {}, chatsFail: false }); });

describe("membership changed on another device", () => {
  it("accepted elsewhere: the new conversation's notice arrives, the agenda is read again, the badge counts it", async () => {
    mockState.agenda = [game("g1", "accepted")];
    mockState.chats = [{ match_id: "g1" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const r = await render(wrap(qc, <HomeHeaderIcons />));
    await flush();
    expect(screen.getByTestId("home-messages-badge")).toHaveTextContent("1");
    // another device: accepted into g2 (agenda changes), and someone writes there (a chat notice for g2)
    mockState.agenda = [game("g1", "accepted"), game("g2", "accepted")];
    mockState.chats = [{ match_id: "g1" }, { match_id: "g2" }];
    const agendaCalls = mockRpc.mock.calls.filter((c) => c[0] === "my_agenda").length;
    await act(async () => { await qc.invalidateQueries({ queryKey: unreadChatsKey }); });
    await flush();
    expect(mockRpc.mock.calls.filter((c) => c[0] === "my_agenda").length).toBeGreaterThan(agendaCalls);
    expect(screen.getByTestId("home-messages-badge")).toHaveTextContent("2");
    await r.unmount(); qc.clear();
  });
  it("removed or cancelled elsewhere: the bell's notice changes, the agenda is read again, the conversation leaves the count", async () => {
    mockState.agenda = [game("g1", "accepted"), game("g2", "accepted")];
    mockState.chats = [{ match_id: "g1" }, { match_id: "g2" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const r = await render(wrap(qc, <HomeHeaderIcons />));
    await flush();
    expect(screen.getByTestId("home-messages-badge")).toHaveTextContent("2");
    mockState.agenda = [game("g1", "accepted")];   // removed from g2 (player_removed notice → the bell)
    mockState.bell = 1;
    await act(async () => { await qc.invalidateQueries({ queryKey: unreadKey }); });
    await flush();
    expect(screen.getByTestId("home-messages-badge")).toHaveTextContent("1");
    await r.unmount(); qc.clear();
  });
  it("the agenda behind Messages is live: re-read every 60 s and on every return while shown (source check)", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "lib", "bookings.ts"), "utf8");
    expect(src).toMatch(/live \? \{ refetchInterval: 60_000, refetchOnWindowFocus: "always"/);
    const conv = fs.readFileSync(path.join(__dirname, "..", "lib", "conversations.ts"), "utf8");
    expect(conv).toMatch(/useAgenda\(signedIn, \{ live: true \}\)/);
  });
});

describe("my_agenda's 200-row limit", () => {
  const full = (games: unknown[]) => [...games, ...Array.from({ length: AGENDA_LIMIT - games.length }, (_, i) => booking(i))];
  it("below the limit the agenda is complete: a game not in it is not a conversation (no extra reads)", async () => {
    mockState.agenda = [game("g1", "accepted")];
    mockState.chats = [{ match_id: "g1" }, { match_id: "gone" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const r = await render(wrap(qc, <HomeHeaderIcons />));
    await flush();
    expect(screen.getByTestId("home-messages-badge")).toHaveTextContent("1");
    expect(mockRpc.mock.calls.some((c) => c[0] === "match_detail")).toBe(false);
    await r.unmount(); qc.clear();
  });
  it("at the limit, an unread conversation cut off is checked with the game's own read, counted and listed", async () => {
    mockState.agenda = full([game("g1", "accepted")]);
    mockState.chats = [{ match_id: "g1" }, { match_id: "old" }, { match_id: "left" }];
    mockState.detail = { old: detail("old"), left: detail("left", { my_status: "removed" }) };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const r = await render(wrap(qc, <HomeHeaderIcons />));
    await flush();
    expect(screen.getByTestId("home-messages-badge")).toHaveTextContent("2");   // g1 + old; not the one left
    await r.unmount();
    await render(wrap(qc, <Messages />));
    await flush();
    expect(screen.getByTestId("conversation-old")).toBeTruthy();
    expect(screen.getByTestId("conversation-new-old")).toBeTruthy();
    expect(screen.queryByTestId("conversation-left")).toBeNull();
    qc.clear();
  });
  it("at the limit, while that check has not answered: no number (unknown is not zero)", async () => {
    mockState.agenda = full([game("g1", "accepted")]);
    mockState.chats = [{ match_id: "g1" }, { match_id: "old" }];
    mockState.detail = { old: "pending" };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const r = await render(wrap(qc, <HomeHeaderIcons />));
    await flush();
    expect(screen.queryByTestId("home-messages-badge")).toBeNull();
    expect(screen.getByLabelText("Messages")).toBeTruthy();   // no count claimed
    await r.unmount(); qc.clear();
  });
  it("who can chat: organiser or accepted, not hidden", () => {
    expect(canChat(detail("a") as never)).toBe(true);
    expect(canChat(detail("a", { my_status: null, i_organize: true }) as never)).toBe(true);
    expect(canChat(detail("a", { hidden: true }) as never)).toBe(false);
    expect(canChat(detail("a", { my_status: "pending" }) as never)).toBe(false);
    expect(canChat(null)).toBe(false);
  });
});

describe("unknown unread state is never shown as read", () => {
  it("the four states", () => {
    expect(unreadStateOf({ data: undefined, isError: false })).toBe("loading");
    expect(unreadStateOf({ data: undefined, isError: true })).toBe("failed");
    expect(unreadStateOf({ data: [], isError: true })).toBe("stale");
    expect(unreadStateOf({ data: [], isError: false })).toBe("known");
  });
  it("not known: no conversation is marked either way", () => {
    const c = conversations([game("g1", "accepted")] as never, undefined);
    expect(c[0].unread).toBe(false);
  });
  it("the unread read failed with nothing before it: the inbox says so and offers Try again", async () => {
    mockState.agenda = [game("g1", "accepted")];
    mockState.chatsFail = true;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(wrap(qc, <Messages />));
    await flush();
    expect(screen.getByTestId("messages-unread-failed")).toHaveTextContent(/Couldn't check for new messages\./);
    expect(screen.getByTestId("conversation-g1")).toBeTruthy();
    mockState.chatsFail = false; mockState.chats = [{ match_id: "g1" }];
    await fireEvent.press(screen.getByTestId("messages-unread-retry"));
    await flush();
    expect(screen.queryByTestId("messages-unread-failed")).toBeNull();
    expect(screen.getByTestId("conversation-new-g1")).toBeTruthy();
    qc.clear();
  });
  it("a later read failed: the last good markers stay, with a note and Try again", async () => {
    mockState.agenda = [game("g1", "accepted")];
    mockState.chats = [{ match_id: "g1" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    await render(wrap(qc, <Messages />));
    await flush();
    expect(screen.getByTestId("conversation-new-g1")).toBeTruthy();
    mockState.chatsFail = true;
    await act(async () => { await qc.refetchQueries({ queryKey: unreadChatsKey }); });
    await flush();
    expect(screen.getByTestId("messages-unread-stale")).toHaveTextContent(/Showing the last update/);
    expect(screen.getByTestId("conversation-new-g1")).toBeTruthy();
    expect(screen.getByTestId("messages-unread-retry")).toBeTruthy();
    qc.clear();
  });
  it("Home: before any answer there is no number on either icon", async () => {
    mockState.chatsFail = true;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    qc.setQueryData(agendaKey, [game("g1", "accepted")], { updatedAt: Date.now() + 864e5 });
    const r = await render(wrap(qc, <HomeHeaderIcons />));
    await flush();
    expect(screen.queryByTestId("home-messages-badge")).toBeNull();
    expect(screen.getByLabelText("Messages")).toBeTruthy();
    await r.unmount(); qc.clear();
  });
});
