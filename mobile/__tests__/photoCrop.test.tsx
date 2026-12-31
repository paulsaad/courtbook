/**
 * 18 Dec (WS2): crop and preview before a profile photo is sent; the rules before the picker; the saved photo shown at
 * once. The geometry is exact (the square chosen is the square cut); the flow sends exactly one cropped file, or nothing.
 */
process.env.EXPO_PUBLIC_PHOTO_UPLOADS = "1";
const mockRpc = jest.fn<Promise<{ data: unknown; error: unknown }>, [string, unknown?]>();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...(a as [string])), auth: { getSession: jest.fn() } } }));
jest.mock("../lib/appIdentity", () => ({ installedVariant: "staging", serverVariant: "staging" }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "A" } } }) }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn().mockImplementation(() => ({ base64: async () => "QUJD" })) }));

import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProfilePhotoActions } from "../components/ProfilePhoto";
import { clampView, rectOf, zoomBy, MAX_ZOOM } from "../lib/photoCrop";
import { clampRect, type Picked } from "../lib/photoPicker";
import { photoKeys, PHOTO_TEXT, type UploadDeps } from "../lib/playerPhoto";
import { cameraInBinary } from "../lib/photoSwitch";
import { CAMERA_REFUSED } from "../components/ProfilePhoto";

describe("crop geometry", () => {
  it("18 Dec: zoom never cuts less than the stored 256 px (no blurry photo), up to 4×", () => {
    const { maxZoomFor, MIN_CUT, clampView: cv, rectOf: ro } = require("../lib/photoCrop");
    expect(maxZoomFor(1600, 1200)).toBe(4);                      // 4:3 working copy: 300 px at 4×
    expect(maxZoomFor(1600, 900)).toBeCloseTo(900 / 256, 5);    // 16:9: capped at 3.52×
    expect(maxZoomFor(1600, 720)).toBeCloseTo(720 / 256, 5);    // 20:9
    expect(maxZoomFor(200, 200)).toBe(1);                         // a small photo: no zoom
    for (const [w, h] of [[1600, 1200], [1600, 900], [1600, 720], [900, 1600], [300, 300]]) {
      const v = cv({ z: 99, tx: 0, ty: 0 }, 300, w, h);
      expect(ro(v, 300, w, h).width).toBeGreaterThanOrEqual(Math.min(MIN_CUT, w, h) - 1e-6);
    }
  });
  const V = 300, w = 4000, h = 3000;   // a landscape photo, upright
  it("at rest: the centre square of the short side", () => {
    expect(rectOf({ z: 1, tx: 0, ty: 0 }, V, w, h)).toEqual({ originX: 500, originY: 0, width: 3000, height: 3000 });
  });
  it("moving never uncovers an edge; zoom stays between 1 and MAX_ZOOM", () => {
    expect(clampView({ z: 1, tx: 999, ty: 999 }, V, w, h)).toEqual({ z: 1, tx: 50, ty: 0 });   // (4000·0.1 − 300)/2 = 50
    expect(rectOf({ z: 1, tx: 999, ty: 0 }, V, w, h).originX).toBe(0);
    expect(clampView({ z: 99, tx: 0, ty: 0 }, V, w, h).z).toBe(MAX_ZOOM);
    expect(clampView({ z: 0.1, tx: 0, ty: 0 }, V, w, h).z).toBe(1);
  });
  it("zooming keeps the point under the centre; the square shrinks by the zoom", () => {
    const v = zoomBy({ z: 1, tx: 20, ty: 0 }, 2, V, w, h);
    expect(v).toEqual({ z: 2, tx: 40, ty: 0 });
    const r = rectOf(v, V, w, h);
    expect(r.width).toBe(1500);
    expect(r.originX + r.width / 2).toBeCloseTo(rectOf({ z: 1, tx: 20, ty: 0 }, V, w, h).originX + 1500, 6);
  });
  it("the cut is whole pixels inside the image", () => {
    expect(clampRect({ originX: -3.4, originY: 2999.6, width: 3000.4, height: 3000.4 }, 4000, 3000)).toEqual({ originX: 0, originY: 0, width: 3000, height: 3000 });
  });
});

