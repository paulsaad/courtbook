/**
 * Club Info quick stats on screen (Paul, 4 Dec): opening hours, play window and cancellation are never cut.
 * No figure or label is limited to one line or shrunk; text wraps naturally. Large text or a narrow screen
 * puts one stat per row. Normal and enlarged text sizes.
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
const STATS = ["08:00–23:00", "1–2 h", "6 h before", "Open daily", "Play window"];
const whole = (t: string) => {
  const p = screen.getByText(t).props;
  expect(p.numberOfLines).toBeUndefined();
  expect(p.adjustsFontSizeToFit).toBeUndefined();
};

describe("quick stats are never cut", () => {
  afterEach(() => { dims.width = 393; dims.fontScale = 1; });

  test.each([[393, 1], [375, 1], [393, 1.1], [393, 1.2]])("%d pt at ×%d text: three columns, every figure and label whole", async (w, scale) => {
    dims.width = w; dims.fontScale = scale;
    await show(data());
    STATS.forEach(whole);
    expect(screen.getByLabelText("Open daily: 08:00–23:00")).toBeTruthy();
  });

  test.each([[393, 1.3], [384, 1.6], [320, 1]])("%d pt at ×%d text: one stat per row, every figure and label whole", async (w, scale) => {
    dims.width = w; dims.fontScale = scale;
    await show(data());
    STATS.forEach(whole);
    expect(screen.getByLabelText("Play window: 1–2 h")).toBeTruthy();
  });

  test("a 48 h cancellation rule: the figure is whole", async () => {
    await show(data({ cancel_cutoff_hours: 48 }));
    whole("48 h before");
  });
});
