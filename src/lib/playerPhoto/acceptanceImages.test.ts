import { describe, it, expect, vi, beforeAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("server-only", () => ({}));
const { processPhoto } = await import("./process");
const { screeningCopy } = await import("./screening");

/** WS3 (19 Dec): the AUTH-PH1 acceptance images (scripts/photo-screening-fixtures.mjs; no person, no face) do what the
 *  procedure says, up to the point where Google is called: pass-* are decoded, re-encoded and screened as a ≤640 px
 *  copy (so each costs exactly one Vision request on staging); refuse-* are refused before any unit is taken. */
let dir = "";
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "phfix-"));
  execFileSync(process.execPath, ["scripts/photo-screening-fixtures.mjs", dir], { stdio: "ignore" });
});

describe("photo acceptance images", () => {
  for (const f of ["pass-court.jpg", "pass-gradient.png", "pass-shapes.webp", "pass-large.jpg"]) {
    it(`${f}: stored as a 256 px WebP, screened as a copy of at most 640 px`, async () => {
      const input = readFileSync(join(dir, f));
      const p = await processPhoto(input);
      expect(p.ok).toBe(true);
      if (p.ok) expect([p.width, p.height]).toEqual([256, 256]);
      const copy = await screeningCopy(input);
      expect(copy).not.toBeNull();
      expect(copy!.side).toBeLessThanOrEqual(640);
    });
  }
  for (const f of ["refuse-not-image.jpg", "refuse-gif.gif"]) {
    it(`${f}: posted directly, refused as not a photo, before the daily cap or Google (the website and app convert a chosen GIF to a still JPEG first)`, async () => {
      expect(await processPhoto(readFileSync(join(dir, f)))).toEqual({ ok: false, reason: "not_image" });
    });
  }
});
