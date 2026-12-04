/**
 * Club Info quick stats on screen (Paul, 4 Dec). Three columns only when the figures fit (≥ 80 %, never
 * "…"); otherwise one row per stat with nothing limited to one line. Normal and enlarged text sizes.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null }, useFocusEffect: jest.fn() }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("../lib/sportNames", () => ({ useSportName: () => (c: string) => c }));
const dims = { width: 393, height: 852, scale: 3, fontScale: 1 };
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({ __esModule: true, default: () => dims }));

import { render, screen } from "@testing-library/react-native";
import { ClubInfoView } from "../components/ClubInfoView";
import type { ClubInfo } from "../lib/clubInfo";

const club = {
  id: "club-1", name: "Batroun Padel & Tennis Club", timezone: "Asia/Beirut", open_time: "08:00:00", close_time: "23:00:00",
  slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 120, cancel_cutoff_hours: 6, booking_window_days: 14,
  service_fee_usd: "1.00", payment_mode: "at_desk", location_url: null, lat: null, lng: null, description: null,
  arrival_notes: null, address: null, cover_url: null, is_demo: true, town: { name_en: "Batroun" },
} as unknown as ClubInfo["club"];
const data = (over: Partial<ClubInfo["club"]> = {}): ClubInfo => ({ club: { ...club, ...over }, courts: [], rules: [], gallery: [], contact: null });
const show = async (d: ClubInfo) => render(<ClubInfoView query={{ data: d, isPending: false, isError: false, error: null, refetch: () => {} }} onBook={() => {}} />);
const figure = (text: string) => screen.getByText(text).props;

describe("quick stats never cut a figure", () => {
  afterEach(() => { dims.width = 393; dims.fontScale = 1; });

  test("iPhone 15, normal text: the approved three-column row, figures shrink at most to 80 %", async () => {
    await show(data());
    for (const t of ["08:00–23:00", "1–2 h", "6 h before"]) {
      expect(figure(t).numberOfLines).toBe(1);
      expect(figure(t).minimumFontScale).toBe(0.8);
    }
  });

  test.each([[393, 1.2], [393, 1.3], [384, 1.6], [360, 1]])("%d pt at ×%d text: one row per stat, figures free to wrap", async (w, scale) => {
    dims.width = w; dims.fontScale = scale;
    await show(data());
    for (const t of ["08:00–23:00", "1–2 h", "6 h before"]) {
      expect(figure(t).numberOfLines).toBeUndefined();
      expect(figure(t).adjustsFontSizeToFit).toBeUndefined();
    }
    expect(screen.getByLabelText("Open daily: 08:00–23:00")).toBeTruthy();
  });

  test("a 48 h cancellation rule at normal text: one row per stat", async () => {
    await show(data({ cancel_cutoff_hours: 48 }));
    expect(figure("48 h before").numberOfLines).toBeUndefined();
  });
});
