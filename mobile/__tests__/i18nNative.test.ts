/**
 * Native part of the Arabic interface, frozen for staging builds 6/7 (STAGING-097 §4a): iOS asks for the camera and
 * location in Arabic on an Arabic iPhone (Expo `locales` → ar.lproj/InfoPlist.strings, verified by prebuild), every
 * permission text the build declares has its Arabic, and Android may lay out right to left (no withLtrLayout).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const app = JSON.parse(readFileSync(join(root, "app.json"), "utf8")).expo;
// iOS-only (25 Dec): a flat file also generated Android values-b+ar/strings.xml with the iOS keys, which release lint refuses
// (ExtraTranslation, build 0515e546). Under "ios" the Android side gets nothing.
const file = JSON.parse(readFileSync(join(root, "locales", "ar.json"), "utf8")) as { ios: Record<string, string> } & Record<string, unknown>;
const ar = file.ios;

describe("iOS permission texts in Arabic", () => {
  it("the Arabic locale file is declared", () => {
    expect(app.locales).toEqual({ ar: "./locales/ar.json" });
  });
  it("every permission the build asks for has an Arabic text (camera, location)", () => {
    const plugins = app.plugins as unknown[];
    const opt = (name: string) => (plugins.find((p) => Array.isArray(p) && p[0] === name) as [string, Record<string, unknown>] | undefined)?.[1] ?? {};
    const english: Record<string, unknown> = {
      NSCameraUsageDescription: opt("expo-image-picker").cameraPermission,
      NSLocationWhenInUseUsageDescription: opt("expo-location").locationWhenInUsePermission,
    };
    for (const [key, en] of Object.entries(english)) {
      expect(typeof en).toBe("string");
      expect(ar[key]).toMatch(/[\u0600-\u06FF]/);
    }
    expect(Object.keys(ar).sort()).toEqual(Object.keys(english).sort());
  });
  it("the texts are exactly the ones Paul approved (22 Dec)", () => {
    expect(ar.NSCameraUsageDescription).toBe("يستخدم MatchSlot الكاميرا فقط عندما تختار التقاط صورة لملفك الشخصي.");
    expect(ar.NSLocationWhenInUseUsageDescription).toBe("يستخدم MatchSlot موقعك التقريبي للعثور على الأندية القريبة. لا يخزّن MatchSlot إحداثياتك ولا يرسلها إلى خوادمه. عند استخدام الخريطة، يتلقى مزوّد الخرائط معلومات عن المنطقة المعروضة.");
  });
  it("iOS only: nothing at the top level or under android (Android has no matching default string, so lint would fail)", () => {
    expect(Object.keys(file)).toEqual(["ios"]);
  });
  it("no photo-library text: the picker needs none (photosPermission false), so none is declared in Arabic either", () => {
    expect(ar.NSPhotoLibraryUsageDescription).toBeUndefined();
  });
});
