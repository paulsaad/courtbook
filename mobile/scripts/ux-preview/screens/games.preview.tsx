import { NOW } from "../fixtures";
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../../../lib/sports", () => ({ ...jest.requireActual("../../../lib/sports"), useSports: () => ["badminton", "basketball", "football", "padel", "pickleball", "squash", "tennis", "volleyball"].map((code) => ({ code, name: code[0].toUpperCase() + code.slice(1) })) }));
jest.mock("../../../lib/sportNames", () => ({ useSportName: () => (c: string) => c[0].toUpperCase() + c.slice(1) }));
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
