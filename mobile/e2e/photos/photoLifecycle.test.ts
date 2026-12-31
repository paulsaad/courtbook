/**
 * Photo lifecycle with REAL image files (make_fixtures.py): the app's own picker preparation (lib/photoPicker.ts) asks
 * the image library for a crop and a resize; this suite performs exactly those operations on the real fixture with
 * Pillow (the library stand-in), then sends the result through the app's own upload code (lib/playerPhoto.ts) to a
 * stand-in of the website route answering with the recorded server answers of the screening contract. No Google
 * Vision, no network: nothing leaves the machine. Run: bash e2e/photos/run.sh
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const DIR = process.env.PHOTO_FIXTURES ?? "/tmp/matchslot-photo-fixtures";
type Op = { crop?: { originX: number; originY: number; width: number; height: number }; resize?: { width: number; height: number } };
let mockOps: Op = {}; let mockSrc = ""; let mockOut = 0;
jest.mock("../../lib/supabase", () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///tmp/" } }, File: jest.fn(() => ({ delete: () => {}, exists: false })) }));
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn(), UIImagePickerPreferredAssetRepresentationMode: { Current: "current" } }));
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  ImageManipulator: { manipulate: (uri: string) => { mockSrc = uri.replace("file://", ""); mockOps = {}; return {
    crop: (c: Op["crop"]) => { mockOps.crop = c; }, resize: (r: Op["resize"]) => { mockOps.resize = r; },
    renderAsync: async () => ({ saveAsync: async (o: { compress: number }) => {
      const out = `/tmp/matchslot-prepared-${++mockOut}.jpg`;
      // the image library's work, done for real on the fixture: crop, resize, JPEG at the app's compression
      require("node:child_process").execFileSync("python3", [require("node:path").join(__dirname, "prepare.py"), mockSrc, out, JSON.stringify(mockOps), String(o.compress)]);
      return { uri: `file://${out}` };
    } }) }; } },
}));
import * as ImagePicker from "expo-image-picker";
import { pickSquarePhoto } from "../../lib/photoPicker";
import { MAX_UPLOAD, PHOTO_TEXT, SHRINK_TO, uploadPhoto, removePhoto, type UploadDeps, type RemoveDeps } from "../../lib/playerPhoto";

const manifest: { file: string; width: number | null; height: number | null; bytes: number }[] = existsSync(join(DIR, "manifest.json")) ? JSON.parse(readFileSync(join(DIR, "manifest.json"), "utf8")) : [];
const d = (send: UploadDeps["send"]): UploadDeps => ({ online: () => true, session: async () => ({ userId: "me", token: "tok" }), server: "https://local.invalid", send });
const pick = (f: { file: string; width: number | null; height: number | null }) => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({ canceled: false, assets: [{ uri: `file://${join(DIR, f.file)}`, width: f.width ?? 0, height: f.height ?? 0 }] });
  return pickSquarePhoto();
};
const dims = (p: string) => execFileSync("python3", ["-c", "import sys; from PIL import Image; im=Image.open(sys.argv[1]); print(im.width, im.height, im.format)", p]).toString().trim().split(" ");

// CI generates the files and sets REQUIRE_PHOTO_FIXTURES=1: there, missing files FAIL instead of skipping (review item 4)
test("the real photo fixtures are present where they are required", () => {
  if (process.env.REQUIRE_PHOTO_FIXTURES === "1") expect(manifest.length).toBeGreaterThan(0);
});
(manifest.length ? describe : describe.skip)("real fixtures through the app's preparation", () => {
  test.each(manifest.filter((m) => m.width).map((m) => [m.file, m] as const))("%s → a square JPEG of at most SHRINK_TO (640) px, under the upload limit", async (_f, m) => {
    const prepared = await pick(m);
    expect(prepared).not.toBeNull();
    const path = prepared!.uri.replace("file://", "");
    const [w, h, fmt] = dims(path);
    expect(w).toBe(h); expect(Number(w)).toBeLessThanOrEqual(SHRINK_TO); expect(fmt).toBe("JPEG");
    expect(Number(w)).toBe(Math.min(m.width!, m.height!, SHRINK_TO));        // never enlarged
    expect(statSync(path).size).toBeLessThan(MAX_UPLOAD);
  });

  test("a corrupt file cannot be prepared: an error, nothing sent", async () => {
    const send = jest.fn();
    await expect(pick({ file: "corrupt.jpg", width: 100, height: 100 })).rejects.toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("server answers (the #254 contract's own sentences) through the app's upload and removal", () => {
  const file = { uri: "file:///tmp/x.jpg", type: "image/jpeg", size: 200_000 };
  const T = PHOTO_TEXT;
  test("upload accepted while screening is pending: 'Waiting for approval', never presented as published", async () => {
    const r = await uploadPhoto(file, d(async () => ({ status: 200, body: { version: 7, state: "pending" } })), "me");
    expect(r).toEqual({ ok: true, version: 7, state: "pending" });
  });
  test("a 200 without a readable version is 'not confirmed', not saved", async () => {
    const r = await uploadPhoto(file, d(async () => ({ status: 200, body: "<html>" })), "me");
    expect(r).toMatchObject({ ok: false, uncertain: true, message: T.unconfirmed });
  });
  test.each([
    ["screening refused (422, server sentence)", 422, { error: "This photo can't be used." }, "This photo can't be used."],
    ["screening refused (422, no sentence)", 422, {}, T.refused],
    ["removed while being checked (409)", 409, {}, T.refused],
    ["uploads paused (503)", 503, { error: T.paused }, T.paused],
    ["screening unavailable (503)", 503, { error: T.screeningUnavailable }, T.screeningUnavailable],
    ["a gateway's 503 page is never 'paused'", 503, "<html>", T.screeningUnavailable],
    ["daily cap (503)", 503, { error: T.dailyCapReached }, T.dailyCapReached],
    ["hourly limit (429)", 429, {}, T.tooMany],
    ["too large (413)", 413, {}, T.tooLarge],
    ["wrong format (415)", 415, {}, T.notImage],
    ["rules not accepted (403)", 403, { error: T.rulesRequired }, T.rulesRequired],
    ["any other answer (500)", 500, {}, T.failed],
  ])("%s: not saved, its own sentence", async (_n, status, body, says) => {
    const r = await uploadPhoto(file, d(async () => ({ status, body })), "me");
    expect(r.ok).toBe(false); expect((r as { message: string }).message).toBe(says);
  });
  test("every refusal sentence that can follow a replacement says the previous photo is unchanged", () => {
    for (const t of [T.refused, T.paused, T.screeningUnavailable, T.dailyCapReached, T.failed]) expect(t).toMatch(/(previous|current) photo (is|hasn't) (unchanged|changed)/);
  });
  test("interrupted upload (sent, no answer): 'not confirmed', sent exactly once", async () => {
    const send = jest.fn(async () => { throw new TypeError("Network request failed"); });
    const r = await uploadPhoto(file, d(send), "me");
    expect(r).toMatchObject({ ok: false, uncertain: true }); expect(send).toHaveBeenCalledTimes(1);
  });
  test("a file over 4 MB is refused before anything is sent", async () => {
    const send = jest.fn();
    const r = await uploadPhoto({ ...file, size: MAX_UPLOAD + 1 }, d(send), "me");
    expect(r).toMatchObject({ ok: false, message: T.tooLarge }); expect(send).not.toHaveBeenCalled();
  });
  test("an account switch before sending: aborted, nothing sent; another account's session: nothing sent", async () => {
    const send = jest.fn();
    expect(await uploadPhoto(file, d(send), "me", () => false)).toMatchObject({ aborted: true });
    const other = { ...d(send), session: async () => ({ userId: "someone-else", token: "t" }) };
    expect((await uploadPhoto(file, other, "me")).ok).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  test("removal: failed (500), lost answer, and success", async () => {
    const rd = (remove: RemoveDeps["remove"]): RemoveDeps => ({ online: () => true, session: async () => ({ userId: "me", token: "tok" }), server: "https://local.invalid", remove });
    expect(await removePhoto(rd(async () => ({ status: 500, body: {} })), "me")).toEqual({ ok: false, message: T.removeFailed });
    expect(await removePhoto(rd(async () => { throw new TypeError("Network request failed"); }), "me")).toEqual({ ok: false, message: T.removeUnconfirmed });
    expect(await removePhoto(rd(async () => ({ status: 200, body: {} })), "me")).toEqual({ ok: true });
    expect(await removePhoto(rd(jest.fn()), "me", () => false)).toMatchObject({ aborted: true });
  });
});
