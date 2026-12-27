/** A24 morning previews (27–28 Dec): notification settings, account deletion (immediate warning + 24-hour panel), sport choice with 12 activities. */
jest.mock("../../../lib/sports", () => { const a = jest.requireActual("../../../lib/sports"); const c = require("../cat12").CAT12; return { ...a, useSports: () => c.choices, useCourtSports: () => c.choices.filter((s: { courts?: boolean }) => s.courts !== false), useLessonSports: () => c.choices.filter((s: { lessons?: boolean }) => s.lessons !== false), useGameSports: () => c.choices.filter((s: { games?: boolean; courts?: boolean }) => s.games !== false && s.courts !== false) }; });
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { access_token: "t", user: { id: "me", email: "rana.k@example.test", identities: [{ provider: "email" }] } } }) }));
jest.mock("../../../lib/push/switch", () => ({ ...jest.requireActual("../../../lib/push/switch"), pushOn: () => true }));
jest.mock("../../../lib/push/native", () => ({ nativePush: { available: () => true, platform: () => "android", permission: async () => process.env.UX_PERM ?? "granted", presented: async () => [] } }));
jest.mock("../../../lib/push/preferences", () => ({ ...jest.requireActual("../../../lib/push/preferences"), usePushPrefs: () => ({ data: { messages: true, games: true, bookings: true, lessons: false }, isLoading: false, isError: false }), useSetPushPrefs: () => ({ mutate: () => {}, isPending: false }) }));
jest.mock("../../../lib/myProfile", () => ({ ...jest.requireActual("../../../lib/myProfile"), useMyProfile: () => ({ data: { name: "Rana Khoury", phone: "+96170123456", sports: ["padel", "yoga", "swimming"] }, isError: false, fetchStatus: "idle" }), useSaveDetails: () => ({ isPending: false, mutateAsync: async () => ({}) }) }));
jest.mock("../../../lib/supabase", () => ({ supabase: { rpc: () => Object.assign(Promise.resolve({ data: null, error: null }), { setHeader: () => Promise.resolve({ data: null, error: null }) }), auth: { getSession: async () => ({ data: { session: { access_token: "t", user: { id: "me" } } }, error: null }), getUser: async () => ({ data: { user: { id: "me", identities: [{ provider: process.env.UX_APPLE ? "apple" : "email" }] } } }) } } }));
jest.mock("expo-router", () => ({ router: { push() {}, back() {}, replace() {} }, Stack: { Screen: () => null }, useLocalSearchParams: () => ({}) }));
import { View } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Text } from "../../../components/Text";
import { CONFIRM_TEXT, CONFIRM_TITLE } from "../../../lib/accountClosing";
import { tr } from "../../../lib/i18n";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en", w = Number(process.env.UX_W ?? 384);
const wrap = (el: React.ReactElement) => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: w, height: 854 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{el}</QueryClientProvider></SafeAreaProvider>;
const which = process.env.UX_WHICH ?? "";
(which === "notifications" ? it : it.skip)("notifications", async () => { const S = require("../../../app/notifications").default; await snapshot(`notifications${process.env.UX_PERM ?? ""}-${tag}-${lang}`, wrap(<S />), 200); });
(which === "sports" ? it : it.skip)("sports", async () => { const S = require("../../../app/my-details").default; await snapshot(`mysports-${tag}-${lang}`, wrap(<S />), 200); });
(which === "delete" ? it : it.skip)("delete", async () => { const { DeleteAccount } = require("../../../components/DeleteAccount"); await snapshot(`delete-${tag}-${lang}`, wrap(<View style={{ padding: 16, backgroundColor: "#F3F4F1", flex: 1 }}><DeleteAccount /></View>), 200); });
(which === "deletewarn" ? it : it.skip)("deletewarn", async () => {
  await snapshot(`deletewarn-${tag}-${lang}`, (
    <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 24 }}>
      <View style={{ backgroundColor: "#fff", borderRadius: 18, padding: 20, gap: 10 }}>
        <Text variant="strong">{tr(CONFIRM_TITLE)}</Text>
        <Text variant="secondary">{tr(CONFIRM_TEXT)}</Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 22, marginTop: 8 }}>
          <Text variant="strong" style={{ color: "#0B6B4F" }}>{tr("Keep my account")}</Text>
          <Text variant="strong" style={{ color: "#B3261E" }}>{tr("Delete my account")}</Text>
        </View>
      </View>
      <Text variant="caption" style={{ color: "#fff", marginTop: 10, textAlign: "center" }}>Preview of the system dialog (drawn by the phone on device)</Text>
    </View>
  ));
});
