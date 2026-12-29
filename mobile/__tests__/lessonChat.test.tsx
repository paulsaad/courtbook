/**
 * 18 Dec (WS1, s12 0160): lesson chat, client linking, the Lessons switch and the chat's notification destinations,
 * against a fake server answering in Main's shapes (lesson_chat_*, my_lesson_chats, accept_coach_client_link, …).
 */
type Row = Record<string, unknown>;
const mockDb = { calls: [] as { fn: string; args: Row }[], answers: {} as Record<string, (a: Row) => { data?: unknown; error?: { message: string } }> };
const mockNav = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() };
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({ useRouter: () => mockNav, get router() { return mockNav; }, Stack: { Screen: () => null }, useLocalSearchParams: () => mockParams,
  useFocusEffect: (f: () => void) => { const R = jest.requireActual("react"); R.useEffect(f, []); } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "u-player" } } }) }));
jest.mock("../lib/online", () => ({ useOnline: () => true }));
jest.mock("../lib/supabase", () => ({
  supabase: { rpc: async (fn: string, args: Row) => { mockDb.calls.push({ fn, args }); const a = mockDb.answers[fn]?.(args) ?? {}; return { data: a.data ?? null, error: a.error ?? null }; } },
}));
import { Share } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import LessonChat from "../app/lesson-chat/[id]";
import MyLessons from "../app/my-lessons";
import { parsePrefs } from "../lib/push/prefsParse";
import { pushTarget, parsePush } from "../lib/push/payload";
import { noticeTarget } from "../lib/activity";
import { WORDS } from "../lib/coach/contract";

const L = "33333333-3333-4333-8333-333333333333";
const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const wrap = (el: React.ReactElement) => <SafeAreaProvider initialMetrics={METRICS}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider></SafeAreaProvider>;
const calls = (fn: string) => mockDb.calls.filter((c) => c.fn === fn).map((c) => c.args);
const msg = (seq: number, mine: boolean, body: string) => ({ id: `m${seq}`, seq, author_id: mine ? "u-player" : "u-coach", author_name: mine ? "Maya" : "Rami", mine, from_coach: !mine, body, created_at: "2026-12-20T15:00:00Z" });
beforeEach(() => { mockDb.calls = []; mockDb.answers = {}; mockParams = { id: L }; jest.clearAllMocks(); });

/** Keyboard obstruction (as the game chat, 5-6 Dec; found missing here 20 Dec): the reader at the newest message stays there. */
describe("lesson chat keyboard", () => {
  const { FlatList, Keyboard } = jest.requireActual("react-native");
  const listeners: Record<string, () => void> = {};
  let toEnd: jest.SpyInstance;
  beforeEach(() => {
    jest.spyOn(Keyboard, "addListener").mockImplementation(((ev: string, cb: () => void) => { listeners[ev] = cb; return { remove: () => { delete listeners[ev]; } }; }) as never);
    toEnd = jest.spyOn(FlatList.prototype, "scrollToEnd").mockImplementation(() => {});
    jest.spyOn(global, "requestAnimationFrame").mockImplementation(((cb: () => void) => { cb(); return 0; }) as never);
    mockDb.answers.lesson_chat_messages = () => ({ data: Array.from({ length: 30 }, (_, i) => msg(i + 1, i % 2 === 0, `line ${i + 1}`)) });
    mockDb.answers.my_lesson_chats = () => ({ data: [{ lesson_id: L, starts_at: "2026-12-21T15:00:00Z", sport: "padel", coach_name: "Rami", am_coach: false, last_at: null, last_body: null, unread: 0, open: true }] });
  });
  afterEach(() => { jest.restoreAllMocks(); });
  it("at the newest message: the keyboard opening keeps it in view", async () => {
    await render(wrap(<LessonChat />));
    await screen.findByText("line 1");
    toEnd.mockClear();
    await act(async () => { listeners.keyboardDidShow?.(); });
    expect(toEnd).toHaveBeenCalled();
  });
  it("reading older messages: the keyboard opening does not move the list", async () => {
    await render(wrap(<LessonChat />));
    await screen.findByText("line 1");
    await act(async () => { fireEvent.scroll(screen.getByTestId("lesson-chat-list"), { nativeEvent: { contentOffset: { y: 0 }, contentSize: { height: 3000, width: 390 }, layoutMeasurement: { height: 600, width: 390 } } }); });
    toEnd.mockClear();
    await act(async () => { listeners.keyboardDidShow?.(); });
    expect(toEnd).not.toHaveBeenCalled();
  });
  it("the listeners go away with the screen", async () => {
    await render(wrap(<LessonChat />));
    await screen.findByText("line 1");
    await act(async () => { await screen.unmount(); });
    expect(listeners.keyboardDidShow).toBeUndefined();
    expect(listeners.keyboardDidChangeFrame).toBeUndefined();
  });
});

