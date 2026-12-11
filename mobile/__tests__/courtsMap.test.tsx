/**
 * WS1/WS3/WS4/WS7: the Courts map on the screen. The map is another view of the SAME Courts list (same query, same
 * filters); a marker opens the existing club page (no new booking route); stale answers, provider failure, missing
 * coordinates and players abroad are handled; panning sends nothing; the position is never sent or stored.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })), getSession: jest.fn(async () => ({ data: { session: null } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), navigate: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/courts", useLocalSearchParams: () => ({}), useFocusEffect: jest.fn() }));
jest.mock("expo-haptics", () => ({ selectionAsync: jest.fn(async () => {}), notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: "success" } }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-out" }) }));
const mockLoc = { point: { latitude: 33.8886, longitude: 35.4955 } };
jest.mock("expo-location", () => ({
  Accuracy: { Low: 2 },
  getForegroundPermissionsAsync: async () => ({ status: "granted", canAskAgain: true }),
  requestForegroundPermissionsAsync: async () => ({ status: "granted", canAskAgain: true }),
  getCurrentPositionAsync: async () => ({ coords: mockLoc.point }),
  hasServicesEnabledAsync: async () => true,
}));
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItemAsync: async (k: string) => mockStore.get(k) ?? null, setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); } }));

import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { router } from "expo-router";
import { supabase } from "../lib/supabase";
import Courts from "../app/(tabs)/courts";
import { __setSummaryFn } from "../lib/courtsList";
import { VIEW_KEY } from "../lib/clubMap";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { __maps } = require("react-native-maps");

const rpc = supabase.rpc as jest.Mock, from = supabase.from as jest.Mock;
const slot = (id: string, name: string, sport = "padel", free = 120) => ({ club_id: id, club_name: name, slug: id, town: "Town", district: null, price_from: 40, sports: [sport], slot_minutes: 30, min_minutes: 60, max_minutes: 120,
  service_fee_usd: 1, hold_minutes: 10, cancel_cutoff_hours: 6, timezone: "Asia/Beirut", court_id: `${id}-c`, court_name: "Court 1", court_sport: sport, start_at: "2099-11-24T16:00:00Z", free_minutes: free, is_demo: false });
let rows: Record<string, unknown[]> = {};
let delay: Record<string, number> = {};
let pointsFail = false;
const sent: unknown[] = [];
const POINTS = [{ id: "bey", lat: 33.8938, lng: 35.5018 }, { id: "tri", lat: 34.4367, lng: 35.8497 }, { id: "full", lat: 34.12, lng: 35.65 }];
function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
beforeEach(() => {
  __setSummaryFn(false);
  sent.length = 0; mockStore.clear(); pointsFail = false; delay = {};
  __maps.mounts = 0; __maps.readyNever = false; __maps.animations.length = 0;
  (router.push as jest.Mock).mockReset();
  rows = {
    all: [slot("bey", "Beirut Club"), slot("tri", "Tripoli Club", "tennis"), slot("full", "Full Club", "padel", 30), slot("nopoint", "Hill Club")],
    padel: [slot("bey", "Beirut Club"), slot("full", "Full Club", "padel", 30)],
    tennis: [slot("tri", "Tripoli Club", "tennis")],
  };
  rpc.mockReset().mockImplementation(async (fn: string, args?: { p_sport?: string | null }) => {
    sent.push([fn, args]);
    if (fn === "club_day_slots") {
      const k = args?.p_sport ?? "all";
      if (delay[k]) await new Promise((r) => setTimeout(r, delay[k]));
      return { data: rows[k] ?? [], error: null };
    }
    if (fn === "sports_catalogue" || fn === "active_sports") return { data: [{ code: "padel", name_en: "Padel" }, { code: "tennis", name_en: "Tennis" }], error: null };
    return { data: null, error: null };
  });
  from.mockReset().mockImplementation((t: string) => ({
    select: (cols: string) => ({
      eq: async (c: string, v: unknown) => { sent.push(["from", t, cols, c, v]); if (pointsFail) return { data: null, error: { message: "offline" } }; return { data: POINTS, error: null }; },
      in: async () => ({ data: [], error: null }),
      order: async () => ({ data: [{ code: "padel", name_en: "Padel", active: true }, { code: "tennis", name_en: "Tennis", active: true }], error: null }),
    }),
  }));
});
// the map takes the height the filters leave (onLayout); Jest has no layout, so the test gives it one
const layout = async () => { await fireEvent(await screen.findByTestId("map-area"), "layout", { nativeEvent: { layout: { width: 390, height: 520, x: 0, y: 0 } } }); return screen.findByTestId("rn-map"); };
const toMap = async () => { await fireEvent.press(await screen.findByRole("tab", { name: "Map" })); await layout(); };

describe("List/Map toggle", () => {
  it("the map shows the same clubs as the list query: free (Beirut, Tripoli) and without free times (Full); the choice is remembered, never a position", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    expect(screen.getByLabelText("Beirut Club, free times from 18:00")).toBeTruthy();
    expect(screen.getByLabelText("Full Club, no free times on this day")).toBeTruthy();
    expect(mockStore.get(VIEW_KEY)).toBe("map");
    expect([...mockStore.values()].join(" ")).not.toMatch(/\d{2}\.\d{2,}/);       // no coordinates stored anywhere
    expect(screen.getByTestId("map-unplaced")).toBeTruthy();                          // Hill Club has no map point
    await fireEvent.press(screen.getByTestId("map-unplaced"));
    expect(await screen.findByText("Hill Club")).toBeTruthy();                        // back in the list, reachable
  });
  it("opening the tab with Map remembered opens the map", async () => {
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    expect(await layout()).toBeTruthy();
  });
  it("rapid List/Map switching reads the list once and the club points once", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    for (let i = 0; i < 3; i++) { await toMap(); await fireEvent.press(screen.getByRole("tab", { name: "List" })); await screen.findByText("Beirut Club"); }
    expect(sent.filter((x) => (x as unknown[])[0] === "club_day_slots")).toHaveLength(1);
    expect(sent.filter((x) => (x as unknown[])[0] === "from")).toHaveLength(1);
  });
});

describe("preview and booking route", () => {
  it("a marker opens the preview; 'See times and book' opens the EXISTING club page with the same parameters as a list card; nothing is booked from the map", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    await fireEvent.press(screen.getByLabelText("Beirut Club, free times from 18:00"));
    expect(await screen.findByTestId("map-preview")).toBeTruthy();
    expect(screen.getByTestId("map-preview-free").props.children).toMatch(/court with free times · first at 18:00/);
    await fireEvent.press(screen.getByTestId("map-preview-open"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/club/[id]", params: { id: "bey", name: "Beirut Club", date: expect.any(String) } });
    expect(sent.map((x) => (x as unknown[])[0])).not.toEqual(expect.arrayContaining(["booking_quote", "reserve_quoted", "quote_price", "hold_slot"]));
    await fireEvent.press(screen.getByTestId("map-preview-close"));
    await waitFor(() => expect(screen.queryByTestId("map-preview")).toBeNull());
  });
  it("a club without free times says so and only offers to open the club", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    await fireEvent.press(screen.getByLabelText("Full Club, no free times on this day"));
    expect((await screen.findByTestId("map-preview-free")).props.children).toBe("No free times on this day");
    expect(screen.getByText("Open club")).toBeTruthy();
  });
});

describe("stale answers, failures, privacy", () => {
  it("switching sport while the first answer is still coming: the late answer never draws markers", async () => {
    mockStore.set(VIEW_KEY, "map");
    delay = { all: 300 };
    await render(wrap(<Courts />));
    await fireEvent.press(await screen.findByText("Tennis"));
    await layout();
    expect(await screen.findByLabelText("Tripoli Club, free times from 18:00")).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(screen.queryByLabelText("Beirut Club, free times from 18:00")).toBeNull();
    expect(screen.queryByLabelText("Full Club, no free times on this day")).toBeNull();
  });
  it("club locations fail to load: the map says so and offers the list", async () => {
    pointsFail = true;
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await fireEvent.press(await screen.findByText("Show the list"));
    expect(await screen.findByText("Beirut Club")).toBeTruthy();
  });
  it("the map provider never becomes ready (no tiles, no connection): after 15 s the list is shown with a note", async () => {
    jest.useFakeTimers();
    try {
      __maps.readyNever = true;
      mockStore.set(VIEW_KEY, "map");
      await render(wrap(<Courts />));
      await layout();
      await act(async () => { jest.advanceTimersByTime(15_100); });
      expect(await screen.findByTestId("map-failed")).toBeTruthy();
      expect(screen.queryByTestId("rn-map")).toBeNull();
    } finally { jest.useRealTimers(); }
  });
  it("panning and zooming send nothing to MatchSlot", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    const before = sent.length;
    await act(async () => { (__maps.lastProps.onRegionChangeComplete as (r: unknown) => void)({ latitude: 34, longitude: 35.7, latitudeDelta: 0.2, longitudeDelta: 0.2 }); });
    await fireEvent.press(screen.getByTestId("map-zoom-in"));
    await fireEvent.press(screen.getByTestId("map-zoom-out"));
    await fireEvent.press(screen.getByTestId("map-recenter"));
    expect(sent.length).toBe(before);
    expect(__maps.lastProps.showsUserLocation).toBe(false);                     // the provider never gets the position from the app
  });
  it("Near me on the map: the approximate point is drawn by the app, never sent; a player abroad sees all of Lebanon", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await fireEvent.press(screen.getByTestId("near-me"));
    await screen.findByText("Nearest first · straight-line distances");
    await toMap();
    expect(screen.getByLabelText("Your approximate location")).toBeTruthy();
    expect(JSON.stringify(sent)).not.toMatch(/33\.88|35\.49/);
    mockLoc.point = { latitude: 48.85, longitude: 2.35 };
  });
  it("abroad: no 'you are here', and the map says it shows all of Lebanon", async () => {
    mockLoc.point = { latitude: 48.85, longitude: 2.35 };
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await fireEvent.press(screen.getByTestId("near-me"));
    await act(async () => {});
    await toMap();
    expect(await screen.findByTestId("map-outside")).toBeTruthy();
    expect(screen.queryByLabelText("Your approximate location")).toBeNull();
    mockLoc.point = { latitude: 33.8886, longitude: 35.4955 };
  });
});
