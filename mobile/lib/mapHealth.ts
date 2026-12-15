/**
 * Map health (13 Dec, Paul's review of p5): whether the interactive map is actually showing streets.
 *
 * A loaded STYLE is not a visible map: the style, sprite and fonts can arrive while every tile request fails (tile
 * server down, a captive portal, a very slow link). So the map counts as ready only when the map itself reports
 * features drawn from the tiles on screen (MapLibre's queryRenderedFeatures, sampled in a few small boxes: markers are
 * app views, not map features, so they never count). Until then the load timeout keeps running.
 *
 * After it was ready, the provider can still fail (OpenFreeMap down, the connection lost mid-way). Tiles already on
 * screen stay cached; a screen that has become EMPTY of map features twice in a row, on an area wide enough that the
 * map always has something there (MAP_PROBE_MIN_SPAN), counts as "stopped". A close-up of an empty field is not
 * judged (inconclusive). A failure shows the list with a note and a "Try the map again" button (courts.tsx); going
 * offline hides the map and coming back online shows it again, freshly loaded.
 *
 * Pure: no React, no timers. ClubMap.tsx feeds it events.
 */
export type MapFailure = "style" | "timeout" | "stopped";
export type MapHealth =
  | { phase: "loading" }
  | { phase: "ready"; strikes: number }
  | { phase: "failed"; why: MapFailure };
export type MapHealthEvent =
  | { type: "failEvent" }                              // MapLibre's onDidFailLoadingMap (style or its resources)
  | { type: "timeout" }                                // MAP_LOAD_TIMEOUT_MS passed since the map was mounted
  | { type: "probe"; features: number; span: number; useful?: number }  // features found in the sample boxes (any; of them, roads or places); the region's latitude span
  | { type: "probeError" };                            // the query itself failed: tells us nothing either way

/** The whole load (style, sprite, fonts AND the first visible tiles) must finish within this. Slow mobile links in
 *  Lebanon: 20 s (was 15 s while only the style was awaited). */
export const MAP_LOAD_TIMEOUT_MS = 20_000;
/** Below this latitude span (about 2 km) an empty screen may just be an empty place: not judged. */
export const MAP_PROBE_MIN_SPAN = 0.02;
/** After ready, a check every this long while the map is shown, whatever MapLibre reports (12 Dec review: a stall that
 *  fires no render event is still noticed). Bounded: five small queries, at most one pending. */
export const MAP_BACKSTOP_MS = 30_000;
/** OpenMapTiles schema 3.x `class` values that make a map usable for finding a club: roads (transportation and
 *  transportation_name) and settlements (place). Keyed on the schema, not on the style's layer ids, which OpenFreeMap may
 *  rename; an unknown schema leaves the map not ready → the list (fail closed). */
export const USEFUL_CLASSES = new Set([
  "motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "track", "path", "busway", "raceway",
  "motorway_construction", "trunk_construction", "primary_construction", "secondary_construction", "tertiary_construction", "minor_construction",
  "city", "town", "village", "hamlet", "suburb", "quarter", "neighbourhood",
]);
export function usefulCount(features: { properties?: Record<string, unknown> | null }[]): number {
  return features.filter((f) => USEFUL_CLASSES.has(String(f.properties?.class ?? ""))).length;
}
/** Consecutive empty wide screens after ready that mean the provider stopped. */
export const MAP_EMPTY_STRIKES = 2;
/** While loading, and after one empty screen, sample again after this long. */
export const MAP_REPROBE_MS = 2_000;

export const initialHealth: MapHealth = { phase: "loading" };

export function stepHealth(h: MapHealth, e: MapHealthEvent): MapHealth {
  if (h.phase === "failed") return h;                                    // absorbing: only a remount starts again
  if (e.type === "probeError") return h;
  if (h.phase === "loading") {
    if (e.type === "failEvent") return { phase: "failed", why: "style" };
    if (e.type === "timeout") return { phase: "failed", why: "timeout" };
    // ready only when streets or place names are drawn (12 Dec review): water or land alone is not a usable map
    return (e.useful ?? e.features) > 0 ? { phase: "ready", strikes: 0 } : h;   // otherwise tiles may still be coming; the timeout decides
  }
  // ready
  if (e.type === "failEvent") return { phase: "failed", why: "stopped" };
  if (e.type === "timeout") return h;
  if (e.features > 0) return h.strikes === 0 ? h : { phase: "ready", strikes: 0 };
  if (e.span < MAP_PROBE_MIN_SPAN) return h;                             // a close-up of an empty place: inconclusive
  const strikes = h.strikes + 1;
  return strikes >= MAP_EMPTY_STRIKES ? { phase: "failed", why: "stopped" } : { phase: "ready", strikes };
}

/** Five small boxes (centre and the four quarters) in map pixels: cheap to query, and an empty result means the map
 *  drew nothing from tiles in any of them. MapLibre's pixel bounds: [[left, top], [right, bottom]]. */
export type PixelBox = [[number, number], [number, number]];
export function probeBoxes(width: number, height: number, half = 48): PixelBox[] {
  const pts: [number, number][] = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
  return pts.map(([fx, fy]) => {
    const x = Math.round(width * fx), y = Math.round(height * fy);
    return [[Math.max(0, x - half), Math.max(0, y - half)], [Math.min(width, x + half), Math.min(height, y + half)]];
  });
}

/** What the screen says after a failure (courts.tsx). */
export function failureWords(why: MapFailure): string {
  return why === "stopped"
    ? "The map stopped loading (the map service can't be reached right now). Here is the list."
    : "The map couldn't load (no connection to the map service?). Here is the list.";
}
