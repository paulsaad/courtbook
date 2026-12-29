import { NOW } from "../fixtures";
const mockRows: unknown[] = [];
jest.mock("../../../components/RescheduleProposal", () => ({ RescheduleProposal: () => null }));
jest.mock("../../../components/ProposalsBanner", () => ({ ProposalsBanner: () => null }));
jest.mock("../../../components/PendingReservation", () => ({ PendingReservationBanner: () => null }));
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../../../lib/bookings", () => ({ ...jest.requireActual("../../../lib/bookings"),
  useAgenda: () => ({ data: mockRows, isPending: false, isError: false, isRefetching: false, fetchStatus: "idle", refetch: async () => {} }),
  useCourtTerms: () => ({ data: { b1: { price: 30, pay: "at_club", cutoffHours: 3 } } }) }));
import { SafeAreaProvider } from "react-native-safe-area-context";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en";
const H = 3600e3, D = 24 * H, now = NOW.getTime();
const at = (ms: number) => new Date(ms).toISOString();
const row = (o: object) => ({ kind: "booking", id: "b", start_at: at(now + 8 * H), end_at: at(now + 9 * H), club_name: "Batroun Padel Club", club_slug: "b", timezone: "Asia/Beirut", title: "Court 2", status: "confirmed", role: null, ...o });
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
const wrap = (B: any) => <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 384, height: 854 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }}><B /></SafeAreaProvider>;
it("bookings", async () => {
  mockRows.length = 0;
  mockRows.push(row({ id: "b1" }), row({ kind: "match", id: "g1", title: "Padel", status: "open", role: "accepted", start_at: at(now + 30 * H), end_at: at(now + 31 * H) }),
    row({ kind: "match", id: "g2", club_name: "Koura Tennis Courts", title: "Tennis", status: "open", role: "pending", start_at: at(now + 9 * D), end_at: at(now + 9 * D + H) }));
  await snapshot(`bookings-${tag}-${lang}`, wrap(require("../../../app/(tabs)/bookings").default), 100);
});
it("bookings-empty", async () => { mockRows.length = 0; await snapshot(`bookings-empty-${tag}-${lang}`, wrap(require("../../../app/(tabs)/bookings").default), 100); });
