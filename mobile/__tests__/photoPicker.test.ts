/**
 * iPhone 11, 5 Dec: the picker was slow to open and slow to return. The system photo picker (no in-picker editing, which
 * made iOS use its older UIImagePickerController) and no transcoding ("current" representation); one crop-and-shrink.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
const mockLaunch = jest.fn();
const mockSave = jest.fn(async (_o?: unknown) => ({ uri: "file:///cache/out.jpg" }));
const mockCtx = { crop: jest.fn(), resize: jest.fn(), renderAsync: jest.fn(async () => ({ width: 1600, height: 1200, saveAsync: mockSave })) };
const mockManipulate = jest.fn((..._a: unknown[]) => mockCtx);
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: (...a: unknown[]) => mockLaunch(...a), UIImagePickerPreferredAssetRepresentationMode: { Current: "current" } }));
jest.mock("expo-image-manipulator", () => ({ ImageManipulator: { manipulate: (...a: unknown[]) => mockManipulate(...a) }, SaveFormat: { JPEG: "jpeg" } }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn() }));
import { centreSquare, cropPhoto, pickPhoto, pickSquarePhoto, WORK_SIDE } from "../lib/photoPicker";
import { SHRINK_TO } from "../lib/playerPhoto";

beforeEach(() => { mockLaunch.mockReset(); mockManipulate.mockClear(); mockSave.mockClear(); Object.values(mockCtx).forEach((f) => (f as jest.Mock).mockClear()); });

it("the system picker, no editing (no legacy iOS picker), no transcoding", async () => {
  mockLaunch.mockResolvedValue({ canceled: true });
  await pickSquarePhoto();
  expect(mockLaunch).toHaveBeenCalledWith(expect.objectContaining({ allowsEditing: false, preferredAssetRepresentationMode: "current", allowsMultipleSelection: false, exif: false }));
});
it("the chosen photo is told before it is prepared; then the centre square, shrunk to 640 (18 Dec), in one pass", async () => {
  mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/pick.heic", width: 4032, height: 3024 }] });
  const order: string[] = [];
  mockCtx.crop.mockImplementation(() => { order.push("crop"); });
  const r = await pickSquarePhoto((uri) => order.push(`picked ${uri}`));
  expect(order[0]).toBe("picked file:///cache/pick.heic");
  expect(mockCtx.crop).toHaveBeenCalledWith({ originX: 504, originY: 0, width: 3024, height: 3024 });
  expect(mockCtx.resize).toHaveBeenCalledWith({ width: 640, height: 640 });
  expect(mockCtx.renderAsync).toHaveBeenCalledTimes(1);
  expect(r).toMatchObject({ uri: "file:///cache/out.jpg", type: "image/jpeg", temp: ["file:///cache/pick.heic", "file:///cache/out.jpg"] });
});
it("a small square photo is neither cropped nor enlarged", async () => {
  mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/p.jpg", width: 600, height: 600 }] });
  await pickSquarePhoto();
  expect(mockCtx.crop).not.toHaveBeenCalled();
  expect(mockCtx.resize).not.toHaveBeenCalled();
});
it("centreSquare", () => {
  expect(centreSquare(3024, 4032)).toEqual({ originX: 0, originY: 504, width: 3024, height: 3024 });
  expect(centreSquare(100, 100)).toBeNull();
  expect(centreSquare(0, 100)).toBeNull();
});

// 18 Dec (photo UX, speed)
it("the upload is at most 640 px: the server screens a copy of at most 640 px and stores 256 px", () => {
  expect(SHRINK_TO).toBe(640);
});
it("the picked photo is decoded ONCE, downsampled while decoding to the working size (no full-size decode)", async () => {
  mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/pick.heic", width: 4032, height: 3024 }] });
  const p = await pickPhoto();
  expect(mockManipulate).toHaveBeenCalledTimes(1);
  expect(mockManipulate).toHaveBeenCalledWith("file:///cache/pick.heic", { maxWidth: WORK_SIDE, maxHeight: WORK_SIDE });
  expect(mockCtx.renderAsync).toHaveBeenCalledTimes(1);
  expect(mockCtx.resize).not.toHaveBeenCalled();
  expect(p).toMatchObject({ uri: "file:///cache/out.jpg", width: 1600, height: 1200, temp: ["file:///cache/pick.heic", "file:///cache/out.jpg"] });
});
it("the crop: one decode of the working copy, the square, shrunk to 640, JPEG 0.90", async () => {
  const r = await cropPhoto({ uri: "file:///cache/work.jpg", width: 1600, height: 1200, temp: ["a", "file:///cache/work.jpg"] }, { originX: 200, originY: 0, width: 1200, height: 1200 });
  expect(mockManipulate).toHaveBeenCalledTimes(1);
  expect(mockCtx.crop).toHaveBeenCalledWith({ originX: 200, originY: 0, width: 1200, height: 1200 });
  expect(mockCtx.resize).toHaveBeenCalledWith({ width: 640, height: 640 });
  expect(mockSave).toHaveBeenLastCalledWith({ format: "jpeg", compress: 0.9 });
  expect(r.temp).toEqual(["a", "file:///cache/work.jpg", "file:///cache/out.jpg"]);
});
