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
const mockUpload = jest.fn(async (..._a: unknown[]) => ({ status: 200, body: '{"version":1,"state":"approved"}', headers: {} }));
const mockFileUris: string[] = [];
jest.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///cache/" } },
  File: jest.fn().mockImplementation((uri: string) => { mockFileUris.push(uri); return { upload: (...a: unknown[]) => mockUpload(...a) }; }),
  UploadType: { BINARY_CONTENT: 0, MULTIPART: 1 },
}));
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
    // c6 S8 (23 Dec): this used to mock FormData and fetch, so it passed while the real expo/fetch refused the { uri }
    // part on the phone. It now checks the call that actually sends: expo-file-system's native multipart upload.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { liveUploadDeps } = require("../lib/playerPhoto") as typeof import("../lib/playerPhoto");
    mockUpload.mockClear(); mockFileUris.length = 0;
    mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/e.gif", mimeType: "image/gif", width: 2000, height: 1500 }] });
    const file = await cropPhoto((await pickPhoto())!, { originX: 0, originY: 0, width: 1200, height: 1200 });
    const r = await liveUploadDeps().send("https://staging.matchslot.app/api/player-photo", "tok", file);
    expect(mockFileUris).toEqual([file.uri]);
    expect(file.type).toBe("image/jpeg");
    expect(mockUpload).toHaveBeenCalledWith("https://staging.matchslot.app/api/player-photo",
      { httpMethod: "POST", uploadType: 1, fieldName: "file", mimeType: "image/jpeg", headers: { Authorization: "Bearer tok" }, sessionType: "foreground" });
    expect(r).toEqual({ status: 200, body: { version: 1, state: "approved" } });
  });

});