describe("the photo sheet: rules, crop, send, shown at once", () => {
  beforeEach(() => { jest.restoreAllMocks(); });
  const picked: Picked = { uri: "file:///cache/work.jpg", width: 4000, height: 3000, temp: ["file:///cache/pick.heic", "file:///cache/work.jpg"] };
  const prepared = { uri: "file:///cache/crop.jpg", type: "image/jpeg", size: null, temp: [...picked.temp, "file:///cache/crop.jpg"] };
  let client: QueryClient;
  const setup = (opts: { rules?: boolean | null; camera?: () => Promise<unknown>; hasCamera?: boolean; rulesRpc?: jest.Mock } = {}) => {
    mockRpc.mockImplementation(async (fn: string) => fn === "my_photo" ? { data: [{ state: "none", approved_version: null, pending_version: null, declined_version: null, declined_at: null }], error: null }
      : fn === "accept_photo_rules" ? { data: null, error: null } : { data: null, error: null });
    const send = jest.fn(async () => ({ status: 200, body: { version: 12, state: "approved" } }));
    const deps = () => ({ online: () => true, server: "https://s", session: async () => ({ userId: "A", token: "tok-A" }), send }) as UploadDeps;
    const pickRaw = jest.fn(async () => picked);
    const crop = jest.fn(async () => prepared);
    const cleanup = jest.fn();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><ProfilePhotoActions userId="A" deps={deps} pickRaw={pickRaw} crop={crop} cleanup={cleanup} hasCamera={opts.hasCamera ?? false}
      camera={opts.camera as never}
      rulesAccepted={async () => opts.rules ?? true} rulesRpc={opts.rulesRpc ?? (async () => ({ error: null }))} /></QueryClientProvider>);
    return { send, pickRaw, crop, cleanup };
  };
  const tap = async (id: string) => { await act(async () => { fireEvent.press(screen.getByTestId(id)); }); await act(async () => {}); };

  it("pick → crop screen → Use photo: one cropped file sent; the new version is shown from the cache at once", async () => {
    const { send, crop, cleanup } = setup();
    await waitFor(() => screen.getByTestId("photo-choose"));
    await tap("photo-choose");
    await waitFor(() => screen.getByTestId("photo-cropper"));
    expect(send).not.toHaveBeenCalled();
    await tap("photo-crop-use");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(crop).toHaveBeenCalledWith(picked, { originX: 500, originY: 0, width: 3000, height: 3000 });
    expect((send.mock.calls[0] as unknown[])[2]).toBe(prepared);
    await waitFor(() => expect(client.getQueryData(photoKeys.image("A", "A", 12))).toBe("data:image/jpeg;base64,QUJD"));
    await waitFor(() => screen.getByTestId("photo-said"));
    expect(screen.getByTestId("photo-said").props.children).toBe(PHOTO_TEXT.saved);
    expect(cleanup).toHaveBeenCalledWith(prepared.temp);
  });

  it("Cancel on the crop screen: nothing sent, the files deleted; choosing again opens the picker again (18 Dec: no 'Choose another')", async () => {
    const { send, pickRaw, cleanup } = setup();
    await waitFor(() => screen.getByTestId("photo-choose"));
    await tap("photo-choose");
    await waitFor(() => screen.getByTestId("photo-cropper"));
    expect(screen.queryByTestId("photo-crop-another")).toBeNull();
    await tap("photo-crop-cancel");
    await waitFor(() => screen.getByTestId("photo-choose"));
    expect(send).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledWith(picked.temp);
    await tap("photo-choose");
    await waitFor(() => expect(pickRaw).toHaveBeenCalledTimes(2));
  });

  it("rules not accepted (18 Dec, Paul's wording): two short lines, 'Photo rules' a link, the button 'Add photo'; no dialog; the tap records the rules once, then the picker opens", async () => {
    const alert = jest.spyOn(Alert, "alert");
    const rulesRpc = jest.fn(async () => ({ error: null }));
    const { send, pickRaw } = setup({ rules: false, rulesRpc });
    await waitFor(() => screen.getByTestId("photo-rules-line"));
    expect(screen.getByText(PHOTO_TEXT.firstLine)).toBeTruthy();
    expect(PHOTO_TEXT.firstLine).toBe("Use a photo suitable for everyone to see.");
    expect(`${PHOTO_TEXT.consentLead}${PHOTO_TEXT.fullRules}.`).toBe("By adding a photo, you agree to our Photo rules.");
    expect(screen.getByTestId("photo-rules-more").props.accessibilityRole).toBe("link");
    expect(screen.getByTestId("photo-choose").props.accessibilityLabel).toBe(PHOTO_TEXT.add);
    expect(screen.queryByTestId("photo-rules-full")).toBeNull();          // the full rules only on request
    await tap("photo-rules-more");
    expect(screen.getByText(PHOTO_TEXT.rulesNotAllowed)).toBeTruthy();
    await tap("photo-choose");
    await waitFor(() => expect(pickRaw).toHaveBeenCalledTimes(1));
    expect(rulesRpc).toHaveBeenCalledTimes(1);
    expect(rulesRpc).toHaveBeenCalledWith("accept_photo_rules");
    expect(alert).not.toHaveBeenCalled();
    await waitFor(() => screen.getByTestId("photo-cropper"));
    expect(send).not.toHaveBeenCalled();
  });

  it("the rules could not be recorded: a short message, the picker stays closed, nothing sent", async () => {
    const rulesRpc = jest.fn(async () => ({ error: { message: "down" } }));
    const { send, pickRaw } = setup({ rules: false, rulesRpc });
    await waitFor(() => screen.getByTestId("photo-rules-line"));
    await tap("photo-choose");
    await waitFor(() => screen.getByTestId("photo-problem"));
    expect(screen.getByTestId("photo-problem").props.children).toBe(PHOTO_TEXT.rulesFailed);
    expect(pickRaw).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("rules already accepted: no rules lines, the button says Add photo", async () => {
    setup({ rules: true });
    await waitFor(() => screen.getByText(PHOTO_TEXT.add));
    expect(screen.queryByTestId("photo-rules-line")).toBeNull();
  });
});

describe("the camera: only where the binary has it", () => {
  it("this branch's binary (next native build) has the camera; without the text or with CAMERA blocked, no button", () => {
    expect(cameraInBinary()).toBe(true);
    expect(cameraInBinary({ expo: { plugins: [["expo-image-picker", { cameraPermission: "Take your profile photo." }]], android: { blockedPermissions: [] } } })).toBe(true);
    expect(cameraInBinary({ expo: { plugins: [["expo-image-picker", { cameraPermission: "x" }]], android: { blockedPermissions: ["android.permission.CAMERA"] } } })).toBe(false);
    expect(cameraInBinary({ expo: { plugins: [["expo-image-picker", { cameraPermission: false }]] } })).toBe(false);
    expect(cameraInBinary({ expo: { plugins: ["expo-image-picker"] } })).toBe(false);
  });
}); 

describe("the sheet with a camera (next native build)", () => {
  const picked: Picked = { uri: "file:///cache/cam.jpg", width: 3000, height: 4000, temp: ["file:///cache/cam0.jpg", "file:///cache/cam.jpg"] };
  const render2 = (camera: () => Promise<unknown>, hasCamera: boolean) => {
    mockRpc.mockImplementation(async (fn: string) => fn === "my_photo" ? { data: [{ state: "none", approved_version: null, pending_version: null, declined_version: null, declined_at: null }], error: null } : { data: null, error: null });
    const send = jest.fn(async () => ({ status: 200, body: { version: 3, state: "approved" } }));
    const deps = () => ({ online: () => true, server: "https://s", session: async () => ({ userId: "A", token: "tok-A" }), send }) as UploadDeps;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><ProfilePhotoActions userId="A" deps={deps} camera={camera as never} hasCamera={hasCamera} pickRaw={async () => null}
      crop={async (p) => ({ uri: "file:///cache/c.jpg", type: "image/jpeg", size: null, temp: [...p.temp, "file:///cache/c.jpg"] })} cleanup={() => {}} rulesAccepted={async () => true} /></QueryClientProvider>);
    return send;
  };
  it("no camera in the binary: no Take a photo button", async () => {
    render2(async () => null, false);
    await waitFor(() => screen.getByTestId("photo-choose"));
    expect(screen.queryByTestId("photo-camera")).toBeNull();
  });
  it("Take a photo → crop → saved; camera access refused: the reason, nothing sent", async () => {
    const send = render2(async () => ({ photo: picked }), true);
    await waitFor(() => screen.getByTestId("photo-camera"));
    await act(async () => { fireEvent.press(screen.getByTestId("photo-camera")); });
    await waitFor(() => screen.getByTestId("photo-cropper"));
    await act(async () => { fireEvent.press(screen.getByTestId("photo-crop-use")); });
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  });
  it("camera access refused: the reason, nothing sent", async () => {
    const send = render2(async () => ({ refused: true }), true);
    await waitFor(() => screen.getByTestId("photo-camera"));
    await act(async () => { fireEvent.press(screen.getByTestId("photo-camera")); });
    await waitFor(() => screen.getByTestId("photo-problem"));
    expect(screen.getByTestId("photo-problem").props.children).toBe(CAMERA_REFUSED);
    expect(send).not.toHaveBeenCalled();
  });
});
