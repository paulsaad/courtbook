/**
 * WS3 (Paul, 23 Dec): the corrected photo system, end to end on the phone side, SIMULATED. The native upload
 * (expo-file-system File.upload) and the image library are stand-ins; the app's own code runs unchanged:
 * picker → upright copy → crop → upload (sendPhotoFile, the c6.1 transport) → answer mapping → re-read → display
 * (Profile and the Profile tab). Real-device results are kept separately (docs/release/093/C61-OTA.md, P1–P7).
 *
 * Covered here: iPhone HEIC and Android gallery/camera picks become one JPEG; the crop is whole pixels inside the
 * upright copy; every server answer (success, waiting, session expired, refused, rules, too large, wrong type, too many,
 * paused, server failure, gateway page); network interruption (no answer); duplicate taps; replacing and removing;
 * "restart" (a fresh cache reads the server, nothing kept on disk); and the avatar on Profile and in the tab bar.
 */
process.env.EXPO_PUBLIC_PHOTO_UPLOADS = "1";
const mockViewer = { id: "me" as string | null };
const mockServer = { approved: 5 as number | null, image: "\\x" + "ab".repeat(6) };
const mockRpc = jest.fn(async (fn: string, _a?: unknown) => {
  if (fn === "my_photo") return { data: [{ state: mockServer.approved == null ? "none" : "approved", approved_version: mockServer.approved, pending_version: null, declined_version: null }], error: null };
  if (fn === "player_photo") return { data: mockServer.approved == null ? [] : [{ image: mockServer.image, version: mockServer.approved }], error: null };
  return { data: null, error: null };
});
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (fn: string, a?: unknown) => mockRpc(fn, a), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
jest.mock("../lib/session", () => ({ useSession: () => (mockViewer.id ? { status: "signed-in", session: { user: { id: mockViewer.id } } } : { status: "signed-out" }) }));
jest.mock("../lib/photoSwitch", () => ({ ...jest.requireActual("../lib/photoSwitch"), cameraInBinary: () => false }));
jest.mock("expo-image", () => {
  const { View } = jest.requireActual("react-native");
  return { Image: (p: object) => jest.requireActual("react").createElement(View, p) };
});
type Manip = { src: string; opts?: { maxWidth?: number; maxHeight?: number }; crop?: object; resize?: object; saved?: { format: string; compress: number } };
const mockManip: Manip[] = [];
jest.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  ImageManipulator: {
    manipulate: (src: string, opts?: Manip["opts"]) => {
      const m: Manip = { src, opts }; mockManip.push(m);
      return {
        crop: (c: object) => { m.crop = c; }, resize: (r: object) => { m.resize = r; },
        // the native library applies the EXIF orientation when it decodes: a sideways 4032×3024 phone photo is upright
        renderAsync: async () => ({ width: 1200, height: 1600, saveAsync: async (o: { format: string; compress: number }) => { m.saved = o; return { uri: `file:///cache/out-${mockManip.length}.jpg` }; } }),
      };
    },
  },
}));
jest.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: jest.fn(), launchCameraAsync: jest.fn(), requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  UIImagePickerPreferredAssetRepresentationMode: { Current: "current" }, CameraType: { front: "front" },
}));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn(() => ({ delete: () => {}, exists: false })), UploadType: { MULTIPART: 1 } }));

import * as ImagePicker from "expo-image-picker";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cropPhoto, pickPhoto, pickSquarePhoto, takePhoto } from "../lib/photoPicker";
import { PHOTO_TEXT, SHRINK_TO, removePhoto, sendPhotoFile, uploadPhoto, type Prepared, type UploadDeps } from "../lib/playerPhoto";
import { MyPhoto, ProfilePhotoActions } from "../components/ProfilePhoto";
import { ProfileTabIcon } from "../components/ProfileTabIcon";

