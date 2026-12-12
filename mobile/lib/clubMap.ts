import { clubPoint, distanceLabel, haversineKm, type LatLng } from "@shared/places";
import type { ClubDay } from "./courts";

/**
 * WS1 (0.9.0 overnight campaign): the Courts map. Everything here is pure, so it is tested without a native map.
 *
 * The map is another presentation of the SAME list the Courts tab already reads (club_day_summary through
 * useCourtsList, with the same sport, date, area and search filters) and of the clubs' public coordinates
 * (clubs.lat/lng, fetchClubPoints). It reads nothing per marker and nothing per viewport: zooming and panning send no
 * request. Booking still happens only on the club page, through booking_quote and reserve_quoted.
 */

/** All of Lebanon: the map opens here without any location permission. */
export const LEBANON: MapRegion = { latitude: 33.87, longitude: 35.86, latitudeDelta: 1.95, longitudeDelta: 1.75 };
/** Lebanon's box, a little generous; a player outside it is not used as the centre. */
const BOX = { south: 33.0, north: 34.75, west: 35.05, east: 36.7 };
const MIN_DELTA = 0.004, MAX_DELTA = 4;

export type MapRegion = { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };
export type MapClub = ClubDay & { point: LatLng; km: number | null; free: boolean };
export type Cluster = { key: string; point: LatLng; clubs: MapClub[] };

export function inLebanon(p: LatLng | null | undefined): boolean {
  return !!p && p.lat >= BOX.south && p.lat <= BOX.north && p.lng >= BOX.west && p.lng <= BOX.east;
}

/**
 * Which clubs can be drawn. A club needs a usable public point (clubPoint: numbers inside Lebanon's range); a club
 * without one is never guessed onto the map: it stays in `unplaced`, reachable from the list. Two clubs at exactly
 * the same point both stay (clustering shows them as one marker with a count).
 */
export function placeClubs(clubs: ClubDay[], points: Map<string, LatLng> | undefined, origin: LatLng | null):
  { placed: MapClub[]; unplaced: ClubDay[] } {
  const placed: MapClub[] = [], unplaced: ClubDay[] = [];
  const seen = new Set<string>();
  for (const c of clubs) {
    if (seen.has(c.id)) continue;                         // a duplicate row for one club: drawn once
    seen.add(c.id);
    const raw = points?.get(c.id);
    const p = raw ? clubPoint(raw.lat, raw.lng) : null;
    if (!p) { unplaced.push(c); continue; }
    placed.push({ ...c, point: p, km: origin && inLebanon(origin) ? haversineKm(origin, p) : null, free: c.starts.length > 0 });
  }
  return { placed, unplaced };
}

/**
 * Markers closer than `cellPx` on screen become one marker with a count (simple screen grid, recomputed only when the
 * region settles, not on every frame). A single club keeps its own exact point. Keys are stable (the sorted club ids)
 * so React keeps markers across re-clustering.
 */
