import { NOW } from "../fixtures";
const mockAt = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 26, h - 2, m)).toISOString();
const mockSEL = process.env.UX_SEL === "1";
const mockSlots = (() => {
  const rows: object[] = [];
  for (const [cid, cname] of [["k1", "Court 1"], ["k2", "Court 2"], ["k3", "Court 3 (indoor)"]]) for (let h = 9; h <= 21; h++) for (const m of [0, 30])
    rows.push({ club_id: "c1", club_name: "Batroun Padel Club", slug: "batroun", town: "Batroun", district: "batroun", price_from: 30, sports: ["padel"], slot_minutes: 30, min_minutes: 60, max_minutes: 120,
      service_fee_usd: 1, hold_minutes: 10, cancel_cutoff_hours: 3, timezone: "Asia/Beirut", court_id: cid, court_name: cname, court_sport: "padel", start_at: mockAt(h, m),
      free_minutes: (h * 7 + m + cid.length) % 5 === 0 ? 0 : 120, is_demo: false });
  return rows;
})();
const mockInfo = { club: { id: "c1", name: "Batroun Padel Club", timezone: "Asia/Beirut", open_time: "08:00", close_time: "23:00", slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 120, cancel_cutoff_hours: 3, booking_window_days: 14, service_fee_usd: 1, payment_mode: "pay_at_club", location_url: null, lat: 34.25, lng: 35.66, description: "Three padel courts by the sea, two outdoor and one covered. Founded in 2019 by local players, the club runs beginner clinics every Saturday morning, a mixed league on weekday evenings and a junior programme during school holidays. Equipment can be rented at the front desk.", arrival_notes: "Parking behind the club.", address: "Main road, Batroun", cover_url: null, is_demo: false, town: { name_en: "Batroun" }, parking: true, showers: true, cafe: true, lights: true, equipment_rental: true, lockers: false, wifi: true, accessible: false },
  courts: [{ id: "k1", name: "Court 1", sport: "padel", surface: "artificial grass" }, { id: "k2", name: "Court 2", sport: "padel", surface: "artificial grass" }, { id: "k3", name: "Court 3 (indoor)", sport: "padel", surface: "artificial grass" }],
  rules: [{ start_time: "08:00", end_time: "17:00", price_usd: 30, label: null, court_id: null }, { start_time: "17:00", end_time: "23:00", price_usd: 40, label: "Evening", court_id: null }], gallery: [], logo: null, contact: { contact_phone: "+961 70 000 000", contact_email: null } };
const mockOk = (data: unknown) => ({ data, isSuccess: true, isPending: false, isError: false, isFetching: false, fetchStatus: "idle", status: "success", dataUpdatedAt: Date.now(), refetch: async () => ({}) });
jest.mock("expo-router", () => ({ router: { push() {}, replace() {}, back() {}, navigate() {} }, Stack: { Screen: () => null }, useFocusEffect: () => {}, useLocalSearchParams: () => ({ id: "c1", ...(mockSEL ? { at: mockAt(18) } : {}), ...(process.env.UX_TAB ? { tab: process.env.UX_TAB } : {}) }), useRouter: () => ({ push() {}, back() {} }), Link: ({ children }: any) => children }));
jest.mock("../../../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me", email: "p@example.com" } } }) }));
jest.mock("../../../lib/sportNames", () => (process.env.UX_CAT === "12" ? jest.requireActual("../../../lib/sportNames") : { ...jest.requireActual("../../../lib/sportNames"), useSportName: () => (c: string) => c[0].toUpperCase() + c.slice(1) }));
jest.mock("../../../lib/clubInfo", () => ({ ...jest.requireActual("../../../lib/clubInfo"), useClubInfo: () => mockOk(mockInfo), useClubCovers: () => mockOk(new Map()), useClubLogos: () => mockOk(new Map()) }));
jest.mock("../../../lib/queries", () => ({ ...jest.requireActual("../../../lib/queries"), useClubDaySlots: () => mockOk(mockSlots), useActiveHold: () => mockOk(null), useClubPayment: () => mockOk({ mode: process.env.UX_MODE ?? "at_desk", fee: 1, holdMinutes: 10 }), useQuote: () => mockOk(Number(process.env.UX_PRICE ?? 30)), useTilePrices: () => mockOk(new Map()) }));
jest.mock("../../../lib/myProfile", () => ({ ...jest.requireActual("../../../lib/myProfile"), useMyProfile: () => mockOk({ full_name: "Paul", phone: "+96170000000" }) }));
jest.mock("../../../lib/online", () => ({ useOnline: () => true }));
// UX_FEEON=1: preview the fee club (fee_online with in-app fee payments on), which this build does not ship
jest.mock("../../../lib/payments", () => ({ ...jest.requireActual("../../../lib/payments"), FEE_PAYMENTS_ON: process.env.UX_FEEON === "1" }));
jest.mock("../../../components/game/ClubGames", () => ({ ClubGames: () => null }));
jest.mock("../../../components/ClubCoachesLink", () => ({ ClubCoachesLink: () => null }));
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { snapshot } from "../render";
const tag = process.env.UX_TAG ?? "now", lang = process.env.UX_LANG ?? "en";
beforeAll(() => { jest.useFakeTimers({ now: NOW, advanceTimers: true }); });
it("club", async () => {
  const C = require("../../../app/club/[id]").default;
  await snapshot(`club${mockSEL ? "sel" : ""}${process.env.UX_TAB ?? ""}${process.env.UX_MODE ?? ""}${process.env.UX_PRICE ? "p" + process.env.UX_PRICE : ""}-${tag}-${lang}`, <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } })}><SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 384, height: 854 }, insets: { top: 24, left: 0, right: 0, bottom: 0 } }}><C /></SafeAreaProvider></QueryClientProvider>, 200);
});