const file: Prepared = { uri: "file:///cache/out.jpg", type: "image/jpeg", size: 120_000, temp: [] };
/** The native upload stand-in: answers like File.upload (status + body text), or throws (no answer). */
function nativeUpload(answer: { status: number; body: string } | Error) {
  return jest.fn(async (_uri: string, _url: string, _o: object) => { if (answer instanceof Error) throw answer; return answer; });
}
const deps = (up: ReturnType<typeof nativeUpload>, o: Partial<UploadDeps> = {}): UploadDeps => ({
  online: () => true, server: "https://staging.example",
  session: async () => ({ userId: "me", token: "tok-me" }),
  send: (url, token, f) => sendPhotoFile(url, token, f, up), ...o,
});
const H = { includeHiddenElements: true };
const qcNew = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => { jest.clearAllMocks(); mockManip.length = 0; mockViewer.id = "me"; mockServer.approved = 5; });

describe("picking: iPhone HEIC and Android gallery or camera all become one JPEG", () => {
  const lib = ImagePicker.launchImageLibraryAsync as jest.Mock;
  it("iPhone library, HEIC original: kept as picked (no iOS transcode), re-encoded once to JPEG, centre square ≤ 640", async () => {
    lib.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///picker/IMG_0042.HEIC", width: 3024, height: 4032, mimeType: "image/heic" }] });
    const p = await pickSquarePhoto();
    expect(lib.mock.calls[0][0]).toMatchObject({ preferredAssetRepresentationMode: "current", exif: false, allowsEditing: false });
    expect(mockManip).toHaveLength(1);
    expect(mockManip[0]).toMatchObject({ src: "file:///picker/IMG_0042.HEIC", crop: { originX: 0, originY: 504, width: 3024, height: 3024 }, resize: { width: SHRINK_TO, height: SHRINK_TO }, saved: { format: "jpeg" } });
    expect(p).toMatchObject({ type: "image/jpeg", temp: ["file:///picker/IMG_0042.HEIC", "file:///cache/out-1.jpg"] });
  });
  it("Android gallery (content:// JPEG, landscape): centre square, JPEG", async () => {
    lib.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "content://media/external/images/77", width: 4000, height: 3000 }] });
    const p = await pickSquarePhoto();
    expect(mockManip[0].crop).toEqual({ originX: 500, originY: 0, width: 3000, height: 3000 });
    expect(p?.type).toBe("image/jpeg");
  });
  it("crop flow (pickPhoto): the upright copy is decoded by the library (orientation applied), at most 1600 px", async () => {
    lib.mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///picker/sideways.jpg", width: 4032, height: 3024 }] });
    const w = await pickPhoto();
    expect(mockManip[0].opts).toEqual({ maxWidth: 1600, maxHeight: 1600 });
    expect(w).toMatchObject({ width: 1200, height: 1600 });   // the upright size, used for the crop, not the raw EXIF size
  });
  it("crop: a rectangle outside the picture is pulled inside, whole pixels, then shrunk to 640 JPEG", async () => {
    const out = await cropPhoto({ uri: "file:///cache/w.jpg", width: 1200, height: 1600, temp: [] }, { originX: -20.6, originY: 1500.2, width: 900.4, height: 900.4 });
    const c = mockManip[0].crop as { originX: number; originY: number; width: number; height: number };
    for (const v of Object.values(c)) expect(Number.isInteger(v)).toBe(true);
    expect(c.originX).toBeGreaterThanOrEqual(0);
    expect(c.originY + c.height).toBeLessThanOrEqual(1600);
    expect(c.originX + c.width).toBeLessThanOrEqual(1200);
    expect(out.type).toBe("image/jpeg");
  });
  it("Android/iPhone camera: permission asked first; refused → nothing taken; allowed → the same upright JPEG copy", async () => {
    (ImagePicker.requestCameraPermissionsAsync as jest.Mock).mockResolvedValueOnce({ granted: false });
    expect(await takePhoto()).toEqual({ refused: true });
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
    (ImagePicker.launchCameraAsync as jest.Mock).mockResolvedValueOnce({ canceled: false, assets: [{ uri: "file:///camera/1.jpg", width: 3000, height: 4000 }] });
    const r = await takePhoto();
    expect(r).toMatchObject({ photo: { uri: "file:///cache/out-1.jpg", width: 1200, height: 1600 } });
  });
  it("cancelled picker: nothing prepared", async () => {
    lib.mockResolvedValueOnce({ canceled: true, assets: null });
    expect(await pickSquarePhoto()).toBeNull();
    expect(mockManip).toHaveLength(0);
  });
});

