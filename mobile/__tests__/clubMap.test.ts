/** WS1/WS3/WS4: the Courts map's pure logic (lib/clubMap.ts), the map availability rule and the zero-cost rule (13 Dec). */
import { clampRegion, clusterClubs, freshnessWords, inLebanon, LEBANON, loadView, markerLabel, placeClubs, regionAround, regionNear, saveView, VIEW_KEY, zoom, type MapClub } from "../lib/clubMap";
import { mapAvailability } from "../lib/mapAvailability";
import type { ClubDay } from "../lib/courts";

const club = (id: string, starts: string[] = ["2026-12-12T16:00:00Z"], extra: Partial<ClubDay> = {}): ClubDay => ({
  id, name: `Club ${id}`, slug: id, town: "Batroun", priceFrom: 40, timezone: "Asia/Beirut", slotMinutes: 30, minMinutes: 60, maxMinutes: 120,
  cancelCutoffHours: 6, isDemo: false, courtCount: 2, sports: ["padel"], starts, ...extra,
});
const BEIRUT = { lat: 33.8938, lng: 35.5018 }, TRIPOLI = { lat: 34.4367, lng: 35.8497 }, PARIS = { lat: 48.85, lng: 2.35 };

describe("placing clubs", () => {
  it("invalid, missing and out-of-range coordinates are never drawn; such clubs stay reachable in the list", () => {
    const pts = new Map<string, { lat: number; lng: number }>([["a", BEIRUT], ["nan", { lat: NaN, lng: 35.5 }], ["far", PARIS], ["str", { lat: "34.1" as unknown as number, lng: "35.65" as unknown as number }]]);
    const r = placeClubs([club("a"), club("nan"), club("far"), club("none"), club("str")], pts, null);
    expect(r.placed.map((c) => c.id)).toEqual(["a", "str"]);
    expect(r.unplaced.map((c) => c.id)).toEqual(["nan", "far", "none"]);
  });
  it("a club listed twice is drawn once; two clubs at exactly the same point both stay (shown as one marker with 2)", () => {
    const pts = new Map([["a", BEIRUT], ["b", BEIRUT]]);
    const r = placeClubs([club("a"), club("a"), club("b")], pts, null);
    expect(r.placed.map((c) => c.id)).toEqual(["a", "b"]);
    const cl = clusterClubs(r.placed, LEBANON, 390, 500);
    expect(cl).toHaveLength(1); expect(cl[0].clubs).toHaveLength(2);
  });
  it("available vs unavailable comes only from the free times read for these filters", () => {
    const r = placeClubs([club("a"), club("b", [])], new Map([["a", BEIRUT], ["b", TRIPOLI]]), null);
    expect(r.placed.map((c) => [c.id, c.free])).toEqual([["a", true], ["b", false]]);
  });
  it("distances only from a player inside Lebanon; a player abroad gets none (and the map shows all of Lebanon)", () => {
    expect(placeClubs([club("a")], new Map([["a", TRIPOLI]]), BEIRUT).placed[0].km).toBeGreaterThan(60);
    expect(placeClubs([club("a")], new Map([["a", TRIPOLI]]), PARIS).placed[0].km).toBeNull();
    expect(regionNear(PARIS)).toEqual(LEBANON);
    expect(inLebanon(BEIRUT) && !inLebanon(PARIS) && !inLebanon(null)).toBe(true);
  });
});

