/**
 * The map's hosts, pinned (12 Dec, Main's privacy review of p7, finding 1). The style is fetched at run time and its
 * own `sources`, `glyphs` and `sprite` decide which servers the phone contacts; until now only the style's address was
 * checked. Here the app reads the style and the TileJSON of each tiled source itself, requires every address in them
 * to be https on MAP_HOSTS, and hands MapLibre the checked style with the tile addresses written in (no further TileJSON
 * lookups by the native side). Anything else → an error → the List (ClubMap reports a load failure).
 *
 * Requests carry no app credentials: plain fetch, `credentials: "omit"`, no Authorization header (the app installs no
 * global fetch wrapper; Supabase uses its own client). Bounded: the style plus one TileJSON per tiled source (two for
 * OpenFreeMap's Liberty), each with a 10 s limit, once per app session (a failure is not cached, so "Try the map
 * again" reads them afresh).
 */
import { MAP_HOSTS, MAP_STYLE_URL } from "./mapStyle";

export class MapHostError extends Error {
  constructor(what: string) { super(`map address not allowed: ${what}`); this.name = "MapHostError"; }
}
type Json = Record<string, unknown>;
export type StyleFetch = (url: string, init: { signal: AbortSignal; credentials: "omit"; headers: Record<string, string> }) =>
  Promise<{ ok: boolean; json(): Promise<unknown> }>;

const TILEJSON_TYPES = new Set(["vector", "raster", "raster-dem"]);
const FROM_TILEJSON = ["minzoom", "maxzoom", "bounds", "attribution", "scheme", "tileSize", "encoding"] as const;

/** https, and a host on MAP_HOSTS. Template parts ({z}, {fontstack}…) are allowed in the path only. */
export function hostAllowed(u: unknown): boolean {
  if (typeof u !== "string") return false;
  try {
    const x = new URL(u.replace(/\{[^}]*\}/g, "x"));
    return x.protocol === "https:" && (MAP_HOSTS as readonly string[]).includes(x.hostname) && !x.username && !x.password;
  } catch { return false; }
}

const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

/** Every https?:// string anywhere in the result, outside attribution texts (shown, never fetched), must be allowed. */
function scan(v: unknown, path: string): void {
  if (typeof v === "string") { if (/^\s*https?:\/\//i.test(v) && !hostAllowed(v.trim())) throw new MapHostError(path); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => scan(x, `${path}[${i}]`)); return; }
  if (isObj(v)) for (const [k, x] of Object.entries(v)) if (k !== "attribution") scan(x, `${path}.${k}`);
}

export async function buildPinnedStyle(fetchFn: StyleFetch, timeoutMs = 10_000): Promise<Json> {
  const get = async (url: string, what: string): Promise<unknown> => {
    if (!hostAllowed(url)) throw new MapHostError(what);
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const r = await fetchFn(url, { signal: ac.signal, credentials: "omit", headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error(`map ${what}: not available`);
      return await r.json();
    } finally { clearTimeout(t); }
  };
  const style = await get(MAP_STYLE_URL, "style");
  if (!isObj(style) || !isObj(style.sources) || !Array.isArray(style.layers)) throw new Error("map style: unexpected shape");
  if (style.glyphs !== undefined && !hostAllowed(style.glyphs)) throw new MapHostError("glyphs");
  if (style.sprite !== undefined) {
    const sprites = Array.isArray(style.sprite) ? style.sprite.map((s) => (isObj(s) ? s.url : undefined)) : [style.sprite];
    sprites.forEach((u, i) => { if (!hostAllowed(u)) throw new MapHostError(`sprite[${i}]`); });
  }
  const sources: Json = {};
  for (const [id, raw] of Object.entries(style.sources)) {
    if (!isObj(raw)) throw new Error(`map source ${id}: unexpected shape`);
    let s: Json = { ...raw };
    if (TILEJSON_TYPES.has(String(s.type)) && typeof s.url === "string") {
      const tj = await get(s.url, `source ${id}`);
      if (!isObj(tj) || !Array.isArray(tj.tiles) || tj.tiles.length === 0) throw new Error(`map source ${id}: no tiles`);
      tj.tiles.forEach((u, i) => { if (!hostAllowed(u)) throw new MapHostError(`source ${id} tiles[${i}]`); });
      const { url: _drop, ...rest } = s;   // eslint-disable-line @typescript-eslint/no-unused-vars
      s = { ...rest, tiles: tj.tiles };
      for (const k of FROM_TILEJSON) if (s[k] === undefined && tj[k] !== undefined) s[k] = tj[k];
    } else if (Array.isArray(s.tiles)) {
      s.tiles.forEach((u, i) => { if (!hostAllowed(u)) throw new MapHostError(`source ${id} tiles[${i}]`); });
    }
    sources[id] = s;
  }
  const pinned = { ...style, sources };
  scan(pinned, "style");
  return pinned;
}

let session: Promise<Json> | null = null;
let loader: () => Promise<Json> = () => buildPinnedStyle((u, i) => fetch(u, i) as never);
/** The checked style, read once per app session; a failure is forgotten so the next attempt reads again. */
export function loadPinnedStyle(): Promise<Json> {
  if (!session) session = loader().catch((e) => { session = null; throw e; });
  return session;
}
/** Tests only. */
export function __setStyleLoader(l: (() => Promise<Json>) | null): void {
  loader = l ?? (() => buildPinnedStyle((u, i) => fetch(u, i) as never));
  session = null;
}