export function clusterClubs(placed: MapClub[], region: MapRegion, widthPx: number, heightPx: number, cellPx = 56): Cluster[] {
  if (!placed.length) return [];
  const w = Math.max(1, widthPx), h = Math.max(1, heightPx);
  // WS4: only what is on screen (with half a screen of margin, so a small pan shows markers at once) becomes a marker;
  // at city zoom over a dense country this keeps the markers drawn bounded by the screen, not by the number of clubs
  const s = region.latitude - region.latitudeDelta, n = region.latitude + region.latitudeDelta;
  const wst = region.longitude - region.longitudeDelta, est = region.longitude + region.longitudeDelta;
  placed = placed.filter((c) => c.point.lat >= s && c.point.lat <= n && c.point.lng >= wst && c.point.lng <= est);
  const pxPerLng = w / region.longitudeDelta, pxPerLat = h / region.latitudeDelta;
  const cells = new Map<string, MapClub[]>();
  for (const c of placed) {
    const x = Math.floor(((c.point.lng - (region.longitude - region.longitudeDelta / 2)) * pxPerLng) / cellPx);
    const y = Math.floor((((region.latitude + region.latitudeDelta / 2) - c.point.lat) * pxPerLat) / cellPx);
    const k = `${x}:${y}`;
    const l = cells.get(k);
    if (l) l.push(c); else cells.set(k, [c]);
  }
  return [...cells.values()].map((cs) => {
    const ids = cs.map((c) => c.id).sort();
    const point = cs.length === 1 ? cs[0].point
      : { lat: cs.reduce((n, c) => n + c.point.lat, 0) / cs.length, lng: cs.reduce((n, c) => n + c.point.lng, 0) / cs.length };
    return { key: ids.join("|"), point, clubs: [...cs].sort((a, b) => Number(b.free) - Number(a.free) || a.name.localeCompare(b.name)) };
  }).sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * 12 Dec: the selection is the set of club ids that was tapped, not the cluster key. The grid regroups when the map
 * moves or gets shorter for the card, so a key can vanish while the same clubs are still there; the card stays on the
 * clubs that were tapped and closes only when none of them is left (filters changed, club gone).
 */
export function selectionCluster(clubs: MapClub[], ids: string[] | null): Cluster | null {
  if (!ids?.length) return null;
  const want = new Set(ids);
  const cs = clubs.filter((c) => want.has(c.id));
  if (!cs.length) return null;
  const point = cs.length === 1 ? cs[0].point : { lat: cs.reduce((n, c) => n + c.point.lat, 0) / cs.length, lng: cs.reduce((n, c) => n + c.point.lng, 0) / cs.length };
  return { key: cs.map((c) => c.id).sort().join("|"), point, clubs: [...cs].sort((a, b) => Number(b.free) - Number(a.free) || a.name.localeCompare(b.name)) };
}

/** A region that shows every point given (with a margin), or all of Lebanon when there is nothing to fit. */
export function regionAround(points: LatLng[], fallback: MapRegion = LEBANON): MapRegion {
  const ps = points.filter(inLebanon);
  if (!ps.length) return fallback;
  const lats = ps.map((p) => p.lat), lngs = ps.map((p) => p.lng);
  const s = Math.min(...lats), n = Math.max(...lats), w = Math.min(...lngs), e = Math.max(...lngs);
  return clampRegion({ latitude: (s + n) / 2, longitude: (w + e) / 2, latitudeDelta: (n - s) * 1.4 + 0.02, longitudeDelta: (e - w) * 1.4 + 0.02 });
}

/** Near me: centred on the player's approximate point, about 15 km across. Outside Lebanon: all of Lebanon. */
export function regionNear(origin: LatLng | null): MapRegion {
  if (!origin || !inLebanon(origin)) return LEBANON;
  return clampRegion({ latitude: origin.lat, longitude: origin.lng, latitudeDelta: 0.14, longitudeDelta: 0.14 });
}

export function zoom(region: MapRegion, factor: number): MapRegion {
  return clampRegion({ ...region, latitudeDelta: region.latitudeDelta * factor, longitudeDelta: region.longitudeDelta * factor });
}

export function clampRegion(r: MapRegion): MapRegion {
  const d = (x: number) => Math.min(MAX_DELTA, Math.max(MIN_DELTA, Number.isFinite(x) ? x : LEBANON.latitudeDelta));
  return { latitude: Number.isFinite(r.latitude) ? r.latitude : LEBANON.latitude, longitude: Number.isFinite(r.longitude) ? r.longitude : LEBANON.longitude,
    latitudeDelta: d(r.latitudeDelta), longitudeDelta: d(r.longitudeDelta) };
}

/** What a marker says to a screen reader, and the same words the preview shows. Never "available to book":
 *  free times are what was read, and the club page checks them again (booking_quote) before anything is booked. */
export function markerLabel(c: MapClub, timeOf: (iso: string) => string): string {
  const parts = [c.name];
  if (c.km !== null) parts.push(distanceLabel(c.km).a11y);
  parts.push(c.free ? `free times from ${timeOf(c.starts[0])}` : "no free times on this day");
  return parts.join(", ");
}
export function clusterLabel(cl: Cluster): string {
  const free = cl.clubs.filter((c) => c.free).length;
  return `${cl.clubs.length} clubs here, ${free} with free times. Double tap to list them.`;
}

/** The free times shown are a reading, not a reservation. */
export function freshnessWords(readAt: number | null, timeOf: (ms: number) => string): string {
  return readAt ? `Free times as read at ${timeOf(readAt)}. They are checked again when you book.` : "Free times are checked again when you book.";
}

/**
 * Readiness (13 Dec, MapLibre): onDidFinishLoadingMap (style and the tiles on screen loaded) on iOS and Android alike
 * counts as success; onDidFailLoadingMap (style or tiles could not be fetched: OpenFreeMap down, offline) is a failure
 * at once; neither within MAP_LOAD_TIMEOUT_MS is a failure too. A failure shows the list with a note. The screen also
 * refuses the map while the phone is offline (courts.tsx), and the List stays one tap away above the map.
 */
export const MAP_LOADED_EVENT = "onDidFinishLoadingMap" as const;
export const MAP_FAILED_EVENT = "onDidFailLoadingMap" as const;

/** MapLibre speaks in bounds [west, south, east, north]; the app's clustering speaks in regions. */
export type Bounds = [number, number, number, number];
export const regionToBounds = (r: MapRegion): Bounds =>
  [r.longitude - r.longitudeDelta / 2, r.latitude - r.latitudeDelta / 2, r.longitude + r.longitudeDelta / 2, r.latitude + r.latitudeDelta / 2];
export const boundsToRegion = ([w, s, e, n]: Bounds): MapRegion =>
  ({ latitude: (s + n) / 2, longitude: (w + e) / 2, latitudeDelta: Math.abs(n - s), longitudeDelta: Math.abs(e - w) });
export const MAP_LOAD_TIMEOUT_MS = 15_000;

/** The map keeps at least this much height (dp) when the preview card opens under it. */
export const MAP_MIN_VISIBLE = 160;

/** Same point (to about 1 m): used so Near me recentres only when the approximate point really changed. */
export const samePoint = (a: LatLng | null, b: LatLng | null) =>
  a === b || (!!a && !!b && Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5);

/** The List/Map choice is remembered on this phone; nothing about where the player is, is stored. */
export type CourtsView = "list" | "map";
export const VIEW_KEY = "matchslot.courts.view.v1";
export async function loadView(store: { getItem(k: string): Promise<string | null> }): Promise<CourtsView> {
  try { return (await store.getItem(VIEW_KEY)) === "map" ? "map" : "list"; } catch { return "list"; }
}
export async function saveView(store: { setItem(k: string, v: string): Promise<void> }, v: CourtsView): Promise<void> {
  try { await store.setItem(VIEW_KEY, v); } catch { /* a failed write only means the list opens next time */ }
}
