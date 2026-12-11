/**
 * WS4: map scaling on synthetic datasets of 10, 50, 100, 500 and 2,000 clubs spread over Lebanon.
 * What this measures (in Jest on this machine, NOT on a phone): the number of markers drawn (clusters) at country and
 * city zoom, the clustering time, and the time to render the map component with the react-native-maps stand-in.
 * Native marker drawing, tiles and memory on a Galaxy A17 are NOT measured here (no emulator or device).
 * Results are printed as one JSON line (MAPSCALE …) and asserted against generous bounds.
 */
jest.mock("expo-router", () => ({ router: { push: jest.fn() } }));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("../lib/clubInfo", () => ({ useClubCovers: () => ({ data: new Map() }) }));
jest.mock("../lib/sportNames", () => ({ useSportName: () => (s: string) => s }));
import { render } from "@testing-library/react-native";
import { ClubMap } from "../components/ClubMap";
import { clusterClubs, LEBANON, placeClubs } from "../lib/clubMap";
import type { ClubDay } from "../lib/courts";

function dataset(n: number) {
  let seed = n * 7919;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const clubs: ClubDay[] = [], pts = new Map<string, { lat: number; lng: number }>();
  for (let i = 0; i < n; i++) {
    const id = `c${i}`;
    // most clubs around the coastal cities, some inland (Bekaa), as Lebanon's clubs are
    const city = [[33.89, 35.50], [34.43, 35.84], [33.56, 35.37], [34.12, 35.65], [33.85, 35.90]][i % 5];
    pts.set(id, { lat: city[0] + (rnd() - 0.5) * 0.25, lng: city[1] + (rnd() - 0.5) * 0.25 });
    clubs.push({ id, name: `Club ${i}`, slug: id, town: null, priceFrom: 30, timezone: "Asia/Beirut", slotMinutes: 30, minMinutes: 60, maxMinutes: 120, cancelCutoffHours: 6, isDemo: false, courtCount: 2, sports: ["padel"], starts: rnd() > 0.3 ? ["2026-12-12T16:00:00Z"] : [] });
  }
  return placeClubs(clubs, pts, null).placed;
}
const CITY = { latitude: 33.89, longitude: 35.50, latitudeDelta: 0.12, longitudeDelta: 0.12 };
const results: Record<string, unknown>[] = [];
afterAll(() => { console.log("MAPSCALE " + JSON.stringify(results)); });

it.each([10, 50, 100, 500, 2000])("%i clubs: markers stay bounded; clustering and first render are quick (Jest, not a phone)", async (n) => {
  const placed = dataset(n);
  let t = performance.now();
  const country = clusterClubs(placed, LEBANON, 390, 480), city = clusterClubs(placed, CITY, 390, 480);
  const clusterMs = performance.now() - t;
  t = performance.now();
  const r = await render(<ClubMap clubs={placed} origin={null} date="2026-12-12" sport={null} availability={{ ok: true, provider: "apple" }} onLoadError={() => {}} height={480} />);
  const renderMs = performance.now() - t;
  const markers = r.getAllByRole("button").filter((b) => String(b.props.testID ?? "").startsWith("map-marker-")).length;
  results.push({ clubs: n, markersCountryZoom: country.length, markersCityZoom: city.length, markersRendered: markers, clusterMs: +clusterMs.toFixed(1), renderMs: +renderMs.toFixed(0) });
  expect(country.reduce((k, c) => k + c.clubs.length, 0)).toBe(n);   // the whole country: every club in some marker
  expect(markers).toBeLessThanOrEqual(80);         // the opening view (all clubs fitted) draws a bounded number
  expect(country.length).toBeLessThanOrEqual(80);
  expect(city.length).toBeLessThanOrEqual(260);    // city zoom: bounded by the screen plus half a screen of margin (4 screens x 63 cells), not by n
  expect(clusterMs).toBeLessThan(100);
});
