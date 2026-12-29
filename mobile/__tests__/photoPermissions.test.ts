// The photo picker must not acquire photo-library, camera or microphone access (privacy policy; Google Play
// photo and video permissions policy: occasional access goes through the system photo picker).
import appJson from "../app.json";
import { readFileSync } from "fs";
import { join } from "path";

const expo = (appJson as { expo: any }).expo;
// 18 Dec (next native build, WS2): the camera, for "Take a photo" only; every other media permission stays blocked
const MEDIA = [
  "android.permission.RECORD_AUDIO",
  "android.permission.READ_MEDIA_IMAGES",
  "android.permission.READ_MEDIA_VIDEO",
  "android.permission.READ_MEDIA_VISUAL_USER_SELECTED",
  "android.permission.ACCESS_MEDIA_LOCATION",
  "android.permission.READ_EXTERNAL_STORAGE",
];

describe("profile photo: no media, camera or microphone permission", () => {
  it("Android blocks every media and microphone permission; the camera is no longer blocked (next native build)", () => {
    expect(expo.android.blockedPermissions).toEqual(expect.arrayContaining(MEDIA));
    expect(expo.android.blockedPermissions).not.toContain("android.permission.CAMERA");
    expect(expo.android.permissions ?? []).toEqual([]);
  });

  it("the picker plugin: camera text only (Take a photo); no photo-library or microphone permission", () => {
    const plugin = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-image-picker");
    expect(plugin?.[1]).toEqual({ photosPermission: false, cameraPermission: "MatchSlot uses the camera only when you choose to take your profile photo.", microphonePermission: false });
    expect(Object.keys(expo.ios?.infoPlist ?? {}).filter((k) => /UsageDescription$/.test(k))).toEqual([]);
  });

  it("the system library picker without a permission; the camera (18 Dec) only through takePhoto, behind cameraInBinary", () => {
    const src = readFileSync(join(__dirname, "../lib/photoPicker.ts"), "utf8");
    expect(src).toMatch(/launchImageLibraryAsync/);
    expect(src).not.toMatch(/getMediaLibraryPermissions|requestMediaLibraryPermissions/);
    // the one camera request lives in takePhoto; the sheet calls it only where the binary has the camera (playerPhoto.test)
    expect(src.match(/requestCameraPermissionsAsync|launchCameraAsync/g)).toEqual(["requestCameraPermissionsAsync", "launchCameraAsync"]);
    expect(src.slice(src.indexOf("export async function takePhoto"))).toMatch(/^export async function takePhoto[\s\S]*requestCameraPermissionsAsync[\s\S]*launchCameraAsync/);
  });
});