describe("sending through the c6.1 transport: every answer, exactly one attempt", () => {
  const cases: [string, { status: number; body: string } | Error, object][] = [
    ["200 approved at once (server before pre-approval)", { status: 200, body: '{"version":6}' }, { ok: true, version: 6, state: "approved" }],
    ["200 waiting for the check (0111)", { status: 200, body: '{"version":6,"state":"pending"}' }, { ok: true, version: 6, state: "pending" }],
    ["200 with an unreadable body: may be stored → uncertain", { status: 200, body: "<html>" }, { ok: false, uncertain: true, message: PHOTO_TEXT.unconfirmed }],
    ["401 session expired", { status: 401, body: '{"error":"Sign in"}' }, { ok: false, message: PHOTO_TEXT.signedOut }],
    ["403 rules first", { status: 403, body: JSON.stringify({ error: PHOTO_TEXT.rulesRequired }) }, { ok: false, rulesRequired: true }],
    ["403 closed account", { status: 403, body: "{}" }, { ok: false, message: PHOTO_TEXT.closed }],
    ["409 removed while checked", { status: 409, body: "{}" }, { ok: false, message: PHOTO_TEXT.refused }],
    ["413 too large", { status: 413, body: "" }, { ok: false, message: PHOTO_TEXT.tooLarge }],
    ["415 not an image", { status: 415, body: "" }, { ok: false, message: PHOTO_TEXT.notImage }],
    ["422 moderation refused (the server's sentence)", { status: 422, body: '{"error":"This photo can\'t be used."}' }, { ok: false, message: "This photo can't be used." }],
    ["429 too many", { status: 429, body: "{}" }, { ok: false, message: PHOTO_TEXT.tooMany }],
    ["500 server failure", { status: 500, body: "{}" }, { ok: false, message: PHOTO_TEXT.failed }],
    ["502 gateway", { status: 502, body: "<html>Bad gateway</html>" }, { ok: false, message: PHOTO_TEXT.failed }],
    ["network interruption (native task fails, no answer)", new Error("The network connection was lost."), { ok: false, uncertain: true, message: PHOTO_TEXT.unconfirmed }],
  ];
  it.each(cases)("%s", async (_n, answer, want) => {
    const up = nativeUpload(answer);
    const r = await uploadPhoto(file, deps(up), "me");
    expect(r).toMatchObject(want);
    expect(up).toHaveBeenCalledTimes(1);   // never retried: the route counts every attempt
    expect(up.mock.calls[0][1]).toBe("https://staging.example/api/player-photo");
    expect(up.mock.calls[0][2]).toMatchObject({ httpMethod: "POST", fieldName: "file", mimeType: "image/jpeg", headers: { Authorization: "Bearer tok-me" }, sessionType: "foreground" });
  });
  it("offline before sending: nothing sent", async () => {
    const up = nativeUpload({ status: 200, body: '{"version":6}' });
    expect(await uploadPhoto(file, deps(up, { online: () => false }), "me")).toMatchObject({ ok: false, message: PHOTO_TEXT.offline });
    expect(up).not.toHaveBeenCalled();
  });
  it("session already expired on the phone (no session): nothing sent", async () => {
    const up = nativeUpload({ status: 200, body: '{"version":6}' });
    expect(await uploadPhoto(file, deps(up, { session: async () => null }), "me")).toMatchObject({ ok: false, message: PHOTO_TEXT.signedOut });
    expect(up).not.toHaveBeenCalled();
  });
  it("removal: 200 removed, 401, 500 and no answer", async () => {
    const rd = (remove: () => Promise<{ status: number; body: unknown }>) => ({ online: () => true, server: "https://staging.example", session: async () => ({ userId: "me", token: "t" }), remove });
    expect(await removePhoto(rd(async () => ({ status: 200, body: { removed: true } })), "me")).toEqual({ ok: true });
    expect(await removePhoto(rd(async () => ({ status: 401, body: {} })), "me")).toMatchObject({ ok: false, message: PHOTO_TEXT.signedOut });
    expect(await removePhoto(rd(async () => ({ status: 500, body: {} })), "me")).toMatchObject({ ok: false, message: PHOTO_TEXT.removeFailed });
    expect(await removePhoto(rd(async () => { throw new Error("lost"); }), "me")).toMatchObject({ ok: false, message: PHOTO_TEXT.removeUnconfirmed });
  });
});

