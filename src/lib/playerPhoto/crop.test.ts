import { describe, it, expect } from "vitest";
import { MIN_SIDE, OUT_MAX, ZOOM_MAX, clampView, drag, initialView, maxZoom, outSide, square, zoomTo } from "./crop";

describe("photo crop geometry (photo UX, 18 Dec)", () => {
  it("starts centred, covering the shorter side (landscape and portrait)", () => {
    expect(square(4000, 3000, initialView(4000, 3000))).toEqual({ sx: 500, sy: 0, side: 3000 });
    expect(square(3000, 4000, initialView(3000, 4000))).toEqual({ sx: 0, sy: 500, side: 3000 });
  });
  it("the chosen square never leaves the photo, whatever the drag", () => {
    const w = 4000, h = 3000;
    let v = zoomTo(w, h, initialView(w, h), 2);
    for (const [dx, dy] of [[5000, 0], [-9000, 0], [0, 9000], [0, -9000], [123, -45]]) {
      v = drag(w, h, v, dx, dy, 300);
      const s = square(w, h, v);
      expect(s.sx).toBeGreaterThanOrEqual(0); expect(s.sy).toBeGreaterThanOrEqual(0);
      expect(s.sx + s.side).toBeLessThanOrEqual(w + 1e-9); expect(s.sy + s.side).toBeLessThanOrEqual(h + 1e-9);
    }
  });
  it("a drag moves the photo with the finger: right shows more of the left side", () => {
    const v = zoomTo(4000, 3000, initialView(4000, 3000), 2);
    expect(square(4000, 3000, drag(4000, 3000, v, 30, 0, 300)).sx).toBeLessThan(square(4000, 3000, v).sx);
  });
  it("zoom stays between 1 and the limit; never a square smaller than the stored 256 px when the photo allows", () => {
    expect(maxZoom(4000, 3000)).toBe(ZOOM_MAX);
    expect(maxZoom(600, 400)).toBeCloseTo(400 / MIN_SIDE);
    expect(maxZoom(200, 200)).toBe(1);
    expect(zoomTo(4000, 3000, initialView(4000, 3000), 99).zoom).toBe(ZOOM_MAX);
    expect(zoomTo(4000, 3000, initialView(4000, 3000), 0.2).zoom).toBe(1);
    expect(square(600, 400, zoomTo(600, 400, initialView(600, 400), 99)).side).toBeCloseTo(MIN_SIDE);
  });
  it("zooming out pulls an edge view back inside", () => {
    const w = 4000, h = 3000;
    const edge = drag(w, h, zoomTo(w, h, initialView(w, h), 4), 99999, 99999, 300);
    const out = clampView(w, h, { ...edge, zoom: 1 });
    expect(square(w, h, out)).toEqual({ sx: out.cx - 1500, sy: 0, side: 3000 });
    expect(out.cx - 1500).toBeGreaterThanOrEqual(0);
  });
  it("sends at most 640 px, never upscaled", () => {
    expect(outSide({ sx: 0, sy: 0, side: 3000 })).toBe(OUT_MAX);
    expect(outSide({ sx: 0, sy: 0, side: 300.4 })).toBe(300);
  });
});
