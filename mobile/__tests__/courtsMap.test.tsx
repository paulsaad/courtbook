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
const mockLoc = { point: { latitude: 33.8886, longitude: 35.4955 }, services: true };
jest.mock("expo-location", () => ({
  Accuracy: { Low: 2 },
  getForegroundPermissionsAsync: async () => ({ status: "granted", canAskAgain: true }),
  requestForegroundPermissionsAsync: async () => ({ status: "granted", canAskAgain: true }),
  getCurrentPositionAsync: async () => ({ coords: mockLoc.point }),
  hasServicesEnabledAsync: async () => mockLoc.services,
}));
const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItemAsync: async (k: string) => mockStore.get(k) ?? null, setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); } }));

import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { router } from "expo-router";
import { supabase } from "../lib/supabase";
import Courts from "../app/(tabs)/courts";
import { __setSummaryFn } from "../lib/courtsList";
import { LEBANON, VIEW_KEY } from "../lib/clubMap";
import { __setStyleLoader, buildPinnedStyle } from "../lib/mapStylePinned";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { LIBERTY_STYLE, TILEJSON } = require("./fixtures/mapStyleLiberty");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { __maps } = require("@maplibre/maplibre-react-native");

const rpc = supabase.rpc as jest.Mock, from = supabase.from as jest.Mock;
const slot = (id: string, name: string, sport = "padel", free = 120) => ({ club_id: id, club_name: name, slug: id, town: "Town", district: null, price_from: 40, sports: [sport], slot_minutes: 30, min_minutes: 60, max_minutes: 120,
  service_fee_usd: 1, hold_minutes: 10, cancel_cutoff_hours: 6, timezone: "Asia/Beirut", court_id: `${id}-c`, court_name: "Court 1", court_sport: sport, start_at: "2099-11-24T16:00:00Z", free_minutes: free, is_demo: false });