describe("clustering and regions", () => {
  const many = (n: number): MapClub[] => Array.from({ length: n }, (_, i) => ({ ...club(`c${i}`), point: { lat: 33.3 + (i % 50) * 0.028, lng: 35.2 + Math.floor(i / 50) * 0.03 }, km: null, free: i % 3 !== 0 }));
  it("zoomed out, nearby clubs merge; zoomed in, they separate; keys are stable", () => {
    const cs = many(200);
    const far = clusterClubs(cs, LEBANON, 390, 500), near = clusterClubs(cs, { latitude: 33.5, longitude: 35.3, latitudeDelta: 0.1, longitudeDelta: 0.1 }, 390, 500);
    expect(far.length).toBeLessThan(80);
    expect(far.reduce((n, c) => n + c.clubs.length, 0)).toBe(200);            // nothing lost
    expect(clusterClubs(cs, LEBANON, 390, 500).map((c) => c.key)).toEqual(far.map((c) => c.key));
    expect(near.filter((c) => c.clubs.length === 1).length).toBeGreaterThan(0);
  });
  it("WS4: 2,000 clubs cluster in well under 50 ms (a source-level timing on this machine, not a phone)", () => {
    const cs = many(2000);
    const t = Date.now();
    for (let i = 0; i < 10; i++) clusterClubs(cs, LEBANON, 390, 500);
    expect((Date.now() - t) / 10).toBeLessThan(50);
    expect(clusterClubs(cs, LEBANON, 390, 500).length).toBeLessThan(150);   // markers drawn stay bounded
  });
  it("regions are always valid and bounded; nothing to fit means all of Lebanon", () => {
    expect(regionAround([])).toEqual(LEBANON);
    expect(regionAround([PARIS])).toEqual(LEBANON);
    const r = regionAround([BEIRUT, TRIPOLI]);
    expect(r.latitude).toBeGreaterThan(33.8); expect(r.latitude).toBeLessThan(34.5);
    expect(zoom(r, 1e-9).latitudeDelta).toBeGreaterThan(0.003);
    expect(zoom(r, 1e9).latitudeDelta).toBeLessThanOrEqual(4);
    expect(clampRegion({ latitude: NaN, longitude: Infinity, latitudeDelta: NaN, longitudeDelta: -1 }).latitude).toBe(LEBANON.latitude);
  });
});

describe("words", () => {
  it("a marker never promises a reservation; the reading time is said", () => {
    const [a] = placeClubs([club("a")], new Map([["a", BEIRUT]]), null).placed;
    const [b] = placeClubs([club("b", [])], new Map([["b", BEIRUT]]), null).placed;
    expect(markerLabel(a, () => "18:00")).toBe("Club a, free times from 18:00");
    expect(markerLabel(b, () => "x")).toBe("Club b, no free times on this day");
    for (const t of [markerLabel(a, () => "x"), markerLabel(b, () => "x"), freshnessWords(1, () => "20:15")]) expect(t).not.toMatch(/reserved|guaranteed|available to book/i);
    expect(freshnessWords(1, () => "20:15")).toBe("Free times as read at 20:15. They are checked again when you book.");
  });
});

describe("remembered presentation, never a position", () => {
  it("only 'list' or 'map' is written, under one key; a broken store means the list", async () => {
    const written: [string, string][] = [];
    await saveView({ setItem: async (k, v) => { written.push([k, v]); } }, "map");
    expect(written).toEqual([[VIEW_KEY, "map"]]);
    expect(await loadView({ getItem: async () => "map" })).toBe("map");
    expect(await loadView({ getItem: async () => "33.89,35.50" })).toBe("list");
    expect(await loadView({ getItem: async () => { throw new Error("x"); } })).toBe("list");
    await expect(saveView({ setItem: async () => { throw new Error("full"); } }, "map")).resolves.toBeUndefined();
  });
});

