import { NOW } from "../fixtures";
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../../../lib/sports", () => { const a = jest.requireActual("../../../lib/sports"); if (process.env.UX_CAT === "12") { const c = require("../cat12").CAT12; return { ...a, useSports: () => c.choices, useCourtSports: () => c.choices.filter((s: { courts?: boolean }) => s.courts !== false), useGameSports: () => c.choices.filter((s: { courts?: boolean; games?: boolean }) => s.games !== false && s.courts !== false), useLessonSports: () => c.choices.filter((s: { lessons?: boolean }) => s.lessons !== false) }; } const list = () => ["badminton", "basketball", "football", "padel", "pickleball", "squash", "tennis", "volleyball"].map((code) => ({ code, name: code[0].toUpperCase() + code.slice(1) })); return { ...a, useSports: list, useCourtSports: list, useGameSports: list, useLessonSports: list }; });
jest.mock("../../../lib/sportNames", () => (process.env.UX_CAT === "12" ? jest.requireActual("../../../lib/sportNames") : { ...jest.requireActual("../../../lib/sportNames"), useSportName: () => (c: string) => c[0].toUpperCase() + c.slice(1) }));
jest.mock("../../../lib/safety", () => ({ ...jest.requireActual("../../../lib/safety"), useSafety: () => ({ available: true, suspended: false }) }));
jest.mock("../../../lib/games", () => ({ ...jest.requireActual("../../../lib/games"), useAreas: () => ({ data: [] }), useMyLevels: () => ({ data: { padel: 4, tennis: 4 } }),
  useOpenGames: () => ({ data: require("../fixtures").games, isPending: false, isError: false, fetchStatus: "idle", error: null, refetch: async () => {}, dataUpdatedAt: Date.now(), isFetching: false }) }));
import { SafeAreaProvider } from "react-native-safe-area-context";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("games", async () => {
  const G = require("../../../components/game/FindAGameScreen").default;
  await snapshot(`games-${tag}-${lang}`, <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 384, height: 854 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }}><G /></SafeAreaProvider>, 150);
});
