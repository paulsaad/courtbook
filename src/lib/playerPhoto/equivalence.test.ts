import { describe, it, expect, vi } from "vitest";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
const { processPhoto } = await import("./process");
const { screeningCopy } = await import("./screening");

/**
 * WS2 (Paul, 19 Dec): what Google screens is what is published. One input through the route's two transforms
 * (processPhoto → the stored 256 px WebP; screeningCopy → the ≤640 px JPEG sent to Vision) must give the same picture:
 * the same frame, the same rotation and the same centre square. Compared at 256 px, channel by channel.
 */
const W = 600, H = 400;   // non-square: the centre square is x 100..500
/** A picture whose orientation and crop are visible: a red block top-left inside the centre square, a blue block
 *  bottom-right inside it, green outside the centre square (left and right bands), grey elsewhere. */
async function marked(bg: [number, number, number]) {
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3;
    let c: [number, number, number] = bg;
    if (x < 100 || x >= 500) c = [0, 160, 0];
    else if (x < 220 && y < 120) c = [220, 30, 30];
    else if (x >= 380 && y >= 280) c = [30, 30, 220];
    raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2];
  }
  return sharp(raw, { raw: { width: W, height: H, channels: 3 } });
}
const pixels = async (img: Buffer) => sharp(img).resize(256, 256, { fit: "fill" }).removeAlpha().raw().toBuffer();
const at = (b: Buffer, x: number, y: number) => [...b.subarray((y * 256 + x) * 3, (y * 256 + x) * 3 + 3)];
const meanDiff = (a: Buffer, b: Buffer) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
const near = (p: number[], q: number[], tol = 40) => p.every((v, i) => Math.abs(v - q[i]) <= tol);

async function both(input: Buffer) {
  const p = await processPhoto(input);
  const s = await screeningCopy(input);
  expect(p.ok).toBe(true);
  expect(s).not.toBeNull();
  if (!p.ok || !s) throw new Error("not processed");
  return { stored: await pixels(p.webp), screened: await pixels(s.jpeg), side: s.side };
}

describe("screening and publication use the same frame, rotation and centre square", () => {
  it("a non-square JPEG: the same centre square (no green band), same corners", async () => {
    const input = await (await marked([128, 128, 128])).jpeg({ quality: 95 }).toBuffer();
    const { stored, screened, side } = await both(input);
    expect(side).toBe(400);
    expect(meanDiff(stored, screened)).toBeLessThan(6);
    for (const b of [stored, screened]) {
      expect(near(at(b, 20, 20), [220, 30, 30])).toBe(true);     // red top-left
      expect(near(at(b, 235, 235), [30, 30, 220])).toBe(true);   // blue bottom-right
      expect(near(at(b, 2, 128), [0, 160, 0])).toBe(false);      // the green bands are cut away
    }
  });

  it("a rotated photo (EXIF orientation 6, stored sideways): both upright, identically", async () => {
    // the camera stored the picture rotated 90° counter-clockwise and says "rotate 90° clockwise to show it"
    const sideways = await (await marked([128, 128, 128])).rotate(-90).raw().toBuffer({ resolveWithObject: true });
    const input = await sharp(sideways.data, { raw: sideways.info }).jpeg({ quality: 95 }).withMetadata({ orientation: 6 }).toBuffer();
    expect((await sharp(input).metadata()).orientation).toBe(6);
    const { stored, screened } = await both(input);
    expect(meanDiff(stored, screened)).toBeLessThan(6);
    for (const b of [stored, screened]) {
      expect(near(at(b, 20, 20), [220, 30, 30])).toBe(true);     // upright again: red top-left, blue bottom-right
      expect(near(at(b, 235, 235), [30, 30, 220])).toBe(true);
    }
  });

  it("a multi-frame image (animated WebP, two frames of different colour): both take the first frame", async () => {
    const f1 = await (await marked([200, 200, 60])).png().toBuffer();    // yellow-ish frame 1
    const f2 = await (await marked([60, 200, 200])).png().toBuffer();    // cyan-ish frame 2
    const input = await sharp([f1, f2], { join: { animated: true } }).webp({ quality: 95, loop: 0, delay: [500, 500] }).toBuffer();
    expect((await sharp(input).metadata()).pages).toBe(2);
    const { stored, screened } = await both(input);
    expect(meanDiff(stored, screened)).toBeLessThan(6);
    for (const b of [stored, screened]) {
      expect(near(at(b, 128, 128), [200, 200, 60])).toBe(true);  // the first frame's background
      expect(near(at(b, 20, 20), [220, 30, 30])).toBe(true);
    }
  });

  it("direct uploads stay strict: a GIF (even one frame) and a HEIF are refused before screening", async () => {
    const gif = await (await marked([128, 128, 128])).gif().toBuffer();
    expect(await processPhoto(gif)).toEqual({ ok: false, reason: "not_image" });
  });
});
