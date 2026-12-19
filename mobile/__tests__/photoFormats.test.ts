/**
 * Paul, 19 Dec: the app accepts every image the device's photo picker offers (JPEG, PNG, HEIC, WebP, GIF), converts it
 * on the phone, and uploads ONE static JPEG. Which frame of a GIF: these tests can't tell (the decoder is native). The
 * evidence is the native code of the installed SDK (PHOTO-FORMATS-093.md: iOS ImageIO index 0 / UIImage(data:), Android
 * Glide asBitmap) and the device check DEVICE-CHECKS-093 1.10; until 1.10 passes, "first frame" is not claimed. The server's strict file-type rule (jpeg|png|webp, judged from the
 * bytes; a GIF posted DIRECTLY to /api/player-photo is refused) is the website's own tests' subject, not this file's:
 * here, uploads THROUGH THE APP. Screening and publication derive from the exact bytes uploaded (route.ts), so the
 * picture the person saw on the crop screen is what is screened and published.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
const mockLaunch = jest.fn();
const mockSave = jest.fn(async (_o?: unknown) => ({ uri: "file:///cache/out.jpg" }));
const mockCtx = { crop: jest.fn(), resize: jest.fn(), renderAsync: jest.fn(async () => ({ width: 1600, height: 1200, saveAsync: mockSave })) };
const mockManipulate = jest.fn((..._a: unknown[]) => mockCtx);
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: (...a: unknown[]) => mockLaunch(...a), UIImagePickerPreferredAssetRepresentationMode: { Current: "current" } }));
jest.mock("expo-image-manipulator", () => ({ ImageManipulator: { manipulate: (...a: unknown[]) => mockManipulate(...a) }, SaveFormat: { JPEG: "jpeg" } }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn() }));
import { cropPhoto, pickPhoto } from "../lib/photoPicker";

beforeEach(() => { mockLaunch.mockReset(); mockManipulate.mockClear(); mockSave.mockClear(); Object.values(mockCtx).forEach((f) => (f as jest.Mock).mockClear()); });

const ASSETS = [
  { uri: "file:///cache/a.jpg", mimeType: "image/jpeg", fileName: "a.jpg" },
  { uri: "file:///cache/b.png", mimeType: "image/png", fileName: "b.png" },
  { uri: "file:///cache/c.heic", mimeType: "image/heic", fileName: "IMG_0001.HEIC" },
  { uri: "file:///cache/d.webp", mimeType: "image/webp", fileName: "d.webp" },
  { uri: "file:///cache/e.gif", mimeType: "image/gif", fileName: "animated.gif" },
];

describe("uploads through the app: every picker image is accepted and converted to one static JPEG", () => {
  it.each(ASSETS)("$mimeType is accepted (no format refusal in the app), decoded on the phone, saved as JPEG", async (asset) => {
    mockLaunch.mockResolvedValue({ canceled: false, assets: [{ ...asset, width: 2000, height: 1500 }] });
    const p = await pickPhoto();
    expect(p).not.toBeNull();
    expect(mockManipulate).toHaveBeenCalledWith(asset.uri, expect.objectContaining({ maxWidth: expect.any(Number) }));
    expect(mockSave).toHaveBeenCalledWith({ format: "jpeg", compress: 0.9 });   // the working copy is a JPEG, whatever came in
    const out = await cropPhoto(p!, { originX: 200, originY: 0, width: 1200, height: 1200 });
    expect(out.type).toBe("image/jpeg");                                        // what is uploaded: always a JPEG
    expect(mockSave).toHaveBeenLastCalledWith({ format: "jpeg", compress: 0.9 });
  });
  it("only images are offered by the picker (no videos), so an animated GIF is the only moving format; it leaves as a still", async () => {
    mockLaunch.mockResolvedValue({ canceled: true });
    await pickPhoto();
    expect(mockLaunch).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ["images"] }));
  });
});

describe("the upload sends exactly the file from the crop screen", () => {
  it("one part 'file': the cropped JPEG's own uri, image/jpeg; no other transform between the crop and the server", async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { liveUploadDeps } = require("../lib/playerPhoto") as typeof import("../lib/playerPhoto");
    const parts: [string, unknown][] = [];
    const realForm = global.FormData, realFetch = global.fetch;
    global.FormData = class { append(k: string, v: unknown) { parts.push([k, v]); } } as unknown as typeof FormData;
    const fetchMock = jest.fn(async () => ({ status: 200, json: async () => ({ version: 1, state: "approved" }) }));
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/e.gif", mimeType: "image/gif", width: 2000, height: 1500 }] });
      const file = await cropPhoto((await pickPhoto())!, { originX: 0, originY: 0, width: 1200, height: 1200 });
      await liveUploadDeps().send("https://staging.matchslot.app/api/player-photo", "tok", file);
      expect(parts).toEqual([["file", { uri: file.uri, name: "photo.jpg", type: "image/jpeg" }]]);
      expect(fetchMock).toHaveBeenCalledWith("https://staging.matchslot.app/api/player-photo", expect.objectContaining({ method: "POST" }));
    } finally { global.FormData = realForm; global.fetch = realFetch; }
  });
});
