/**
 * iPhone 11, 5 Dec: the picker was slow to open and slow to return. The system photo picker (no in-picker editing, which
 * made iOS use its older UIImagePickerController) and no transcoding ("current" representation); one crop-and-shrink.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), auth: { getSession: jest.fn() } } }));
const mockLaunch = jest.fn();
const mockCtx = { crop: jest.fn(), resize: jest.fn(), renderAsync: jest.fn(async () => ({ saveAsync: async () => ({ uri: "file:///cache/out.jpg" }) })) };
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: (...a: unknown[]) => mockLaunch(...a), UIImagePickerPreferredAssetRepresentationMode: { Current: "current" } }));
jest.mock("expo-image-manipulator", () => ({ ImageManipulator: { manipulate: () => mockCtx }, SaveFormat: { JPEG: "jpeg" } }));
jest.mock("expo-file-system", () => ({ Paths: { cache: { uri: "file:///cache/" } }, File: jest.fn() }));
import { centreSquare, pickSquarePhoto } from "../lib/photoPicker";

beforeEach(() => { mockLaunch.mockReset(); Object.values(mockCtx).forEach((f) => (f as jest.Mock).mockClear()); });

it("the system picker, no editing (no legacy iOS picker), no transcoding", async () => {
  mockLaunch.mockResolvedValue({ canceled: true });
  await pickSquarePhoto();
  expect(mockLaunch).toHaveBeenCalledWith(expect.objectContaining({ allowsEditing: false, preferredAssetRepresentationMode: "current", allowsMultipleSelection: false, exif: false }));
});
it("the chosen photo is told before it is prepared; then the centre square, shrunk to 1024, in one pass", async () => {
  mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/pick.heic", width: 4032, height: 3024 }] });
  const order: string[] = [];
  mockCtx.crop.mockImplementation(() => { order.push("crop"); });
  const r = await pickSquarePhoto((uri) => order.push(`picked ${uri}`));
  expect(order[0]).toBe("picked file:///cache/pick.heic");
  expect(mockCtx.crop).toHaveBeenCalledWith({ originX: 504, originY: 0, width: 3024, height: 3024 });
  expect(mockCtx.resize).toHaveBeenCalledWith({ width: 1024, height: 1024 });
  expect(mockCtx.renderAsync).toHaveBeenCalledTimes(1);
  expect(r).toMatchObject({ uri: "file:///cache/out.jpg", type: "image/jpeg", temp: ["file:///cache/pick.heic", "file:///cache/out.jpg"] });
});
it("a small square photo is neither cropped nor enlarged", async () => {
  mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: "file:///cache/p.jpg", width: 800, height: 800 }] });
  await pickSquarePhoto();
  expect(mockCtx.crop).not.toHaveBeenCalled();
  expect(mockCtx.resize).not.toHaveBeenCalled();
});
it("centreSquare", () => {
  expect(centreSquare(3024, 4032)).toEqual({ originX: 0, originY: 504, width: 3024, height: 3024 });
  expect(centreSquare(100, 100)).toBeNull();
  expect(centreSquare(0, 100)).toBeNull();
});
