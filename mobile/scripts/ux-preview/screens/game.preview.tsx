import { NOW } from "../fixtures";
jest.mock("expo-router", () => ({ router: { push() {}, back() {} }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
import { SafeAreaProvider } from "react-native-safe-area-context";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en", who = process.env.UX_WHO ?? "outsider";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("game", async () => {
  const { detailSections } = require("../../../lib/gameScreens");
  const { GameDetailView } = require("../../../components/game/GameDetailView");
  const start = new Date(NOW.getTime() + 8 * 3600_000); start.setUTCMinutes(0, 0, 0);
  const d = { match_id: "m1", club_id: "c1", club_name: "Batroun Padel & Tennis Club at the Old Port", club_slug: "b", club_timezone: "Asia/Beirut", town: "Batroun",
    sport: "padel", start_at: start.toISOString(), end_at: new Date(start.getTime() + 90 * 60_000).toISOString(), level_min: 3, level_max: 5, level_legacy: false, my_level: 6,
    players_needed: 4, joined: 2, pending: who === "organiser" ? 1 : null, status: "open", closed_reason: null, court_lost: false,
    note: "Friendly doubles, bring a spare ball. We usually stay for a coffee after the game.", join_mode: who === "organiser" ? "approval" : "instant",
    organizer_id: who === "organiser" ? "me" : "o1", organizer_name: "Georges Abi Nader", my_status: who === "organiser" ? "accepted" : null, i_organize: who === "organiser",
    has_court: true, booking_id: "b1", court_name: "Court 2", started: false, finished: false, hidden: false };
  const people = who === "organiser" ? [{ profile_id: "me", name: "Paul Saad", level: 5, level_legacy: null, is_organizer: true, status: "accepted" },
    { profile_id: "p2", name: "Rita Khoury", level: 4, level_legacy: null, is_organizer: false, status: "accepted" },
    { profile_id: "p3", name: "Mohammad El Hajj", level: 5, level_legacy: null, is_organizer: false, status: "pending" }] : [];
  const sections = detailSections(d, people, { writes: true, chat: true, report: true, now: NOW });
  await snapshot(`game${who}-${tag}-${lang}`, <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 384, height: 854 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }}>
    <GameDetailView sections={sections} me={who === "organiser" ? "me" : "u9"} pendingCount={who === "organiser" ? 1 : null} handlers={{ onPrimary() {}, onSecondary() {}, onDecide() {}, onReport() {} }} />
  </SafeAreaProvider>, 200);
});