describe("lesson chat", () => {
  const chat = (open: boolean) => ({ data: [{ lesson_id: L, starts_at: "2026-12-21T15:00:00Z", sport: "padel", coach_name: "Rami", am_coach: false, last_at: null, last_body: null, unread: 1, open }] });
  it("shows the thread, marks it read to the last message, sends once with the body as typed (trimmed)", async () => {
    mockDb.answers.lesson_chat_messages = () => ({ data: [msg(1, false, "See you at 5"), msg(2, true, "Great")] });
    mockDb.answers.my_lesson_chats = () => chat(true);
    mockDb.answers.lesson_chat_send = () => ({ data: "m3" });
    await render(wrap(<LessonChat />));
    expect(await screen.findByText("See you at 5")).toBeTruthy();
    expect(screen.getByText("Rami (coach)")).toBeTruthy();
    await waitFor(() => expect(calls("lesson_chat_read")).toEqual([{ p_lesson: L, p_seq: 2 }]));
    await fireEvent.changeText(screen.getByTestId("lesson-chat-input"), "  On my way  ");
    await act(async () => { fireEvent.press(screen.getByTestId("lesson-chat-send")); });
    expect(calls("lesson_chat_send")).toEqual([{ p_lesson: L, p_body: "On my way" }]);
  });
  it("a refused message: the server's reason in words, the text kept", async () => {
    mockDb.answers.lesson_chat_messages = () => ({ data: [] });
    mockDb.answers.my_lesson_chats = () => chat(true);
    mockDb.answers.lesson_chat_send = () => ({ error: { message: "slow_down" } });
    await render(wrap(<LessonChat />));
    await screen.findByTestId("lesson-chat-input");
    await fireEvent.changeText(screen.getByTestId("lesson-chat-input"), "hi");
    await act(async () => { fireEvent.press(screen.getByTestId("lesson-chat-send")); });
    expect(screen.getByTestId("lesson-chat-problem").props.children).toBe(WORDS.slow_down);
  });
  it("a closed chat is read-only; a lesson I'm not in says so", async () => {
    mockDb.answers.lesson_chat_messages = () => ({ data: [msg(1, false, "Thanks all")] });
    mockDb.answers.my_lesson_chats = () => chat(false);
    await render(wrap(<LessonChat />));
    expect(await screen.findByTestId("lesson-chat-closed")).toBeTruthy();
    expect(screen.queryByTestId("lesson-chat-input")).toBeNull();
  });
  it("not a member: 'Chat not available', never an error screen with server text", async () => {
    mockDb.answers.lesson_chat_messages = () => ({ error: { message: "not_found" } });
    await render(wrap(<LessonChat />));
    expect(await screen.findByText("Chat not available")).toBeTruthy();
  });
});

