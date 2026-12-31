import { describe, it, expect, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
const { processPhoto } = await import("./process");
const { screeningCopy } = await import("./screening");

/**
 * WS2 (19 Dec): the JPEGs a real browser SENT for an animated GIF and a rotated, non-square JPEG (written by
 * supabase/tests/web_e2e/photo_formats.mjs, run through photo_flow.sh with SCRIPT=photo_formats.mjs), through the
 * route's two transforms: the published 256 px WebP and the screened ≤640 px JPEG are the same picture, and it is the
 * first frame, upright. Runs only when PHOTO_SENT names that folder (the browser run); skipped in the ordinary suite.
 */
const DIR = process.env.PHOTO_SENT ?? "";
const near = (p: number[], q: number[], tol = 45) => p.every((v, i) => Math.abs(v - q[i]) <= tol);
const grid = async (b: Buffer) => sharp(b).resize(256, 256, { fit: "fill" }).removeAlpha().raw().toBuffer();
const at = (b: Buffer, x: number, y: number) => [...b.subarray((y * 256 + x) * 3, (y * 256 + x) * 3 + 3)];

describe.skipIf(!DIR)("what the browser sent: screened and published copies agree", () => {
  for (const name of ["gif", "rotated"]) {
    it(`${name}: published (256 px WebP) and screened (≤640 px JPEG) are the same first frame, upright`, async () => {
      const file = `${DIR}/sent-${name}.jpg`;
      expect(existsSync(file)).toBe(true);
      const input = readFileSync(file);
      const p = await processPhoto(input);
      const s = await screeningCopy(input);
      expect(p.ok).toBe(true);
      expect(s).not.toBeNull();
      if (!p.ok || !s) return;
      expect([p.width, p.height]).toEqual([256, 256]);
      expect(s.side).toBeLessThanOrEqual(640);
      const [a, b] = [await grid(p.webp), await grid(s.jpeg)];
      let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
      expect(d / a.length).toBeLessThan(6);
      for (const g of [a, b]) {
        expect(near(at(g, 15, 15), [220, 30, 30])).toBe(true);
        expect(near(at(g, 240, 240), [30, 30, 220])).toBe(true);
        expect(near(at(g, 128, 128), [200, 200, 60])).toBe(true);
      }
    });
  }
});