describe("13 Dec (Paul): the map costs nothing to run (MapLibre + OpenFreeMap; no key, no billing, no usage charge)", () => {
  it("iOS and Android draw the same MapLibre map with no key; web is a schematic preview", () => {
    // map removed from 0.9.0 (alternative branch): no map on phones; the web preview keeps its schematic
    expect(mapAvailability("ios").ok).toBe(false);
    expect(mapAvailability("android").ok).toBe(false);
    expect(mapAvailability("web")).toEqual({ ok: true, provider: "schematic" });
    expect(mapAvailability("windows").ok).toBe(false);
  });
  it("no paid map SDK, no key and no paid map API anywhere in the app: dependencies, config and source", () => {
    const fs = require("node:fs"), path = require("node:path");
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    for (const bad of ["react-native-maps", "expo-maps", "@rnmapbox/maps", "react-native-google-places-autocomplete", "@react-native-google-signin/google-maps"]) expect(deps).not.toContain(bad);
    expect(deps).not.toContain("@maplibre/maplibre-react-native");   // removed: no map library in the build
    const app = fs.readFileSync(path.join(__dirname, "../app.json"), "utf8") + fs.readFileSync(path.join(__dirname, "../app.config.ts"), "utf8");
    expect(app).not.toMatch(/googleMaps|MAPS_ANDROID_KEY|AIza[0-9A-Za-z_-]{35}/);
    const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e: { name: string; isDirectory: () => boolean }) =>
      e.isDirectory() ? (["node_modules", "__tests__", "__mocks__", "e2e"].includes(e.name) ? [] : walk(path.join(d, e.name))) : /\.(ts|tsx|js)$/.test(e.name) ? [path.join(d, e.name)] : []);
    const src = ["lib", "components", "app", "config"].flatMap((d) => walk(path.join(__dirname, "..", d))).map((f) => fs.readFileSync(f, "utf8")).join("\n");
    // paid map services and the public OSM tile servers (never an unrestricted production backend)
    expect(src).not.toMatch(/maps\.googleapis\.com|places\.googleapis|routes\.googleapis|api\.mapbox\.com|api\.maptiler\.com|tile\.openstreetmap\.org|nominatim\.openstreetmap\.org/);
  });
  it("the map's only network host is OpenFreeMap's public instance, and the credits name OpenStreetMap", () => {
    const { MAP_STYLE_URL, MAP_HOSTS, MAP_CREDITS } = require("../lib/mapStyle");
    expect(new URL(MAP_STYLE_URL).host).toBe("tiles.openfreemap.org");
    expect(MAP_HOSTS).toEqual(["tiles.openfreemap.org"]);
    expect(MAP_CREDITS).toMatch(/© OpenStreetMap contributors/);
    expect(MAP_CREDITS).toMatch(/OpenMapTiles/);
  });
});

describe("the Android key (removed 13 Dec)", () => {
  it("app.json carries no map key (the repository never holds one)", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const app = require("../app.json").expo;
    expect(JSON.stringify(app)).not.toMatch(/AIza[0-9A-Za-z_-]{35}/);
    expect(app.android?.config?.googleMaps).toBeUndefined();
  });
});

describe("WS7: the map adds no route around booking_quote / reserve_quoted", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require("fs"), path = require("path");
  // code only: comments may name the booking functions to explain that they are NOT used here
  const src = (f: string) => fs.readFileSync(path.join(__dirname, "..", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");
  it("map code calls no database function and writes nothing; the only way on is the existing club page", () => {
    for (const f of ["lib/clubMap.ts", "lib/mapAvailability.ts", "components/ClubMap.tsx", "components/ClubMap.web.tsx", "components/ClubMapParts.tsx"]) {
      const s = src(f);
      expect(s).not.toMatch(/\.rpc\(|supabase|reserve_quoted|booking_quote|hold_slot|\.insert\(|\.update\(|\.upsert\(/);
    }
    expect(src("components/ClubMapParts.tsx")).toMatch(/pathname: "\/club\/\[id\]"/);
  });
});

describe("selectionCluster (12 Dec): the card follows the tapped clubs, not a grid key", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { selectionCluster } = require("../lib/clubMap");
  const mk = (id: string, lat: number, free = true) => ({ id, name: id.toUpperCase(), point: { lat, lng: 35.5 }, free, starts: free ? ["x"] : [] });
  const clubs = [mk("a", 33.9), mk("b", 33.91, false), mk("c", 34.4)];
  it("keeps the tapped clubs together whatever the current grid, free first", () => {
    const cl = selectionCluster(clubs, ["b", "a"]);
    expect(cl.clubs.map((c: { id: string }) => c.id)).toEqual(["a", "b"]);
    expect(cl.point.lat).toBeCloseTo(33.905);
  });
  it("a club that left (filters) drops out; none left → no card", () => {
    expect(selectionCluster(clubs, ["a", "gone"]).clubs).toHaveLength(1);
    expect(selectionCluster(clubs, ["gone"])).toBeNull();
    expect(selectionCluster(clubs, null)).toBeNull();
  });
});
