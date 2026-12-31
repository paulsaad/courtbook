/**
 * The map's hosts, pinned (12 Dec, Main's privacy review of p7, finding 1). Every address the phone will contact for the
 * map comes from a style and TileJSON the app has checked: https, on tiles.openfreemap.org, nothing else.
 */
import { buildPinnedStyle, hostAllowed, loadPinnedStyle, MapHostError, __setStyleLoader, type StyleFetch } from "../lib/mapStylePinned";
import { LIBERTY_STYLE, TILEJSON } from "./fixtures/mapStyleLiberty";

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const served = (style: unknown = LIBERTY_STYLE, tj: Record<string, unknown> = TILEJSON) => {
  const calls: { url: string; init: Parameters<StyleFetch>[1] }[] = [];
  const f: StyleFetch = async (url, init) => { calls.push({ url, init }); return { ok: true, json: async () => (url.endsWith("/styles/liberty") ? style : tj[url]) }; };
  return { f, calls };
};

describe("pinned map style", () => {
  it("S1 the served style becomes a checked style with the tile addresses written in; only allowed hosts are asked", async () => {
    const { f, calls } = served();
    const s = await buildPinnedStyle(f) as { sources: Record<string, Record<string, unknown>> };
    expect(s.sources.openmaptiles).toMatchObject({ type: "vector", tiles: ["https://tiles.openfreemap.org/planet/20261122_001001_pt/{z}/{x}/{y}.pbf"], maxzoom: 14 });
    expect(s.sources.openmaptiles.url).toBeUndefined();          // no TileJSON lookup left to the native side
    expect(s.sources.ne2_shaded).toMatchObject({ type: "raster", tileSize: 256, maxzoom: 6 });
    expect(calls.map((c) => c.url)).toEqual(["https://tiles.openfreemap.org/styles/liberty", "https://tiles.openfreemap.org/planet", "https://tiles.openfreemap.org/natural_earth/ne2sr"]);
  });
  it("S2 requests carry no app credentials (credentials omit, no Authorization header)", async () => {
    const { f, calls } = served();
    await buildPinnedStyle(f);
    for (const c of calls) {
      expect(c.init.credentials).toBe("omit");
      expect(Object.keys(c.init.headers).map((h) => h.toLowerCase())).not.toContain("authorization");
    }
  });
  it.each([
    ["glyphs on another host", (s: Record<string, unknown>) => { s.glyphs = "https://fonts.example.com/{fontstack}/{range}.pbf"; }],
    ["sprite on another host", (s: Record<string, unknown>) => { s.sprite = "https://cdn.example.com/sprite"; }],
    ["a source's TileJSON on another host", (s: Record<string, unknown>) => { (s.sources as Record<string, Record<string, unknown>>).openmaptiles.url = "https://tiles.example.com/planet"; }],
    ["a source with inline tiles on another host", (s: Record<string, unknown>) => { (s.sources as Record<string, unknown>).extra = { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"] }; }],
    ["plain http on the right host", (s: Record<string, unknown>) => { s.glyphs = "http://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf"; }],
    ["an address hidden in a layer", (s: Record<string, unknown>) => { (s.layers as unknown[]).push({ id: "x", type: "raster", source: "ne2_shaded", metadata: { u: "https://tracker.example.com/p" } }); }],
  ])("S3 refused: %s", async (_what, change) => {
    const style = clone(LIBERTY_STYLE) as unknown as Record<string, unknown>;
    change(style);
    await expect(buildPinnedStyle(served(style).f)).rejects.toBeInstanceOf(MapHostError);
  });
  it("S4 refused: the TileJSON's tiles moved to another host", async () => {
    const tj = clone(TILEJSON);
    tj["https://tiles.openfreemap.org/planet"].tiles = ["https://cdn.example.com/planet/{z}/{x}/{y}.pbf"];
    await expect(buildPinnedStyle(served(LIBERTY_STYLE, tj).f)).rejects.toBeInstanceOf(MapHostError);
  });
  it("S5 attribution links (shown, never fetched) are not addresses to contact", async () => {
    const s = await buildPinnedStyle(served().f) as { sources: Record<string, Record<string, unknown>> };
    expect(String(s.sources.openmaptiles.attribution)).toContain("openstreetmap.org/copyright");
  });
  it("S6 an unreadable or odd style fails (→ the List); a failure is not kept, so the next try reads again", async () => {
    await expect(buildPinnedStyle(async () => ({ ok: false, json: async () => ({}) }))).rejects.toThrow();
    await expect(buildPinnedStyle(served({ nope: 1 }).f)).rejects.toThrow(/unexpected shape/);
    let n = 0;
    __setStyleLoader(async () => { n++; if (n === 1) throw new Error("down"); return { version: 8, sources: {}, layers: [] }; });
    await expect(loadPinnedStyle()).rejects.toThrow("down");
    await expect(loadPinnedStyle()).resolves.toMatchObject({ version: 8 });
    await loadPinnedStyle();
    expect(n).toBe(2);                                                 // read once per session after success
  });
  it("S7 a slow server: each read is limited (10 s), then fails", async () => {
    jest.useFakeTimers();
    try {
      const f: StyleFetch = (_u, init) => new Promise((_r, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted"))));
      const p = buildPinnedStyle(f);
      jest.advanceTimersByTime(10_001);
      await expect(p).rejects.toThrow("aborted");
    } finally { jest.useRealTimers(); }
  });
  it("S8 hostAllowed: https on tiles.openfreemap.org only; no lookalikes or credentials in the address", () => {
    expect(hostAllowed("https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf")).toBe(true);
    for (const bad of ["https://tiles.openfreemap.org.evil.com/x", "https://user:pw@tiles.openfreemap.org/x", "https://openfreemap.org/x", "ftp://tiles.openfreemap.org/x", 42, undefined])
      expect(hostAllowed(bad)).toBe(false);
  });
  it("S9 privacy: the tiles stop at zoom 14 (a tile covers about 2 km in Lebanon), so the provider never learns a finer area", async () => {
    const s = await buildPinnedStyle(served().f) as { sources: Record<string, Record<string, unknown>> };
    expect(s.sources.openmaptiles.maxzoom).toBe(14);
  });
});
