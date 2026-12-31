import { NOW } from "../fixtures";
const mockOk = (data: unknown) => ({ data, isSuccess: true, isPending: false, isError: false, isFetching: false, fetchStatus: "idle", status: "success", refetch: async () => ({}) });
const mockCoaches = [
  { coach_id: "k1", name: "Rami Khoury", sports: ["padel", "tennis"], levels: ["beginner", "intermediate"], price_usd: 40, from_usd: "25.00", group_lessons: true, town: "Tripoli", independent: true, places: ["Independent · Tripoli", "Batroun Padel Club"], club_id: null, profile_id: null, photo_version: null },
  { coach_id: "k2", name: "Lea Haddad", sports: process.env.UX_CAT === "12" ? ["yoga", "personal_training"] : ["tennis"], levels: ["advanced"], price_usd: 30, from_usd: null, group_lessons: false, town: "Zgharta", independent: true, places: ["Independent · Zgharta"], club_id: null, profile_id: null, photo_version: null },
  { coach_id: "k3", name: "Karim Saad", sports: process.env.UX_CAT === "12" ? ["skiing", "swimming"] : ["padel"], levels: ["beginner"], price_usd: 35, from_usd: null, group_lessons: false, town: "Batroun", independent: false, places: ["Batroun Padel Club", "Koura Courts", "Tripoli Sports Hub"], club_id: "c1", profile_id: null, photo_version: null },
];
jest.mock("expo-router", () => ({ router: { push() {} }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../../../lib/sports", () => { const a = jest.requireActual("../../../lib/sports"); if (process.env.UX_CAT === "12") { const c = require("../cat12").CAT12; return { ...a, useSports: () => c.choices, useCourtSports: () => c.choices.filter((s: { courts?: boolean }) => s.courts !== false) }; } const list = () => ["padel", "tennis"].map((code) => ({ code, name: code[0].toUpperCase() + code.slice(1) })); return { ...a, useSports: list, useCourtSports: list }; });
jest.mock("../../../lib/coaches", () => ({ ...jest.requireActual("../../../lib/coaches"), useCoachSearch: () => mockOk(mockCoaches), useCoaches: () => mockOk([]) }));
import { SafeAreaProvider } from "react-native-safe-area-context";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("coaches", async () => {
  const C = require("../../../app/coaches/index").default;
  await snapshot(`coaches-${tag}-${lang}`, <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 384, height: 854 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }}><C /></SafeAreaProvider>, 200);
});