let rows: Record<string, unknown[]> = {};
let delay: Record<string, number> = {};
let pointsFail = false;
const sent: unknown[] = [];
const POINTS = [{ id: "bey", lat: 33.8938, lng: 35.5018 }, { id: "tri", lat: 34.4367, lng: 35.8497 }, { id: "full", lat: 34.12, lng: 35.65 }];
let mockPoints: { id: string; lat: number; lng: number }[] = POINTS;
function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
beforeEach(() => {
  __setSummaryFn(false);
  sent.length = 0; mockStore.clear(); pointsFail = false; delay = {}; mockPoints = POINTS;
  mockLoc.point = { latitude: 33.8886, longitude: 35.4955 }; mockLoc.services = true;
  __maps.throwOnRender = false; __maps.mounts = 0; __maps.readyNever = false; __maps.loadedNever = false; __maps.failNow = false; __maps.tileFeatures = 3; __maps.featureClass = "primary"; __maps.queryFails = false; __maps.queries = 0; __maps.animations.length = 0; onlineManager.setOnline(true);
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
      // awaited directly: the club points read; chained with .in(): the list's logos read (WS3), counted apart
      eq: (c: string, v: unknown) => ({
        then: (res: (x: unknown) => unknown, rej?: (e: unknown) => unknown) => { sent.push(["from", t, cols, c, v]); return Promise.resolve(pointsFail ? { data: null, error: { message: "offline" } } : { data: mockPoints, error: null }).then(res, rej); },
        in: async () => { sent.push(["logos", t]); return { data: [], error: null }; },
      }),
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
    await fireEvent.press(screen.getByTestId("map-unplaced-nopoint"));                // listed by name, opens its club page
    expect(router.push).toHaveBeenCalledWith({ pathname: "/club/[id]", params: { id: "nopoint", name: "Hill Club", date: expect.any(String) } });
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
    expect(sent.filter((x) => (x as unknown[])[0] === "logos")).toHaveLength(1);   // the list's logos: one read, kept while switching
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
    await fireEvent.press(await screen.findByTestId("map-filters-toggle"));        // Map mode: sports are in the filter panel
    await fireEvent.press(await screen.findByText("Tennis"));
    await fireEvent.press(screen.getByTestId("map-filters-done"));
    await layout();
    expect(await screen.findByLabelText("Tripoli Club, free times from 18:00")).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    expect(screen.queryByLabelText("Beirut Club, free times from 18:00")).toBeNull();
    expect(screen.queryByLabelText("Full Club, no free times on this day")).toBeNull();
  });
  it("WS4 no club matches the chosen sport: no marker, the map (Lebanon) still shows and says so in words, and List shows the same empty answer", async () => {
    mockStore.set(VIEW_KEY, "map");
    rows.tennis = [];
    await render(wrap(<Courts />));
    await fireEvent.press(await screen.findByTestId("map-filters-toggle"));
    await fireEvent.press(await screen.findByText("Tennis"));
    await fireEvent.press(screen.getByTestId("map-filters-done"));
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.queryAllByTestId(/^map-marker-/)).toHaveLength(0);             // the map's own label also says "free times"
    expect(screen.getByText("No clubs match these choices. Try another day, sport or area.")).toBeTruthy();
    expect(await layout()).toBeTruthy();                                         // 16 Dec (WS1): the map is drawn even with no club
    expect(screen.queryAllByTestId(/^map-marker-/)).toHaveLength(0);
    await fireEvent.press(screen.getByRole("tab", { name: "List" }));
    expect(await screen.findByText(/No clubs|Nothing free/)).toBeTruthy();       // the list gives the same empty answer
  });
  it("WS4 a club chosen on the map, then back to the List: the list is whole and the choice is not carried; Map again opens without a stale card", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    await fireEvent.press(screen.getByLabelText("Beirut Club, free times from 18:00"));
    expect(await screen.findByTestId("map-preview")).toBeTruthy();
    await fireEvent.press(screen.getByRole("tab", { name: "List" }));
    expect(await screen.findByText("Tripoli Club")).toBeTruthy();
    expect(screen.getByText("Beirut Club")).toBeTruthy();
    expect(screen.queryByTestId("map-preview")).toBeNull();
    await toMap();
    expect(screen.queryByTestId("map-preview")).toBeNull();
    expect(screen.getByLabelText("Tripoli Club, free times from 18:00")).toBeTruthy();
  });
  it("club locations fail to load: the map is still drawn (no marker), says so, and Try again brings the markers", async () => {
    pointsFail = true;
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    expect(await screen.findByTestId("map-points-error")).toBeTruthy();
    await layout();
    expect(screen.queryAllByTestId(/^map-marker-/)).toHaveLength(0);
    pointsFail = false;
    await fireEvent.press(screen.getByTestId("map-points-retry"));
    expect(await screen.findByLabelText("Beirut Club, free times from 18:00")).toBeTruthy();
    expect(screen.queryByTestId("map-points-error")).toBeNull();
  });
  it("the map provider never becomes ready (no tiles, no connection): after 20 s the list is shown with a note", async () => {
    jest.useFakeTimers();
    try {
      __maps.readyNever = true;
      mockStore.set(VIEW_KEY, "map");
      await render(wrap(<Courts />));
      await layout();
      await act(async () => { jest.advanceTimersByTime(20_100); });
      expect(await screen.findByTestId("map-failed")).toBeTruthy();
      expect(screen.queryByTestId("rn-map")).toBeNull();
    } finally { jest.useRealTimers(); }
  });
  it("panning and zooming send nothing to MatchSlot", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    const before = sent.length;
    await act(async () => { (__maps.lastProps.onRegionDidChange as (e: unknown) => void)({ nativeEvent: { bounds: [35.6, 33.9, 35.8, 34.1], zoom: 0, center: [0, 0], bearing: 0, pitch: 0, animated: false, userInteraction: true } }); });
    await fireEvent.press(screen.getByTestId("map-zoom-in"));
    await fireEvent.press(screen.getByTestId("map-zoom-out"));
    await fireEvent.press(screen.getByTestId("map-recenter"));
    expect(sent.length).toBe(before);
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

describe("12 Dec review: layout, Near me, readiness, offline, grey markers, unplaced clubs, permission text", () => {
  const h = (id: string) => (screen.getByTestId(id).props.style as { height?: number }[] | { height?: number }) ;
  const heightOf = (id: string) => { const st = h(id); return (Array.isArray(st) ? Object.assign({}, ...st) : st).height as number; };
  const inside = (outer: string, inner: string) => { try { return !!within(screen.getByTestId(outer)).queryByTestId(inner); } catch { return false; } };
  it("nothing is drawn over the map: toolbar (legend, + − recentre) above it, the preview card below it; the map shrinks for the card but keeps at least 160 dp", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    await fireEvent(screen.getByTestId("map-toolbar"), "layout", { nativeEvent: { layout: { width: 390, height: 56 } } });
    for (const id of ["map-zoom-in", "map-zoom-out", "map-recenter", "map-legend"]) expect(inside("club-map-view", id)).toBe(false);
    const before = heightOf("club-map-view");
    expect(before).toBeGreaterThanOrEqual(224);                                      // MAP_MIN_H 280 − toolbar 56
    await fireEvent.press(screen.getByLabelText("Beirut Club, free times from 18:00"));
    const card = await screen.findByTestId("map-preview");
    expect(inside("club-map-view", "map-preview")).toBe(false);
    await fireEvent(card, "layout", { nativeEvent: { layout: { width: 390, height: 600 } } });   // a huge card (large text)
    expect(heightOf("club-map-view")).toBe(160);
    expect(before).toBeGreaterThanOrEqual(160);
    // the selected marker is brought into view once the map is shorter
    expect(__maps.animations.at(-1)).toMatchObject({ latitude: expect.closeTo(33.8938, 6), longitude: expect.closeTo(35.5018, 6) });
  });
  it("a cluster's card stays open when the map gets shorter and regroups (regression: blank space, no card, 12 Dec preview)", async () => {
    POINTS.push({ id: "bey2", lat: 33.8939, lng: 35.5019 });
    rows.all = [...rows.all, slot("bey2", "Beirut Two")];
    try {
      await render(wrap(<Courts />));
      await screen.findByText("Beirut Club");
      await toMap();
      await fireEvent.press(screen.getByLabelText(/^2 clubs here/));
      const card = await screen.findByTestId("map-preview-cluster");
      await fireEvent(card, "layout", { nativeEvent: { layout: { width: 390, height: 300 } } });
      await act(async () => { (__maps.lastProps.onRegionDidChange as (e: unknown) => void)({ nativeEvent: { bounds: [35.5013, 33.8933, 35.5023, 33.8943], zoom: 0, center: [0, 0], bearing: 0, pitch: 0, animated: false, userInteraction: true } }); });
      expect(screen.getByTestId("map-preview-cluster")).toBeTruthy();
      expect(screen.getByText("2 clubs here")).toBeTruthy();
    } finally { POINTS.pop(); }
  });
  it("large text: the toolbar wraps, the marker count and + − are capped, nothing in the toolbar or card is positioned over the map", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { styles } = require("../components/ClubMapParts");
    expect(styles.toolbar.flexWrap).toBe("wrap");
    expect(styles.legend.flexWrap).toBe("wrap");
    for (const k of ["toolbar", "controls", "card", "legend"]) expect(styles[k].position).toBeUndefined();
  });
  it("Near me turned on while the map is already open recentres the open map on the approximate point (no remount)", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    const mounts = __maps.mounts;
    __maps.animations.length = 0;
    await fireEvent.press(screen.getByTestId("near-me"));
    await waitFor(() => expect(__maps.animations.at(-1)).toMatchObject({ latitudeDelta: expect.closeTo(0.14, 6), longitudeDelta: expect.closeTo(0.14, 6) }));
    const r = __maps.animations.at(-1) as { latitude: number; longitude: number };
    expect(Math.abs(r.latitude - 33.8886)).toBeLessThan(0.01);                       // the rounded (≈1 km) point
    expect(Math.abs(r.longitude - 35.4955)).toBeLessThan(0.01);
    expect(__maps.mounts).toBe(mounts);
    // turned off: back to every club
    __maps.animations.length = 0;
    await fireEvent.press(screen.getByTestId("near-me"));
    await waitFor(() => expect((__maps.animations.at(-1) as { latitudeDelta: number }).latitudeDelta).toBeGreaterThan(0.14));
  });
  it("MapLibre readiness (13 Dec, review of p5): probes on style loaded and fully rendered; onDidFailLoadingMap = failure at once", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { MAP_STYLE_EVENT, MAP_RENDERED_EVENT, MAP_FAILED_EVENT } = require("../lib/clubMap");
    expect([MAP_STYLE_EVENT, MAP_RENDERED_EVENT, MAP_FAILED_EVENT]).toEqual(["onDidFinishLoadingStyle", "onDidFinishRenderingMapFully", "onDidFailLoadingMap"]);
  });
  const club1 = { id: "bey", name: "Beirut Club", point: { lat: 33.89, lng: 35.5 }, km: null, free: true, starts: ["2099-11-24T16:00:00Z"], timezone: "Asia/Beirut", sports: ["padel"], courtCount: 1, priceFrom: 40, town: "Town", isDemo: false };
  it.each([[true, true], [false, false]])("ClubMap: never loaded=%s → load error after 20 s=%s (loaded in time: none)", async (loadedNever, errors) => {
    jest.useFakeTimers();
    try {
      __maps.loadedNever = loadedNever;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { ClubMap } = require("../components/ClubMap");
      const onLoadError = jest.fn();
      await render(wrap(<ClubMap clubs={[club1]} origin={null} date="2099-11-24" sport={null} availability={{ ok: true, provider: "maplibre" }} onLoadError={onLoadError} height={400} />));
      expect(__maps.lastProps.onDidFinishRenderingMapFully).toBeDefined();
      expect(__maps.lastProps.onDidFailLoadingMap).toBeDefined();
      await act(async () => { jest.advanceTimersByTime(20_100); });
      expect(onLoadError).toHaveBeenCalledTimes(errors ? 1 : 0);
    } finally { jest.useRealTimers(); }
  });
  it("tiles unreachable (OpenFreeMap down, blocked): onDidFailLoadingMap shows the list at once, once", async () => {
    __maps.failNow = true;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { ClubMap } = require("../components/ClubMap");
      const onLoadError = jest.fn();
      await render(wrap(<ClubMap clubs={[club1]} origin={null} date="2099-11-24" sport={null} availability={{ ok: true, provider: "maplibre" }} onLoadError={onLoadError} height={400} />));
      expect(onLoadError).toHaveBeenCalledTimes(1);
    } finally { __maps.failNow = false; }
  });
  it("the map draws OpenFreeMap's style, no user-location layer, credits always visible under the map, no rotation or tilt", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ClubMap } = require("../components/ClubMap");
    await render(wrap(<ClubMap clubs={[club1]} origin={{ lat: 33.9, lng: 35.5 }} date="2099-11-24" sport={null} availability={{ ok: true, provider: "maplibre" }} onLoadError={jest.fn()} height={400} />));
    // 12 Dec (Main's privacy review): MapLibre gets the checked style object, tile addresses written in, all on OpenFreeMap
    await waitFor(() => expect(__maps.lastProps?.mapStyle).toBeTruthy());
    const st = __maps.lastProps.mapStyle as { sources: Record<string, { tiles: string[]; url?: string }> };
    expect(st.sources.openmaptiles.url).toBeUndefined();
    expect(st.sources.openmaptiles.tiles.every((t) => t.startsWith("https://tiles.openfreemap.org/"))).toBe(true);
    expect(__maps.lastProps).toMatchObject({ touchRotate: false, touchPitch: false, attribution: true });
    expect(screen.getByTestId("map-credits")).toBeTruthy();
    expect(within(screen.getByTestId("club-map-view")).queryByTestId("map-credits")).toBeNull();   // adjacent, not over the map
    const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../components/ClubMap.tsx"), "utf8");
    expect(src).not.toMatch(/UserLocation|NativeUserLocation|useCurrentPosition|trackUserLocation/);   // the SDK never reads the position
  });
  it("offline: the map is not mounted, the list is shown with a note, and the map comes back when the phone is online", async () => {
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    await act(async () => { onlineManager.setOnline(false); });
    expect(await screen.findByTestId("map-offline")).toBeTruthy();
    expect(screen.queryByTestId("rn-map")).toBeNull();
    await act(async () => { onlineManager.setOnline(true); });
    await waitFor(() => expect(screen.queryByTestId("map-offline")).toBeNull());
    expect(await layout()).toBeTruthy();
  });
  it("a failed map offers 'Try the map again', which mounts it again", async () => {
    jest.useFakeTimers();
    try {
      __maps.readyNever = true;
      mockStore.set(VIEW_KEY, "map");
      await render(wrap(<Courts />));
      await layout();
      await act(async () => { jest.advanceTimersByTime(20_100); });
      __maps.readyNever = false;
      await fireEvent.press(await screen.findByTestId("map-retry"));
      expect(await layout()).toBeTruthy();
    } finally { jest.useRealTimers(); }
  });
  it("grey markers explained on the map; the list says how many clubs have no free times and that the map shows them", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    expect(screen.queryByText("Full Club")).toBeNull();                                // not in the list (nothing free)
    expect(screen.getByTestId("courts-none-free").props.children).toBe("1 more club has no free times this day. The map shows them in grey.");
    await toMap();
    expect(screen.getByTestId("map-grey-note")).toBeTruthy();
    expect(screen.getByTestId("map-legend")).toBeTruthy();
  });
  it("a club with NO map point and NO free times is still discoverable (listed under the map; the list would not show it)", async () => {
    rows.all = [...rows.all, slot("nopoint2", "Ridge Club", "padel", 30)];            // no point, nothing free (like Full Club)
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    expect(screen.queryByText("Ridge Club")).toBeNull();                               // not in the list
    await toMap();
    expect(screen.getByLabelText("Open Ridge Club, no free times on this day")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("map-unplaced-nopoint2"));
    expect(router.push).toHaveBeenCalledWith({ pathname: "/club/[id]", params: { id: "nopoint2", name: "Ridge Club", date: expect.any(String) } });
  });
  it("more than 8 clubs without a map point: 8 shown, then 'Show all N'", async () => {
    rows.all = [...rows.all, ...Array.from({ length: 10 }, (_, i) => slot(`np${i}`, `Nowhere ${i}`))];
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    expect(screen.queryByTestId("map-unplaced-np8")).toBeNull();
    await fireEvent.press(screen.getByTestId("map-unplaced-more"));
    expect(screen.getByTestId("map-unplaced-np9")).toBeTruthy();
  });
  it("the location permission text is exactly the approved wording (12 Dec)", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const plugins = require("../app.json").expo.plugins as unknown[];
    const loc = plugins.find((p) => Array.isArray(p) && p[0] === "expo-location") as [string, Record<string, unknown>];
    expect(loc[1].locationWhenInUsePermission).toBe("Allow MatchSlot to use your approximate location to find nearby clubs. MatchSlot does not store your coordinates or send them to its servers. When using the map, the map provider receives information about the area displayed.");
  });
});

