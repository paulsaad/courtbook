import { NOW } from "../fixtures";
const mockOk = (data: unknown) => ({ data, isSuccess: true, isPending: false, isError: false, isFetching: false, fetchStatus: "idle", status: "success", refetch: async () => ({}) });
const mockIso = (h: number) => new Date(NOW.getTime() + h * 3600_000).toISOString();
jest.mock("expo-router", () => ({ router: { push() {}, navigate() {} }, Stack: { Screen: () => null }, useFocusEffect: () => {} }));
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../../../lib/sportNames", () => (process.env.UX_CAT === "12" ? jest.requireActual("../../../lib/sportNames") : { ...jest.requireActual("../../../lib/sportNames"), useSportName: () => (c: string) => c[0].toUpperCase() + c.slice(1) }));
jest.mock("../../../lib/conversations", () => ({ ...jest.requireActual("../../../lib/conversations"), useConversationList: () => ({ q: mockOk({ pages: [] }), refresh: () => {}, rows: [
  { match_id: "m1", sport: "padel", sport_name: "Padel", club_name: "Batroun Padel & Tennis Club at the Old Port", club_slug: "b", timezone: "Asia/Beirut", start_at: mockIso(6), end_at: mockIso(7.5), status: "open", i_organize: true, last_message_at: mockIso(-0.2), activity_at: mockIso(-0.2), unread: true },
  { match_id: "m2", sport: "tennis", sport_name: "Tennis", club_name: "Koura Tennis Courts", club_slug: "k", timezone: "Asia/Beirut", start_at: mockIso(30), end_at: mockIso(31), status: "open", i_organize: false, last_message_at: mockIso(-5), activity_at: mockIso(-5), unread: false },
  { match_id: "m3", sport: "football", sport_name: "Football", club_name: "Tripoli Sports Hub", club_slug: "t", timezone: "Asia/Beirut", start_at: mockIso(-30), end_at: mockIso(-29), status: "open", i_organize: false, last_message_at: mockIso(-31), activity_at: mockIso(-31), unread: false },
] }) }));
jest.mock("../../../lib/coach/contract", () => ({ ...jest.requireActual("../../../lib/coach/contract"), myLessonChats: async () => ({ ok: true, value: [
  { lesson_id: "l1", starts_at: mockIso(20), sport: "tennis", coach_name: "Lea Haddad", am_coach: false, last_at: mockIso(-1), last_body: "See you on court 2, bring water please.", unread: 2, open: true }] }) }));
jest.mock("../../../lib/activity", () => ({ ...jest.requireActual("../../../lib/activity"), useActivity: () => mockOk([
  { id: "n1", kind: "join_request", match_id: "m1", body: "Rita Khoury asked to join your padel game", created_at: mockIso(-0.3), read_at: null, rev: 1 },
  { id: "n2", kind: "booking_confirmed", match_id: null, booking_id: "b1", body: "Your booking at Koura Tennis Courts is confirmed", created_at: mockIso(-3), read_at: null, rev: 1 },
  { id: "n3", kind: "player_left", match_id: "m2", body: "A player left your tennis game", created_at: mockIso(-26), read_at: mockIso(-20), rev: 1 },
  { id: "n4", kind: "match_cancelled", match_id: "m9", body: "The football game on Saturday was cancelled", created_at: mockIso(-50), read_at: mockIso(-40), rev: 1 },
]) }));
jest.mock("../../../lib/bookings", () => ({ ...jest.requireActual("../../../lib/bookings"), useAgenda: () => mockOk([]) }));
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en", which = process.env.UX_WHICH ?? "messages";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("inbox", async () => {
  const C = require(which === "messages" ? "../../../app/messages" : "../../../app/activity").default;
  await snapshot(`${which}-${tag}-${lang}`, <QueryClientProvider client={new QueryClient()}><SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 384, height: 854 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }}><C /></SafeAreaProvider></QueryClientProvider>, 400);
});
