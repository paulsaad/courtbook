/**
 * Read rules at screen level (overnight review §7.4): the REAL game view (GameDetailView with its SeenRegions), the real
 * useSeenScreen, the real tracker and real (fake-clock) timers, driven by a deterministic layout. Only the layout and
 * the server are simulated. The server's answers are contract fixtures (mocked), not proof of the deployed backend.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null }, useFocusEffect: (cb: () => (() => void) | void) => jest.requireActual("react").useEffect(cb, [cb]) }));
const mockUser = { id: "org" as string | null };
jest.mock("../lib/session", () => ({ useSession: () => (mockUser.id ? { status: "signed-in", session: { user: { id: mockUser.id } } } : { status: "signed-out" }) }));
jest.mock("../lib/push/native", () => ({ nativePush: { presented: async () => [], dismiss: async () => {}, dismissAll: async () => {}, setBadge: async () => true } }));
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { GameDetailView } from "../components/game/GameDetailView";
import { detailSections, type DetailOptions } from "../lib/gameScreens";
import type { GameDetail, ParticipantRow } from "../lib/gameTypes";
import { __setLayoutForTests, SeenProvider, useSeenScreen } from "../lib/seenScreen";
import { gameRegion } from "../lib/seenMap";
import { __resetReadVia } from "../lib/activity";

const rpc = supabase.rpc as jest.Mock;
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const base: GameDetail = {
  match_id: "m1", club_id: "c1", club_name: "Batroun", club_slug: "batroun", club_timezone: "Asia/Beirut", town: "Batroun",
  sport: "padel", start_at: "2030-11-21T16:00:00Z", end_at: "2030-11-21T17:30:00Z",
  level_min: 4, level_max: 6, level_legacy: false, my_level: 5, players_needed: 3, joined: 1, pending: 2,
  status: "open", closed_reason: null, court_lost: false, note: null, join_mode: "approval",
  organizer_id: "org", organizer_name: "Rami", my_status: null, i_organize: true,
  has_court: true, booking_id: null, court_name: "Court 2", started: false, finished: false, hidden: false,
};
const person = (id: string, name: string, status: "accepted" | "pending", org = false): ParticipantRow =>
  ({ profile_id: id, name, level: 5, level_legacy: null, is_organizer: org, status });
const PEOPLE = [person("org", "Rami", "accepted", true), person("b", "Bana", "pending"), person("j", "Joe", "pending")];
const ON: DetailOptions = { writes: true, chat: true, report: false, now: new Date("2030-11-19T10:00:00Z") };
type N = { id: string; rev: number; kind: string; actor_id: string | null };

/** Window layout: the viewport is 0–800; regions by name. */
let layout: Record<string, { y: number; h: number }> = {};
function setLayout(l: Record<string, { y: number; h: number }>) {
  layout = l;
  __setLayoutForTests((names) => (names === "viewport" ? { y: 0, h: 800 } : layout[names[0]] ?? { y: 5000, h: 50 }));
}
/** `owner`: the account the list was read for ("org" here, as the screen's query would have read it). */
function Harness({ notices, owner = "org" }: { notices: N[]; owner?: string }) {
  const list = notices.map((n) => ({ id: n.id, rev: n.rev, region: gameRegion(n) }));
  const seen = useSeenScreen({ notices: list, noticesOwner: owner, readVia: "app-game", scope: "game" });
  return (
    <SeenProvider value={seen.ctx}>
      <GameDetailView sections={detailSections(base, PEOPLE, ON)} me="org" pendingCount={2} handlers={{ onDecide: jest.fn() }} />
    </SeenProvider>
  );
}
const marks = () => rpc.mock.calls.filter((c) => c[0] === "mark_notices_read_v").map((c) => c[1]);
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
/** a layout pass on every region (what a scroll or a layout change does) */
const relayout = async () => { for (const id of ["request-b", "request-j"]) { const el = screen.queryByTestId(id); if (el) await act(async () => { fireEvent(el, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 1, height: 1 } } }); }); } };

const NOTICES: N[] = [
  { id: "req-b", rev: 1, kind: "join_request", actor_id: "b" },
  { id: "req-j", rev: 1, kind: "join_request", actor_id: "j" },
  { id: "left", rev: 1, kind: "player_left", actor_id: null },
  { id: "unk", rev: 1, kind: "something_new", actor_id: null },
];