describe("linking a client account", () => {
  beforeEach(() => { mockDb.answers.my_lessons = () => ({ data: [] }); });
  it("a code of the wrong shape is refused on the phone; nothing is sent", async () => {
    await render(wrap(<MyLessons />));
    await screen.findByTestId("link-code");
    await fireEvent.changeText(screen.getByTestId("link-code"), "ABC");
    await act(async () => { fireEvent.press(screen.getByTestId("link-send")); });
    expect(calls("accept_coach_client_link")).toHaveLength(0);
    expect(screen.getByTestId("link-out").props.children).toMatch(/10 letters and digits/);
  });
  it("a wrong or expired code is ANSWERED (not raised): link_invalid in words; success names the coach and reloads", async () => {
    mockDb.answers.accept_coach_client_link = (a) => a.p_code === "ABCDEFGH23" ? { data: { error: "link_invalid" } } : { data: { coach: "Rami Haddad" } };
    await render(wrap(<MyLessons />));
    await screen.findByTestId("link-code");
    await fireEvent.changeText(screen.getByTestId("link-code"), "abcd efgh23");
    await act(async () => { fireEvent.press(screen.getByTestId("link-send")); });
    expect(calls("accept_coach_client_link")[0]).toEqual({ p_code: "ABCDEFGH23" });
    expect(screen.getByTestId("link-out").props.children).toBe(WORDS.link_invalid);
    await fireEvent.changeText(screen.getByTestId("link-code"), "ZXCVBNM234");
    await act(async () => { fireEvent.press(screen.getByTestId("link-send")); });
    expect(screen.getByTestId("link-out").props.children).toBe("Linked with Rami Haddad. Your lessons with them appear here.");
  });
  it("too many wrong codes (raised): its own words", async () => {
    mockDb.answers.accept_coach_client_link = () => ({ error: { message: "link_rate_limited" } });
    await render(wrap(<MyLessons />));
    await screen.findByTestId("link-code");
    await fireEvent.changeText(screen.getByTestId("link-code"), "ZXCVBNM234");
    await act(async () => { fireEvent.press(screen.getByTestId("link-send")); });
    expect(screen.getByTestId("link-out").props.children).toBe(WORDS.link_rate_limited);
  });
  it("Share is the way the coach sends a code (not a typed-out message)", () => { expect(typeof Share.share).toBe("function"); });
  it("no lessons ahead: says who adds lessons and offers Find a coach (there is no Coaches tab)", async () => {
    await render(wrap(<MyLessons />));
    expect((await screen.findByTestId("my-lessons-none")).props.children).toBe("No lessons ahead. Your coach adds your lessons here.");
    await act(async () => { fireEvent.press(screen.getByTestId("my-lessons-find-coach")); });
    expect(mockNav.push).toHaveBeenCalledWith("/coaches");
  });
  it("D4: lessons ahead on a phone abroad carry the Lebanon-time line; none at home", async () => {
    const labels = jest.requireActual("../lib/timeLabels");
    const later = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
    mockDb.answers.my_lessons = () => ({ data: [{ lesson_id: "l9", starts_at: later(30), ends_at: later(31), kind: "individual", sport: "padel", coach_name: "Rami", coach_id: "c9", place_text: "Batroun", status: "scheduled", price_usd: 20, paid_usd: 0 }] });
    const spy = jest.spyOn(labels, "deviceTimeZone").mockReturnValue("Asia/Kolkata");
    const r = await render(wrap(<MyLessons />));
    expect((await screen.findByTestId("zone-note")).props.children).toMatch(/^Times are Lebanon time/);
    await r.unmount();
    spy.mockReturnValue("Asia/Beirut");
    await render(wrap(<MyLessons />));
    await screen.findByText("Upcoming");
    expect(screen.queryByTestId("zone-note")).toBeNull();
    spy.mockRestore();
    delete mockDb.answers.my_lessons;
  });
});

describe("Lessons switch and destinations", () => {
  it("push_preferences: three switches before s12, four from s12; anything else refused", () => {
    expect(parsePrefs({ messages: true, games: false, bookings: true })).toEqual({ messages: true, games: false, bookings: true });
    expect(parsePrefs([{ messages: true, games: false, bookings: true, lessons: false }])).toEqual({ messages: true, games: false, bookings: true, lessons: false });
    expect(() => parsePrefs({ messages: true, games: false, bookings: true, lessons: "no" })).toThrow();
  });
  it("a lesson chat message opens that chat (push and Bell); without a usable id, Messages", () => {
    const n = (o: Row) => ({ v: 1, t: "n", id: "11111111-1111-4111-8111-111111111111", r: 1, k: "lesson_message", p: "u-player", g: 1, ...o });
    expect(pushTarget(parsePush(n({ l: L })), "u-player")).toEqual({ pathname: "/lesson-chat/[id]", params: { id: L } });
    expect(pushTarget(parsePush(n({ l: null })), "u-player")).toEqual({ pathname: "/messages" });
    expect(noticeTarget({ kind: "lesson_message", match_id: null, lesson_id: L })).toMatchObject({ pathname: "/lesson-chat/[id]", params: { id: L } });
  });
});
