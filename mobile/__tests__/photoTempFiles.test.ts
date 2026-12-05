/**
 * Review of #194 (3 Dec): the picker's copy and the shrunk JPEG are temporary files on disk (the memory-only avatar
 * cache does not cover them). They are deleted after the upload; only files inside the app's own cache are touched.
 */
const mockDeleted: string[] = [];
jest.mock("expo-file-system", () => ({
  Paths: { cache: { uri: "file:///data/app/cache/" } },
  File: jest.fn().mockImplementation((uri: string) => ({ exists: !uri.includes("gone"), delete: () => { mockDeleted.push(uri); } })),
}));
jest.mock("expo-image-picker", () => ({ launchImageLibraryAsync: jest.fn(), UIImagePickerPreferredAssetRepresentationMode: { Current: "current" } }));
jest.mock("expo-image-manipulator", () => ({ ImageManipulator: { manipulate: jest.fn() }, SaveFormat: { JPEG: "jpeg" } }));
jest.mock("../lib/supabase", () => ({ supabase: {} }));

import * as ImagePicker from "expo-image-picker";
import { ImageManipulator } from "expo-image-manipulator";
import { deleteTemp, pickSquarePhoto } from "../lib/photoPicker";

beforeEach(() => { mockDeleted.length = 0; jest.clearAllMocks(); });

it("deletes the app's own temporary files, and nothing outside its cache", () => {
  deleteTemp(["file:///data/app/cache/ImagePicker/a.jpg", "file:///data/app/cache/manip/b.jpg", "file:///sdcard/DCIM/original.jpg", "content://media/external/1"]);
  expect(mockDeleted).toEqual(["file:///data/app/cache/ImagePicker/a.jpg", "file:///data/app/cache/manip/b.jpg"]);
});
it("a file already gone, or nothing to delete: no error", () => {
  expect(() => deleteTemp(["file:///data/app/cache/gone.jpg"])).not.toThrow();
  expect(() => deleteTemp(undefined)).not.toThrow();
  expect(mockDeleted).toEqual([]);
});
it("both temporary files are listed for deletion; a failed preparation deletes the picker's copy at once", async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: "file:///data/app/cache/ImagePicker/a.jpg", width: 3000, height: 2000 }] } as never);
  const ctx = { crop: jest.fn(), resize: jest.fn(), renderAsync: jest.fn(async () => ({ saveAsync: async () => ({ uri: "file:///data/app/cache/manip/b.jpg" }) })) };
  jest.mocked(ImageManipulator.manipulate).mockReturnValue(ctx as never);
  await expect(pickSquarePhoto()).resolves.toMatchObject({ uri: "file:///data/app/cache/manip/b.jpg", temp: ["file:///data/app/cache/ImagePicker/a.jpg", "file:///data/app/cache/manip/b.jpg"] });
  expect(ctx.crop).toHaveBeenCalledWith({ originX: 500, originY: 0, width: 2000, height: 2000 });   // centre square (5 Dec)
  expect(ctx.resize).toHaveBeenCalledWith({ width: 1024, height: 1024 });
  ctx.renderAsync.mockRejectedValueOnce(new Error("decode failed"));
  await expect(pickSquarePhoto()).rejects.toThrow("decode failed");
  expect(mockDeleted).toEqual(["file:///data/app/cache/ImagePicker/a.jpg"]);
});