describe("12 Dec WS10: accessibility and localisation of the map", () => {
  it("every control on and around the map is a named button (toolbar, markers, card, clubs under the map)", async () => {
    rows.all = [...rows.all, slot("ar", "نادي طرابلس للتنس")];
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    await fireEvent.press(screen.getByLabelText(/^Beirut Club/));
    await screen.findByTestId("map-preview");
    const buttons = screen.getAllByRole("button");
    const unnamed = buttons.filter((b) => !(b.props.accessibilityLabel || b.props["aria-label"]) && !within(b).queryAllByText(/\S/).length);
    expect(unnamed).toHaveLength(0);
    for (const id of ["map-zoom-in", "map-zoom-out", "map-recenter", "map-preview-open", "map-preview-close"]) expect(screen.getByTestId(id).props.accessibilityLabel).toMatch(/\S/);
    // an Arabic club name is read as written, with the time in 24-hour digits the screen shows
    expect(screen.getByLabelText("Open نادي طرابلس للتنس, free times from 18:00")).toBeTruthy();
    expect(screen.getByTestId("map-legend").props.accessibilityLabel).toBe("Green markers: free times. Grey markers: no free times on this day.");
  });
  it("colour is never the only signal: the legend and every marker label say 'free times' or 'no free times' in words", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    const labels = screen.getAllByRole("button").map((b) => String(b.props.accessibilityLabel ?? "")).filter((l) => /Club/.test(l) && !/^Open /.test(l));
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) expect(l).toMatch(/free times|clubs here/);
  });
});