describe("on screen", () => {
  function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; }
  it("duplicate taps while the picker is opening: one picker, one upload", async () => {
    mockServer.approved = null;
    const d = deferred<Prepared | null>();
    const pick = jest.fn(() => d.promise);
    const up = nativeUpload({ status: 200, body: '{"version":1}' });
    await render(<QueryClientProvider client={qcNew()}><ProfilePhotoActions userId="me" pick={pick} rulesAccepted={async () => true} deps={() => deps(up)} /></QueryClientProvider>);
    const add = await screen.findByText(PHOTO_TEXT.add);
    await fireEvent.press(add); await fireEvent.press(add); await fireEvent.press(add);
    expect(pick).toHaveBeenCalledTimes(1);
    await act(async () => { d.resolve(file); });
    await waitFor(() => expect(up).toHaveBeenCalledTimes(1));
    await act(async () => {});
    expect(up).toHaveBeenCalledTimes(1);
  });
  it("replace then remove: Profile and the Profile tab follow the server at once", async () => {
    const qc = qcNew();
    const view = await render(<QueryClientProvider client={qc}><MyPhoto userId="me" name="Paul Saad" style={{}} /><ProfileTabIcon focused={false} /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId("my-photo-image")).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId("profile-tab-avatar-image", H)).toBeTruthy());
    const before = screen.getByTestId("my-photo-image").props.source.uri;
    mockServer.approved = 6; mockServer.image = "\\x" + "cd".repeat(6);   // replaced and approved
    await act(async () => { await qc.invalidateQueries({ queryKey: ["my-photo"] }); });
    await waitFor(() => expect(screen.getByTestId("my-photo-image").props.source.uri).not.toBe(before));
    expect(screen.getByTestId("profile-tab-avatar-image", H).props.source.uri).toBe(screen.getByTestId("my-photo-image").props.source.uri);
    mockServer.approved = null;   // removed
    await act(async () => { await qc.invalidateQueries({ queryKey: ["my-photo"] }); });
    await waitFor(() => expect(screen.queryByTestId("my-photo-image")).toBeNull());
    expect(screen.getByText("PS")).toBeTruthy();
    expect(screen.queryByTestId("profile-tab-avatar-image", H)).toBeNull();
    expect(screen.getByTestId("profile-tab-icon", H)).toBeTruthy();
    await view.unmount();
  });
  it("app restart: a fresh cache reads the server and shows the same approved photo (nothing kept on disk)", async () => {
    const first = await render(<QueryClientProvider client={qcNew()}><MyPhoto userId="me" name="Paul" style={{}} /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId("my-photo-image")).toBeTruthy());
    expect(screen.getByTestId("my-photo-image").props.cachePolicy).toBe("memory");
    await first.unmount();
    mockRpc.mockClear();
    await render(<QueryClientProvider client={qcNew()}><MyPhoto userId="me" name="Paul" style={{}} /><ProfileTabIcon focused /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByTestId("my-photo-image")).toBeTruthy());
    await waitFor(() => expect(screen.getByTestId("profile-tab-avatar-selected", H)).toBeTruthy());
    expect(mockRpc.mock.calls.filter((c) => c[0] === "my_photo").length).toBeGreaterThanOrEqual(1);
  });
  it("loading: initials and the tab icon until the picture arrives (no spinner in the tab bar)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "player_photo") { await gate; return { data: [{ image: mockServer.image, version: 5 }], error: null }; }
      return { data: [{ state: "approved", approved_version: 5, pending_version: null, declined_version: null }], error: null };
    });
    await render(<QueryClientProvider client={qcNew()}><MyPhoto userId="me" name="Paul Saad" style={{}} /><ProfileTabIcon focused={false} /></QueryClientProvider>);
    await waitFor(() => expect(mockRpc.mock.calls.some((c) => c[0] === "player_photo")).toBe(true));
    expect(screen.getByText("PS")).toBeTruthy();
    expect(screen.getByTestId("profile-tab-icon", H)).toBeTruthy();
    await act(async () => { release(); });
    await waitFor(() => expect(screen.getByTestId("profile-tab-avatar-image", H)).toBeTruthy());
  });
});
