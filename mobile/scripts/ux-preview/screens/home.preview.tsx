import { NOW, directory, agenda, games } from "../fixtures";
const q = (data: unknown) => ({ data, isPending: false, isError: false, isSuccess: true, isRefetching: false, fetchStatus: "idle", refetch: async () => {} });
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me", email: "player@example.test" } } }) }));
jest.mock("../../../components/ActivityBell", () => ({ HomeHeaderIcons: () => { const { View } = require("react-native-web"); const { Icon } = require("../../../components/Icon"); return <View style={{ flexDirection: "row", gap: 16, padding: 10 }}><Icon name="chat" size={24} /><Icon name="bell" size={24} /></View>; } }));
jest.mock("../../../components/HomeExtras", () => ({ ...jest.requireActual("../../../components/HomeExtras"), AreasQuestionCard: () => null }));
jest.mock("../../../lib/favourites", () => ({ ...jest.requireActual("../../../lib/favourites"), favouritesShown: () => true, useFavourites: () => ({ data: ["c1", "c2"], isSuccess: true }),
  useFavouriteClubRows: () => ({ data: [{ club_id: "c1", name: "Batroun Padel Club", town: "Batroun" }, { club_id: "c2", name: "Koura Tennis Courts", town: "Koura" }], isFetching: false, refetch: async () => {} }) }));
jest.mock("../../../components/FavouriteHeart", () => ({ FavouriteHeart: () => { const { View } = require("react-native-web"); const { Icon } = require("../../../components/Icon"); return <View style={{ padding: 12 }}><Icon name="heart" size={22} /></View>; } }));
jest.mock("../../../components/PendingReservation", () => ({ PendingReservationBanner: () => null }));
jest.mock("../../../lib/playing", () => ({ usePlayingPrefs: () => q({ asked: true, areas: [{ governorate: "north", district: "batroun", town: null, label: "Batroun" }, { governorate: "north", district: "koura", town: null, label: "Koura" }], last: null }) }));
jest.mock("../../../lib/games", () => ({ ...jest.requireActual("../../../lib/games"), useAreas: () => ({ data: [] }), useOpenGames: () => q(require("../fixtures").games) }));
jest.mock("../../../lib/bookings", () => ({ ...jest.requireActual("../../../lib/bookings"), useAgenda: () => q(process.env.UX_EMPTY === "1" ? [] : require("../fixtures").agenda) }));
jest.mock("../../../lib/clubDirectory", () => ({ ...jest.requireActual("../../../lib/clubDirectory"), useHomeDirectory: () => q(require("../fixtures").directory) }));
jest.mock("@tanstack/react-query", () => ({ ...jest.requireActual("@tanstack/react-query"), useQueryClient: () => ({ invalidateQueries() {} }), useQuery: () => ({ data: undefined, isPending: true }) }));
import { SafeAreaProvider } from "react-native-safe-area-context";
import { snapshot } from "../render";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("home", async () => {
  const Home = require("../../../app/(tabs)/index").default;
  await snapshot(`home${process.env.UX_EMPTY === "1" ? "empty" : ""}-${process.env.UX_TAG ?? "now"}-${process.env.UX_LANG ?? "en"}`, <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 384, height: 854 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }}><Home /></SafeAreaProvider>);
});