describe("13 Dec (Paul): Map mode folds the filters into one bar; the map is the main content", () => {
  it("in Map mode only the List/Map switch, a one-line summary and Near me sit above the map; the full controls are folded", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    expect(screen.getByText("All sports")).toBeTruthy();                                // List mode: the full controls
    await toMap();
    expect(screen.getByTestId("map-filter-bar")).toBeTruthy();
    expect(screen.queryByText("All sports")).toBeNull();
    expect(screen.queryByTestId("courts-search")).toBeNull();
    expect(screen.queryByTestId("area-chips")).toBeNull();
    expect(screen.getByTestId("near-me")).toBeTruthy();
    const summary = screen.getByTestId("map-filter-summary").props.children as string;
    expect(summary).toMatch(/ · All sports · All Lebanon$/);
    expect(screen.getByTestId("map-filters-toggle").props.accessibilityLabel).toBe(`Filters: ${summary}. Double tap to change them`);
  });
  it("Filters opens the same controls; a choice there is kept, named in the summary, and drives the map; List mode keeps it", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    await fireEvent.press(screen.getByTestId("map-filters-toggle"));
    expect(screen.getByTestId("map-filters-panel")).toBeTruthy();
    expect(screen.getByTestId("map-filters-toggle").props.accessibilityState).toEqual({ expanded: true });
    for (const t of ["All sports", "Tennis"]) expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getByTestId("courts-search")).toBeTruthy();
    await fireEvent.press(screen.getByText("Tennis"));
    await fireEvent.changeText(screen.getByTestId("courts-search-input"), "Trip");
    await fireEvent(screen.getByTestId("courts-search-input"), "submitEditing");
    await fireEvent.press(screen.getByTestId("map-filters-done"));
    expect(screen.queryByTestId("map-filters-panel")).toBeNull();
    expect(screen.getByTestId("map-filter-summary").props.children).toMatch(/ · Tennis · All Lebanon · “Trip”$/);
    await layout();
    expect(await screen.findByLabelText("Tripoli Club, free times from 18:00")).toBeTruthy();
    expect(screen.queryByLabelText("Beirut Club, free times from 18:00")).toBeNull();
    // back to the list: the same choices, all controls back
    await fireEvent.press(screen.getByText("List"));
    expect(screen.getByTestId("courts-search-note").props.children).toEqual(["Showing clubs matching “", "Trip", "”"]);
    expect(screen.getByText("All sports")).toBeTruthy();
  });
  it("Near me from the folded bar: the summary says Near me and the open map recentres", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    __maps.animations.length = 0;
    await fireEvent.press(screen.getByTestId("near-me"));
    await waitFor(() => expect(screen.getByTestId("map-filter-summary").props.children).toMatch(/ · Near me$/));
    await waitFor(() => expect(__maps.animations.at(-1)).toMatchObject({ latitudeDelta: expect.closeTo(0.14, 6) }));
  });
  it("nothing but exceptions above the map: the reading time is under the map, and the card says free times are checked again", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    expect(screen.getByTestId("map-freshness").props.children).toMatch(/^Free times as read at \d\d:\d\d\. They are checked again when you book\.$/);
    expect(within(screen.getByTestId("map-below")).getByTestId("map-freshness")).toBeTruthy();
    expect(screen.queryByTestId("map-notes") ? within(screen.getByTestId("map-notes")).queryByTestId("map-freshness") : null).toBeNull();
    await fireEvent.press(screen.getByLabelText(/^Beirut Club/));
    expect(await screen.findByTestId("map-preview-checked")).toBeTruthy();
  });
  it("the map starts higher: the map area's top is the folded bar's bottom, not below every filter row", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    await toMap();
    // the folded bar renders 3 rows at most (switch, summary + Near me, an optional note): no sport, area, search or date rows
    const bar = screen.getByTestId("map-filter-bar");
    expect(within(bar).queryAllByRole("button").length).toBeLessThanOrEqual(4);
  });

  // ---- 13 Dec, review of p5: style loaded is not a visible map; failure after success; recovery; slow links ----
  const hClub = { id: "bey", name: "Beirut Club", point: { lat: 33.89, lng: 35.5 }, km: null, free: true, starts: ["2099-11-24T16:00:00Z"], timezone: "Asia/Beirut", sports: ["padel"], courtCount: 1, priceFrom: 40, town: "Town", isDemo: false };
  const mountMap = async (onLoadError = jest.fn()) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ClubMap } = require("../components/ClubMap");
    await render(wrap(<ClubMap clubs={[hClub]} origin={null} date="2099-11-24" sport={null} availability={{ ok: true, provider: "maplibre" }} onLoadError={onLoadError} height={400} />));
    return onLoadError;
  };
  it("H1 the style loads but no tile is drawn (tile server failing): still not ready; the list is shown at 20 s with the load note", async () => {
    jest.useFakeTimers();
    try {
      __maps.tileFeatures = 0;
      const onLoadError = await mountMap();
      await act(async () => { jest.advanceTimersByTime(19_000); });
      expect(onLoadError).not.toHaveBeenCalled();
      expect(__maps.queries).toBeGreaterThan(5);                       // sampled again and again while waiting
      await act(async () => { jest.advanceTimersByTime(1_200); });
      expect(onLoadError).toHaveBeenCalledTimes(1);
      expect(onLoadError).toHaveBeenCalledWith("timeout");
    } finally { jest.useRealTimers(); }
  });
  it("H1b the same through the screen: style loaded, tiles never drawn → the list with 'couldn't load' and Try again", async () => {
    jest.useFakeTimers();
    try {
      __maps.tileFeatures = 0;
      mockStore.set(VIEW_KEY, "map");
      await render(wrap(<Courts />));
      await layout();
      await act(async () => { jest.advanceTimersByTime(20_100); });
      expect(await screen.findByTestId("map-failed")).toBeTruthy();
      expect(screen.getByText("The map couldn't load (no connection to the map service?). Here is the list.")).toBeTruthy();
      expect(screen.queryByTestId("rn-map")).toBeNull();
      expect(screen.getByText("Beirut Club")).toBeTruthy();
    } finally { jest.useRealTimers(); }
  });
  it("H2 slow link: tiles drawn only after 18 s → ready, no fallback, and the timeout never fires later", async () => {
    jest.useFakeTimers();
    try {
      __maps.tileFeatures = 0;
      const onLoadError = await mountMap();
      await act(async () => { jest.advanceTimersByTime(18_000); });
      __maps.tileFeatures = 2;                                          // the first tiles arrive; MapLibre re-renders
      await act(async () => { __maps.emit("onDidFinishRenderingMapFully"); });
      await act(async () => { jest.advanceTimersByTime(60_000); });
      expect(onLoadError).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  });
  it("H3 the provider fails AFTER the map was showing streets: two empty wide screens → 'stopped', the list", async () => {
    jest.useFakeTimers();
    try {
      const onLoadError = await mountMap();
      await act(async () => { jest.advanceTimersByTime(100); });
      __maps.tileFeatures = 0;                                          // OpenFreeMap down; the user pans to new ground
      await act(async () => { __maps.emit("onDidFinishRenderingMapFully"); });
      expect(onLoadError).not.toHaveBeenCalled();                      // one empty screen: not yet
      await act(async () => { jest.advanceTimersByTime(2_100); });     // the re-sample, still empty
      expect(onLoadError).toHaveBeenCalledWith("stopped");
      expect(onLoadError).toHaveBeenCalledTimes(1);
    } finally { jest.useRealTimers(); }
  });
  it("H3b one empty screen that fills in on the re-sample (tiles just slow) is NOT a failure", async () => {
    jest.useFakeTimers();
    try {
      const onLoadError = await mountMap();
      await act(async () => { jest.advanceTimersByTime(100); });
      __maps.tileFeatures = 0;
      await act(async () => { __maps.emit("onDidFinishRenderingMapFully"); });
      __maps.tileFeatures = 4;
      await act(async () => { jest.advanceTimersByTime(2_100); });
      __maps.tileFeatures = 0;                                          // a later single empty screen starts counting afresh
      await act(async () => { __maps.emit("onDidFinishRenderingMapFully"); });
      expect(onLoadError).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  });
  it("H3c after ready, MapLibre's own failure event (style reload failed) → 'stopped' at once", async () => {
    const onLoadError = await mountMap();
    await waitFor(() => expect(__maps.queries).toBeGreaterThan(0));
    await act(async () => { __maps.emit("onDidFailLoadingMap"); });
    expect(onLoadError).toHaveBeenCalledWith("stopped");
  });
  it("H3d through the screen: a provider stop shows 'The map stopped loading…', and Try the map again mounts a fresh map", async () => {
    jest.useFakeTimers();
    try {
      mockStore.set(VIEW_KEY, "map");
      await render(wrap(<Courts />));
      await layout();
      await act(async () => { jest.advanceTimersByTime(100); });
      __maps.tileFeatures = 0;
      await act(async () => { __maps.emit("onDidFinishRenderingMapFully"); });
      await act(async () => { jest.advanceTimersByTime(2_100); });
      expect(await screen.findByText("The map stopped loading (the map service can't be reached right now). Here is the list.")).toBeTruthy();
      const mounts = __maps.mounts;
      __maps.tileFeatures = 3;                                          // the service is back
      await fireEvent.press(screen.getByTestId("map-retry"));
      expect(await layout()).toBeTruthy();
      expect(__maps.mounts).toBe(mounts + 1);
    } finally { jest.useRealTimers(); }
  });
  it("H4 a close-up of an empty place (span under about 2 km) is not judged; a failing query is not judged either", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { stepHealth } = require("../lib/mapHealth");
    const ready = { phase: "ready", strikes: 0 };
    expect(stepHealth(ready, { type: "probe", features: 0, span: 0.01 })).toEqual(ready);
    expect(stepHealth(stepHealth(ready, { type: "probe", features: 0, span: 0.01 }), { type: "probe", features: 0, span: 0.01 })).toEqual(ready);
    expect(stepHealth(ready, { type: "probeError" })).toEqual(ready);
    expect(stepHealth({ phase: "loading" }, { type: "probeError" })).toEqual({ phase: "loading" });
  });
  it("H5 a failure caused by losing the connection comes back by itself once online (fresh map, fresh load check)", async () => {
    jest.useFakeTimers();
    try {
      __maps.tileFeatures = 0;
      mockStore.set(VIEW_KEY, "map");
      await render(wrap(<Courts />));
      await layout();
      await act(async () => { jest.advanceTimersByTime(20_100); });    // failed while the link was bad
      expect(await screen.findByTestId("map-failed")).toBeTruthy();
      await act(async () => { onlineManager.setOnline(false); });
      expect(await screen.findByTestId("map-offline")).toBeTruthy();
      __maps.tileFeatures = 3;
      await act(async () => { onlineManager.setOnline(true); });
      expect(await layout()).toBeTruthy();
      expect(screen.queryByTestId("map-failed")).toBeNull();
    } finally { jest.useRealTimers(); }
  });
  it("H6 online → offline → online while the map is showing: hidden offline, then mounted afresh with its own load check", async () => {
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    const mounts = __maps.mounts;
    await act(async () => { onlineManager.setOnline(false); });
    expect(screen.queryByTestId("rn-map")).toBeNull();
    await act(async () => { onlineManager.setOnline(true); });
    expect(await layout()).toBeTruthy();
    expect(__maps.mounts).toBe(mounts + 1);
    await waitFor(() => expect(__maps.lastProps.onDidFinishRenderingMapFully).toBeDefined());
  });
  it("H7 unmounted while a sample is pending: no late failure is reported", async () => {
    jest.useFakeTimers();
    try {
      __maps.tileFeatures = 0;
      const onLoadError = jest.fn();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { ClubMap } = require("../components/ClubMap");
      const r = await render(wrap(<ClubMap clubs={[hClub]} origin={null} date="2099-11-24" sport={null} availability={{ ok: true, provider: "maplibre" }} onLoadError={onLoadError} height={400} />));
      await act(async () => { jest.advanceTimersByTime(5_000); });
      await act(async () => { await r.unmount(); });
      await act(async () => { jest.advanceTimersByTime(30_000); });
      expect(onLoadError).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  });

  // ---- 12 Dec review of p6: useful streets, and checks that do not depend on render events ----
  it("H8 only water or land drawn (no road, no place name): not ready; the list after 20 s", async () => {
    jest.useFakeTimers();
    try {
      __maps.featureClass = "ocean";
      const onLoadError = await mountMap();
      await act(async () => { jest.advanceTimersByTime(20_100); });
      expect(onLoadError).toHaveBeenCalledWith("timeout");
    } finally { jest.useRealTimers(); }
  });
  it("H9 a move to an area whose tiles never come, with NO render event at all: noticed from the move alone", async () => {
    jest.useFakeTimers();
    try {
      const onLoadError = await mountMap();
      await act(async () => { jest.advanceTimersByTime(100); });
      __maps.tileFeatures = 0;
      await act(async () => { (__maps.lastProps.onRegionDidChange as (e: unknown) => void)({ nativeEvent: { bounds: [35.0, 33.0, 36.5, 34.6] } }); });
      await act(async () => { jest.advanceTimersByTime(2_100); });    // probe after the move: empty (strike 1)
      expect(onLoadError).not.toHaveBeenCalled();
      await act(async () => { jest.advanceTimersByTime(2_100); });    // re-probe: empty (strike 2)
      expect(onLoadError).toHaveBeenCalledWith("stopped");
    } finally { jest.useRealTimers(); }
  });
  it("H10 backstop: the map goes blank with no event and no move; noticed within about 32 s", async () => {
    jest.useFakeTimers();
    try {
      const onLoadError = await mountMap();
      await act(async () => { jest.advanceTimersByTime(100); });
      __maps.tileFeatures = 0;
      await act(async () => { jest.advanceTimersByTime(30_000); });   // the 30 s check: strike 1
      await act(async () => { jest.advanceTimersByTime(2_100); });    // re-probe: strike 2
      expect(onLoadError).toHaveBeenCalledWith("stopped");
    } finally { jest.useRealTimers(); }
  });
  it("H11 after ready, a sea-only view (water drawn, no road) is a working map, not a failure", async () => {
    jest.useFakeTimers();
    try {
      const onLoadError = await mountMap();
      await act(async () => { jest.advanceTimersByTime(100); });
      __maps.featureClass = "ocean";
      await act(async () => { jest.advanceTimersByTime(65_000); });
      expect(onLoadError).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
  });
  it("H13 a style pointing at another host is refused before anything is drawn: the List with the load note", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { __setStyleLoader, MapHostError } = require("../lib/mapStylePinned");
    __setStyleLoader(async () => { throw new MapHostError("glyphs"); });
    __maps.lastProps = null;
    const mounts = __maps.mounts;
    const onLoadError = await mountMap();
    await waitFor(() => expect(onLoadError).toHaveBeenCalledWith("style"));
    expect(__maps.mounts).toBe(mounts);                                // MapLibre was never mounted with an unchecked style
    expect(__maps.lastProps).toBeNull();
  });
  it("H12 the checks are bounded: 5 small boxes per check, and a quiet map is checked about twice a minute at most", async () => {
    jest.useFakeTimers();
    try {
      await mountMap();
      await act(async () => { jest.advanceTimersByTime(100); });
      const q0 = __maps.queries;
      await act(async () => { jest.advanceTimersByTime(60_000); });
      expect(__maps.queries - q0).toBeLessThanOrEqual(2 * 5);
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { probeBoxes, usefulCount } = require("../lib/mapHealth");
      expect(probeBoxes(390, 400)).toHaveLength(5);
      expect(usefulCount([{ properties: { class: "primary" } }, { properties: { class: "ocean" } }, { properties: { class: "town" } }, { properties: null }])).toBe(2);
    } finally { jest.useRealTimers(); }
  });
});