let qc: QueryClient;
async function show(notices = NOTICES) {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const r = await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Harness notices={notices} /></QueryClientProvider></SafeAreaProvider>);
  return r;
}

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
  rpc.mockReset(); __resetReadVia(); mockUser.id = "org";
  rpc.mockImplementation(async (fn: string, a: { p_items?: unknown[] }) => (fn === "mark_notices_read_v" ? { data: { marked: a.p_items!.length, stale: [], unknown: [] }, error: null } : { data: { notices: 0, messages: 0 }, error: null }));
});
afterEach(() => { jest.useRealTimers(); __setLayoutForTests(null); });

it("opening the game: only the request row on screen is marked, after 1 s, by its own row; header, players and unknown kinds never", async () => {
  setLayout({ "status": { y: 0, h: 200 }, "request:b": { y: 300, h: 60 }, "request:j": { y: 900, h: 60 }, "players": { y: 1000, h: 200 } });
  await show();
  await advance(900);
  expect(marks()).toEqual([]);
  await advance(200);
  expect(marks()).toEqual([{ p_items: [{ id: "req-b", rev: 1 }], p_read_via: "app-game" }]);
  await advance(10_000);
  expect(marks()).toHaveLength(1);                       // Joe's request (off screen), players, the unknown kind: never
  expect(screen.getByTestId("request-new-b")).toBeTruthy();
});

it("49 % visible for 10 s: never; exactly 50 % for 1 s: marked", async () => {
  setLayout({ "request:b": { y: 2000, h: 60 }, "request:j": { y: 800 - 29.4, h: 60 } });
  await show();
  await relayout(); await advance(10_000);
  expect(marks()).toEqual([]);
  setLayout({ "request:b": { y: 2000, h: 60 }, "request:j": { y: 770, h: 60 } });
  await relayout(); await advance(1_000);
  expect(marks()).toEqual([{ p_items: [{ id: "req-j", rev: 1 }], p_read_via: "app-game" }]);
});

it("100 % visible for 999 ms, then scrolled away: not marked; shown again: a fresh 1 s", async () => {
  setLayout({ "request:b": { y: 300, h: 60 }, "request:j": { y: 2000, h: 60 } });
  await show();
  await advance(999);
  setLayout({ "request:b": { y: 2000, h: 60 }, "request:j": { y: 2100, h: 60 } });
  await relayout(); await advance(5_000);
  expect(marks()).toEqual([]);
  setLayout({ "request:b": { y: 300, h: 60 }, "request:j": { y: 2100, h: 60 } });
  await relayout(); await advance(999);
  expect(marks()).toEqual([]);
  await advance(1);
  expect(marks()).toHaveLength(1);
});

it("several unread requests on screen together: each marked once, as its own version", async () => {
  setLayout({ "request:b": { y: 300, h: 60 }, "request:j": { y: 400, h: 60 } });
  await show();
  await advance(1_100);
  const items = marks().flatMap((m) => (m as { p_items: { id: string }[] }).p_items.map((i) => i.id)).sort();
  expect(items).toEqual(["req-b", "req-j"]);
});

it("another account signs in before the second elapses: nothing marked", async () => {
  setLayout({ "request:b": { y: 300, h: 60 }, "request:j": { y: 2000, h: 60 } });
  const r = await show();
  await advance(500);
  mockUser.id = "someone-else";
  await act(async () => { r.rerender(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Harness notices={NOTICES} /></QueryClientProvider></SafeAreaProvider>); });
  await advance(5_000);
  expect(marks()).toEqual([]);
});

it("revision 2 arrives just before the timer ends: the timer restarts for rev 2; only rev 2 is sent", async () => {
  setLayout({ "request:b": { y: 300, h: 60 }, "request:j": { y: 2000, h: 60 } });
  const r = await show([NOTICES[0]]);
  await advance(900);
  await act(async () => { r.rerender(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Harness notices={[{ ...NOTICES[0], rev: 2 }]} /></QueryClientProvider></SafeAreaProvider>); });
  await relayout();
  await advance(900);
  expect(marks()).toEqual([]);
  await advance(200);
  expect(marks()).toEqual([{ p_items: [{ id: "req-b", rev: 2 }], p_read_via: "app-game" }]);
});

it("read on another device while the timer runs (the notice leaves the unread list): nothing sent", async () => {
  setLayout({ "request:b": { y: 300, h: 60 }, "request:j": { y: 2000, h: 60 } });
  const r = await show([NOTICES[0]]);
  await advance(500);
  await act(async () => { r.rerender(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={qc}><Harness notices={[]} /></QueryClientProvider></SafeAreaProvider>); });
  await advance(5_000);
  expect(marks()).toEqual([]);
});
