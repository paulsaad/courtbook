import { NOW } from "../fixtures";
const at = (h: number) => new Date(Date.UTC(2026, 11, 26, h - 2, 0)).toISOString();
const club = (o: object) => ({ id: "c", name: "Club", slug: "c", town: "Batroun", priceFrom: 30, timezone: "Asia/Beirut", slotMinutes: 30, minMinutes: 60, maxMinutes: 120, cancelCutoffHours: 3, isDemo: false, courtCount: 2, sports: ["padel"], starts: [at(14), at(15), at(16), at(18), at(19)], startCount: 9, ...o });
const mockClubs = [
  club({ id: "c1", name: "Batroun Padel Club", town: "Batroun", priceFrom: 30 }),
  club({ id: "c2", name: "Koura Tennis Courts", town: "Koura", priceFrom: 20, courtCount: 3, sports: ["tennis"], starts: [at(13), at(17)], startCount: 2 }),
  club({ id: "c3", name: "Tripoli Sports Hub & Padel Arena of North Lebanon", town: "Tripoli", priceFrom: 45, courtCount: 1, sports: ["football", "padel"], starts: [at(20)], startCount: 1 }),
];
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../../../lib/sports", () => { const a = jest.requireActual("../../../lib/sports"); if (process.env.UX_CAT === "12") { const c = require("../cat12").CAT12; return { ...a, useSports: () => c.choices, useCourtSports: () => c.choices.filter((s: { courts?: boolean }) => s.courts !== false), useGameSports: () => c.choices.filter((s: { courts?: boolean; games?: boolean }) => s.games !== false && s.courts !== false), useLessonSports: () => c.choices.filter((s: { lessons?: boolean }) => s.lessons !== false) }; } const list = () => ["badminton", "basketball", "football", "padel", "pickleball", "squash", "tennis", "volleyball"].map((code) => ({ code, name: code[0].toUpperCase() + code.slice(1) })); return { ...a, useSports: list, useCourtSports: list, useGameSports: list, useLessonSports: list }; });
jest.mock("../../../lib/sportNames", () => (process.env.UX_CAT === "12" ? jest.requireActual("../../../lib/sportNames") : { ...jest.requireActual("../../../lib/sportNames"), useSportName: () => (c: string) => c[0].toUpperCase() + c.slice(1) }));
jest.mock("../../../lib/playing", () => ({ ...jest.requireActual("../../../lib/playing"), usePlayingPrefs: () => ({ isSuccess: true, data: { asked: true, areas: [{ governorate: "north", district: "batroun", town: null, label: "Batroun" }, { governorate: "north", district: "koura", town: null, label: "Koura" }], last: null }, refetch: async () => {} }), useRememberArea: () => () => {} }));
jest.mock("../../../lib/deviceLocation", () => ({ ...jest.requireActual("../../../lib/deviceLocation"), secureKeyValue: { get: async () => null, set: async () => {} }, useNearby: () => ({ state: { status: "off" }, busy: false, toggle: async () => {}, turnOff: () => {} }) }));
jest.mock("../../../lib/mapAvailability", () => ({ mapAvailability: () => ({ ok: true, provider: "test" }) }));
jest.mock("../../../lib/clubDirectory", () => ({ ...jest.requireActual("../../../lib/clubDirectory"), useClubPoints: () => ({ data: new Map() }), useAreaList: () => ({ data: [] }) }));
jest.mock("../../../lib/clubInfo", () => ({ ...jest.requireActual("../../../lib/clubInfo"), useClubCovers: () => ({ data: new Map() }), useClubLogos: () => ({ data: new Map() }) }));
jest.mock("../../../components/FavouriteHeart", () => ({ FavouriteHeart: () => { const { View } = require("react-native-web"); const { Icon } = require("../../../components/Icon"); return <View style={{ padding: 10 }}><Icon name="heart" size={22} /></View>; } }));
jest.mock("../../../lib/courtsList", () => ({ ...jest.requireActual("../../../lib/courtsList"), useCourtsList: () => ({ data: { clubs: mockClubs, incomplete: false }, isSuccess: true, isPending: false, isError: false, isFetching: false, fetchStatus: "idle", dataUpdatedAt: Date.now(), refetch: async () => {} }) }));
import { SafeAreaProvider } from "react-native-safe-area-context";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("courts", async () => {
  const C = require("../../../app/(tabs)/courts").default;
  await snapshot(`courts-${tag}-${lang}`, <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 384, height: 854 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }}><C /></SafeAreaProvider>, 200);
});