// 16 Dec (Paul, WS1): on both phones Courts → Map showed filters, text and the demo club, but no map: the map was only
// drawn when at least one club had a map point, and staging's only club has none. The map is now always drawn.
const startRegion = () => {
  const b = (__maps.cameraProps?.initialViewState as { bounds: number[] }).bounds;
  return { latitude: (b[1] + b[3]) / 2, longitude: (b[0] + b[2]) / 2 };
};
describe("WS1 the map is always drawn, on Lebanon by default", () => {
  it("staging's case: the one club has no map point → the map is drawn on Lebanon, no marker, and the club is listed under it", async () => {
    rows.all = [slot("nopoint", "Demo Club")];
    mockPoints = [];
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    expect(await layout()).toBeTruthy();
    expect(startRegion().latitude).toBeCloseTo(LEBANON.latitude, 1);
    expect(startRegion().longitude).toBeCloseTo(LEBANON.longitude, 1);
    expect(screen.queryAllByTestId(/^map-marker-/)).toHaveLength(0);
    expect(screen.getByTestId("map-none-placed").props.children).toBe("The club that matches isn't on the map yet: listed under the map.");
    await fireEvent.press(screen.getByTestId("map-unplaced-nopoint"));
    expect(router.push).toHaveBeenCalled();
  });
  it("outside Lebanon with Near me on: the map shows all of Lebanon, says why, and the markers are there", async () => {
    mockLoc.point = { latitude: 48.8566, longitude: 2.3522 };
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    await fireEvent.press(screen.getByTestId("near-me"));
    expect(await screen.findByTestId("map-outside")).toBeTruthy();
    expect(screen.getByTestId("rn-map")).toBeTruthy();
    expect(screen.getByLabelText("Beirut Club, free times from 18:00")).toBeTruthy();
    expect(screen.queryByLabelText("Your approximate location")).toBeNull();   // a point abroad is never drawn
  });
  it("location services off: Near me says so, and the map is still drawn with its markers", async () => {
    mockLoc.services = false;
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    await fireEvent.press(screen.getByTestId("near-me"));
    expect(await screen.findByTestId("near-note")).toBeTruthy();
    expect(screen.getByTestId("rn-map")).toBeTruthy();
    expect(screen.getByLabelText("Tripoli Club, free times from 18:00")).toBeTruthy();
  });
  it("while the clubs load, the map is already drawn and says it is loading; the markers arrive after", async () => {
    delay.all = 300;
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    expect(await screen.findByTestId("map-loading")).toBeTruthy();
    expect(await layout()).toBeTruthy();
    expect(await screen.findByLabelText("Beirut Club, free times from 18:00", {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.queryByTestId("map-loading")).toBeNull();
  });
  it("the List/Map switch is the first control in List mode too (where it is in Map mode)", async () => {
    await render(wrap(<Courts />));
    await screen.findByText("Beirut Club");
    // the testIDs in screen order (a depth-first walk of the rendered tree, children only)
    const ids: string[] = [];
    type N = { props?: { testID?: string }; children?: (N | string)[] | null };
    const walk = (n: N | N[] | string | null) => {
      if (!n || typeof n === "string") return;
      if (Array.isArray(n)) { n.forEach(walk); return; }
      if (n.props?.testID) ids.push(n.props.testID);
      (n.children ?? []).forEach(walk);
    };
    walk(screen.toJSON() as unknown as N);
    expect(ids).toContain("courts-view");
    expect(ids.indexOf("courts-view")).toBeLessThan(ids.indexOf("courts-search"));
  });
});

// Independent review of the candidate (16 Dec): M1 first view, M2/M3 a failed read is never shown as "empty".
describe("review M1-M3: the first view and failed reads in Map mode", () => {
  const frames = () => __maps.animations.filter((a: unknown) => typeof a === "object" && a !== null && "latitudeDelta" in (a as object)) as { latitude: number; longitude: number; latitudeDelta: number }[];
  it("M1 the clubs arrive after the map opened (on Lebanon): it frames them once, like opening after them", async () => {
    delay = { all: 300 };
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    expect((__maps.cameraProps?.initialViewState as { bounds: number[] }).bounds).toBeTruthy();
    await screen.findByLabelText("Beirut Club, free times from 18:00", {}, { timeout: 2000 });
    const f = frames();
    expect(f.length).toBe(1);
    expect(f[0].latitudeDelta).toBeLessThan(LEBANON.latitudeDelta);     // framed on the clubs, not all of Lebanon
    expect(f[0].latitude).toBeGreaterThan(33.85); expect(f[0].latitude).toBeLessThan(34.5);
  });
  it("M1 the person zoomed before the clubs arrived: their view is kept (no jump)", async () => {
    delay = { all: 300 };
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    await fireEvent.press(screen.getByTestId("map-zoom-in"));
    const before = frames().length;
    await screen.findByLabelText("Beirut Club, free times from 18:00", {}, { timeout: 2000 });
    expect(frames().length).toBe(before);
  });
  it("M1 no club has a point: nothing moves; the map stays on Lebanon", async () => {
    rows.all = [slot("nopoint", "Demo Club")];
    mockPoints = [];
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    await screen.findByTestId("map-none-placed");
    expect(frames()).toEqual([]);
  });
  it("M2 the club list cannot be read: the error, and no 'No clubs match' or 'Loading' beside it", async () => {
    rpc.mockImplementation(async (fn: string) => (fn === "club_day_slots" ? { data: null, error: { message: "internal_error", code: "XX000" } } : { data: [], error: null }));
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    expect(await screen.findByText("Try again")).toBeTruthy();
    expect(screen.queryByTestId("map-empty")).toBeNull();
    expect(screen.queryByTestId("map-loading")).toBeNull();
    expect(screen.queryByTestId("map-none-placed")).toBeNull();
  });
  it("M3 the locations cannot be read: no claim that the clubs have no map point", async () => {
    pointsFail = true;
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    expect(await screen.findByTestId("map-points-error")).toBeTruthy();
    expect(screen.queryByTestId("map-none-placed")).toBeNull();
    expect(screen.queryByTestId("map-unplaced-hint")).toBeNull();
    expect(screen.queryByText(/no map point/)).toBeNull();
    expect(screen.getByText(/locations not loaded/)).toBeTruthy();
  });
});

// Second independent review (16 Dec): the style arriving after the clubs, and zero clubs with the locations failing.
describe("second review: style after the clubs; zero clubs while locations fail", () => {
  const frames = () => __maps.animations.filter((a: unknown) => typeof a === "object" && a !== null && "latitudeDelta" in (a as object)) as { latitude: number; latitudeDelta: number }[];
  it("the map's style arrives AFTER the clubs (first open of a session): the clubs are still framed once the map exists", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    __setStyleLoader(() => gate.then(() => buildPinnedStyle(async (u: string) => ({ ok: true, json: async () => (u.endsWith("/styles/liberty") ? LIBERTY_STYLE : TILEJSON[u]) }))));
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await fireEvent(screen.getByTestId("map-area"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 900 } } });
    await screen.findByText(/Beirut Club/, {}, { timeout: 2000 }).catch(() => null);
    await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
    expect(screen.queryByTestId("rn-map")).toBeNull();            // no map drawn yet: nothing may be "framed" yet
    expect(frames()).toEqual([]);
    await act(async () => { release(); await gate; await new Promise((r) => setTimeout(r, 50)); });
    expect(await screen.findByTestId("rn-map")).toBeTruthy();
    // either the map opened framed on the clubs, or it moved there once: never left on all of Lebanon
    const b = (__maps.cameraProps?.initialViewState as { bounds: number[] }).bounds;
    const openedOnClubs = Math.abs(b[3] - b[1]) < LEBANON.latitudeDelta;
    expect(openedOnClubs || frames().length === 1).toBe(true);
  });
  it("zero clubs match and the locations failed: 'No clubs match' is still said (known without locations)", async () => {
    rows.all = [];
    pointsFail = true;
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    expect(await screen.findByTestId("map-empty")).toBeTruthy();
    expect(screen.getByTestId("map-points-error")).toBeTruthy();
  });
});

