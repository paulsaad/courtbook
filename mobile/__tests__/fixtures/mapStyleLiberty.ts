/** A small stand-in for OpenFreeMap's Liberty style and its TileJSON (shape as served, 12 Dec): only the parts the
 *  pinning reads. Hosts are the real ones. */
export const LIBERTY_STYLE = {
  version: 8,
  name: "Liberty",
  sources: {
    openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    ne2_shaded: { type: "raster", url: "https://tiles.openfreemap.org/natural_earth/ne2sr", tileSize: 256, maxzoom: 6 },
  },
  sprite: "https://tiles.openfreemap.org/sprites/ofm_f384/ofm",
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  layers: [{ id: "background", type: "background" }, { id: "road_minor", type: "line", source: "openmaptiles", "source-layer": "transportation" }],
};
export const TILEJSON: Record<string, Record<string, unknown>> = {
  "https://tiles.openfreemap.org/planet": {
    tilejson: "3.0.0", minzoom: 0, maxzoom: 14, bounds: [-180, -85.05, 180, 85.05],
    tiles: ["https://tiles.openfreemap.org/planet/20261122_001001_pt/{z}/{x}/{y}.pbf"],
    attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>',
  },
  "https://tiles.openfreemap.org/natural_earth/ne2sr": { tilejson: "3.0.0", minzoom: 0, maxzoom: 6, tiles: ["https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png"] },
};
