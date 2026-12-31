/**
 * The free map's style and credits (13 Dec).
 *
 * OpenFreeMap public instance: free, commercial use allowed, no API key, no registration, no limit on map views or
 * requests, no SLA (openfreemap.org; terms: openfreemap.org/tos). Data: OpenStreetMap (ODbL), tiles built with
 * OpenMapTiles. "Liberty" labels prefer the English name (name_en, then the local name), which suits Lebanon's mixed
 * Arabic/Latin naming.
 *
 * What the tile server receives: requests for the tiles of the area on screen, from the phone's network address; no
 * key, no account, no cookie (OpenFreeMap has none). The app never sends the player's position: the "you are here" dot
 * is drawn by the app from the rounded point Near me already holds.
 *
 * Attribution: OSMF's attribution guideline (2021) wants the credit visible without interaction, on the map or
 * adjacent to it. MapLibre's own (i) button is kept, and the text below is always shown directly under the map
 * (ClubMapParts.MapCredits).
 */
export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
export const MAP_CREDITS = "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap";
/** Each credit opens its source (13 Dec): OSM's copyright and licence page (ODbL), as OSMF's guideline asks, the
 *  OpenMapTiles project and OpenFreeMap. Fixed https addresses, opened in the in-app browser. */
export const MAP_CREDIT_LINKS = [
  { label: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" },
  { label: "© OpenMapTiles", url: "https://www.openmaptiles.org/" },
  { label: "OpenFreeMap", url: "https://openfreemap.org/" },
] as const;
/** Hosts the map may contact: the style, tiles, fonts and sprites all come from here (checked by a test). */
export const MAP_HOSTS = ["tiles.openfreemap.org"] as const;