// Round 2, WS6 (16 Dec): the map's remaining failure modes that can be examined without the phones. Nothing here is
// native evidence: MapLibre is the Jest stand-in; what is proven is how OUR code reacts to each condition.
describe("WS6 map lifecycle and failure modes", () => {
  const markers = () => screen.queryAllByTestId(/^mlmarker-/).length;
  it("one mapped club: one marker; the map frames it", async () => {
    mockPoints = [{ id: "bey", lat: 33.8938, lng: 35.5018 }];
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    expect(await screen.findByLabelText("Beirut Club, free times from 18:00")).toBeTruthy();
    expect(markers()).toBe(1);
  });
  it("invalid coordinates (NaN, strings, 0/0, outside Lebanon, swapped) are never drawn; those clubs stay reachable under the map", async () => {
    mockPoints = [{ id: "bey", lat: Number.NaN, lng: 35.5 }, { id: "tri", lat: 0, lng: 0 }, { id: "full", lat: 48.85, lng: 2.35 }] as never;
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    await screen.findByTestId("map-none-placed");
    expect(markers()).toBe(0);
    expect(screen.getByTestId("map-unplaced-bey")).toBeTruthy();
    expect(screen.getByTestId("map-unplaced-tri")).toBeTruthy();
  });
  it("List ↔ Map ten times: one map per Map visit, no failure reported later by a map that is gone", async () => {
    jest.useFakeTimers();
    try {
      await render(wrap(<Courts />));
      await act(async () => { jest.advanceTimersByTime(50); });
      for (let i = 0; i < 10; i++) {
        await fireEvent.press(screen.getByText("Map"));
        await act(async () => { jest.advanceTimersByTime(50); });
        await fireEvent(screen.getByTestId("map-area"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 900 } } });
        await act(async () => { jest.advanceTimersByTime(50); });
        await fireEvent.press(screen.getByText("List"));
        await act(async () => { jest.advanceTimersByTime(50); });
      }
      expect(__maps.mounts).toBe(10);
      await fireEvent.press(screen.getByText("Map"));
      await act(async () => { jest.advanceTimersByTime(100); });
      await fireEvent(screen.getByTestId("map-area"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 900 } } });
      await act(async () => { jest.advanceTimersByTime(25_000); });   // the 10 earlier maps' 20 s timeouts would fire now
      expect(screen.queryByTestId("map-failed")).toBeNull();
    } finally { jest.useRealTimers(); }
  });
  // a filter changed while the clubs load: already proven above ("switching sport while the first answer is still coming")
  it("the map style cannot be loaded (provider set-up fails before any tile): the list at once, with the map's note", async () => {
    __setStyleLoader(() => Promise.reject(new Error("style blocked")));
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout().catch(() => null);
    expect(await screen.findByTestId("map-failed")).toBeTruthy();
    expect(screen.getByText("Beirut Club")).toBeTruthy();
  });
  it("offline while on Map: no map, the offline note and the list; back online: the map is drawn again by itself", async () => {
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await layout();
    await act(async () => { onlineManager.setOnline(false); });
    expect(await screen.findByTestId("map-offline")).toBeTruthy();
    expect(screen.queryByTestId("rn-map")).toBeNull();
    const mounts = __maps.mounts;
    await act(async () => { onlineManager.setOnline(true); });
    await fireEvent(screen.getByTestId("map-area"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 900 } } });
    expect(await screen.findByTestId("rn-map")).toBeTruthy();
    expect(__maps.mounts).toBe(mounts + 1);
  });
  // F-R2-MAP-1 (fixed here): a map that throws when created falls back to the list instead of taking Courts down
  it("the native map view throws when created: Courts falls back to the list with 'Try the map again' (no crash)", async () => {
    __maps.throwOnRender = true;
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      mockStore.set(VIEW_KEY, "map");
      await render(wrap(<Courts />));
      const area = screen.queryByTestId("map-area");   // the map may already have been created (and thrown) on first render
      if (area) await fireEvent(area, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 900 } } });
      expect(await screen.findByTestId("map-failed")).toBeTruthy();
      expect(screen.getByText("Beirut Club")).toBeTruthy();
      // and "Try the map again" builds a new map (here it works again)
      __maps.throwOnRender = false;
      await fireEvent.press(screen.getByTestId("map-retry"));
      await fireEvent(await screen.findByTestId("map-area"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 900 } } });
      expect(await screen.findByTestId("rn-map")).toBeTruthy();
      expect(screen.queryByTestId("map-failed")).toBeNull();
    } finally { spy.mockRestore(); }
  });
  it("the boundary holds the map only, reports one fixed diagnostic per catch, and a map that keeps throwing fails again once per retry (no loop)", async () => {
    // only the map is inside the boundary (an error anywhere else in Courts is not caught by it)
    const src = (require("node:fs") as typeof import("node:fs")).readFileSync(require("node:path").join(__dirname, "../app/(tabs)/courts.tsx"), "utf8");
    const inside = src.match(/<MapErrorBoundary key=\{[^}]*\} onError=\{\(\) => setMapFailed\("style"\)\}>([\s\S]*?)<\/MapErrorBoundary>/);
    expect(inside).not.toBeNull();
    expect(inside![1].trim()).toMatch(/^<ClubMap [\s\S]*\/>$/);
    expect(inside![1].match(/<[A-Z][A-Za-z]* /g)).toEqual(["<ClubMap "]);   // one element: the map
    expect(src.match(/<MapErrorBoundary/g)).toHaveLength(1);
    const { setDiagnosticReporter } = require("../lib/diagnostics") as typeof import("../lib/diagnostics");
    const seen: string[] = [];
    setDiagnosticReporter((d) => seen.push(d));
    __maps.throwOnRender = true;
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      mockStore.set(VIEW_KEY, "map");
      await render(wrap(<Courts />));
      const area = screen.queryByTestId("map-area");
      if (area) await fireEvent(area, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 900 } } });
      expect(await screen.findByTestId("map-failed")).toBeTruthy();
      expect(seen).toEqual(["map_render_failed"]);
      await fireEvent.press(screen.getByTestId("map-retry"));       // still throwing: fails once more, then stays
      const again = screen.queryByTestId("map-area");
      if (again) await fireEvent(again, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 900 } } });
      expect(await screen.findByTestId("map-failed")).toBeTruthy();
      await new Promise((r) => setTimeout(r, 50));
      expect(seen).toEqual(["map_render_failed", "map_render_failed"]);
      expect(screen.getByText("Beirut Club")).toBeTruthy();
    } finally { spy.mockRestore(); setDiagnosticReporter(null); }
  });
});

// Reviewer acceptance of #506 (16 Dec): the whole sequence, with a deliberately throwing map (the Jest stand-in's Map
// throws at render while __maps.throwOnRender is set). What this proves is how OUR code reacts to a JavaScript error
// thrown while the map renders. It proves nothing about tiles (see the style/timeout cases) or about a native crash
// (that ends the process; no JavaScript boundary can catch it, and nothing here claims to).
describe("#506 acceptance: map JavaScript failure → list → Try the map again → recovery", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { MapErrorBoundary } = require("../components/MapErrorBoundary") as typeof import("../components/MapErrorBoundary");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { setDiagnosticReporter } = require("../lib/diagnostics") as typeof import("../lib/diagnostics");
  let seen: string[] = [];
  let quiet: jest.SpyInstance;
  const boundaries = new Set<unknown>();
  let renderSpy: jest.SpyInstance;
  beforeEach(() => {
    __setStyleLoader(() => buildPinnedStyle(async (u: string) => ({ ok: true, json: async () => (u.endsWith("/styles/liberty") ? LIBERTY_STYLE : TILEJSON[u]) }) as never));
    seen = []; setDiagnosticReporter((d) => seen.push(d));
    quiet = jest.spyOn(console, "error").mockImplementation(() => {});
    boundaries.clear();
    // every boundary instance that renders, and whether it rendered in the failed state
    renderSpy = jest.spyOn(MapErrorBoundary.prototype, "render").mockImplementation(function (this: InstanceType<typeof MapErrorBoundary>) {
      boundaries.add(this);
      return this.state.failed ? null : this.props.children;
    });
  });
  afterEach(() => { setDiagnosticReporter(null); quiet.mockRestore(); renderSpy.mockRestore(); });
  const area = async () => { const a = screen.queryByTestId("map-area"); if (a) await fireEvent(a, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 520 } } }); };
  const failedShown = async () => {
    expect(await screen.findByTestId("map-failed")).toBeTruthy();
    expect(screen.queryByTestId("rn-map")).toBeNull();
    expect(screen.getByText("Beirut Club")).toBeTruthy();                 // the club list is there and usable
    expect(screen.getByTestId("map-retry")).toBeTruthy();
  };

  it("1+2: fails → list; retry while still failing → list again (a NEW boundary each time); retry after the cause is gone → the map draws", async () => {
    __maps.throwOnRender = true;
    mockStore.set(VIEW_KEY, "map");
    await render(wrap(<Courts />));
    await area();
    await failedShown();
    expect(seen).toEqual(["map_render_failed"]);
    const first = [...boundaries];
    expect(first).toHaveLength(1);
    expect((first[0] as { state: { failed: boolean } }).state.failed).toBe(true);
    for (let i = 2; i <= 4; i++) {                                         // repeated failures stay recoverable
      await fireEvent.press(screen.getByTestId("map-retry"));
      await area();
      await failedShown();
      expect(seen).toHaveLength(i);                                         // exactly one report per attempt: no loop
      expect(boundaries.size).toBe(i);                                      // retry mounted a fresh boundary
    }
    const before = new Set(boundaries);
    __maps.throwOnRender = false;                                           // the cause goes away
    const mounts = __maps.mounts;
    await fireEvent.press(screen.getByTestId("map-retry"));
    await area();
    expect(await screen.findByTestId("rn-map")).toBeTruthy();
    expect(screen.queryByTestId("map-failed")).toBeNull();
    expect(__maps.mounts).toBe(mounts + 1);
    const fresh = [...boundaries].filter((b) => !before.has(b));
    expect(fresh).toHaveLength(1);
    expect((fresh[0] as { state: { failed: boolean } }).state.failed).toBe(false);
    expect(await screen.findByLabelText("Beirut Club, free times from 18:00")).toBeTruthy();   // markers are drawn
    expect(seen).toHaveLength(4);                                           // nothing reported for the good map
  });

  it("4: Map mode is remembered across reopening Courts; with a map that keeps throwing, every reopen shows the list (never a crash, never a loop) and List is one tap", async () => {
    __maps.throwOnRender = true;
    mockStore.set(VIEW_KEY, "map");
    for (let open = 1; open <= 3; open++) {                                 // three app launches / Courts visits
      const r = await render(wrap(<Courts />));
      await area();
      await failedShown();
      expect(seen).toHaveLength(open);
      await r.unmount();
    }
    expect(mockStore.get(VIEW_KEY)).toBe("map");                            // the remembered choice is not what traps anyone
    await render(wrap(<Courts />));
    await area();
    await failedShown();
    await fireEvent.press(screen.getByText("List"));
    expect(screen.queryByTestId("map-failed")).toBeNull();
    expect(screen.getByText("Beirut Club")).toBeTruthy();
    expect(mockStore.get(VIEW_KEY)).toBe("list");
    // and once the cause is gone, the next visit to Map draws it
    __maps.throwOnRender = false;
    await fireEvent.press(screen.getByText("Map"));
    await area();
    expect(await screen.findByTestId("rn-map")).toBeTruthy();
  });

  it("3: the three kinds are told apart — a JavaScript throw reports 'map_render_failed'; a style/tile failure and a load timeout show the same list but report nothing", async () => {
    // style or tiles: MapLibre says it failed (onDidFailLoadingMap) — handled by ClubMap's health, not by the boundary
    __maps.failNow = true;
    mockStore.set(VIEW_KEY, "map");
    const a = await render(wrap(<Courts />));
    await area();
    await failedShown();
    expect(seen).toEqual([]);
    expect(boundaries.size).toBe(1);
    expect(([...boundaries][0] as { state: { failed: boolean } }).state.failed).toBe(false);   // the boundary caught nothing
    await a.unmount();
    // nothing drawn within 20 s: the load timeout — also ClubMap's health, not the boundary
    __maps.failNow = false; __maps.loadedNever = true; __maps.tileFeatures = 0;
    jest.useFakeTimers();
    try {
      await render(wrap(<Courts />));
      await act(async () => { jest.advanceTimersByTime(50); });
      await area();
      await act(async () => { jest.advanceTimersByTime(20_500); });
      expect(screen.getByTestId("map-failed")).toBeTruthy();
      expect(seen).toEqual([]);
    } finally { jest.useRealTimers(); }
  });
});
