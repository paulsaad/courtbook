/**
 * Arabic typography and wording (Paul, 23 Dec): a dedicated Arabic face (IBM Plex Sans Arabic preferred, compared with
 * Noto Sans Arabic), Inter kept for English and the brand lockup, Arabic line heights, and the financial words.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const AR = require("../lib/i18n/ar.json") as Record<string, string>;

function load(arabic: boolean) {
  let out: { fonts: typeof import("../lib/fonts"); theme: typeof import("../lib/theme"); text: typeof import("../components/Text") } | null = null;
  jest.isolateModules(() => {
    jest.doMock("../lib/i18n", () => ({ ...jest.requireActual("../lib/i18n"), isArabic: arabic, LANG: arabic ? "ar" : "en" }));
    out = { fonts: require("../lib/fonts"), theme: require("../lib/theme"), text: require("../components/Text") };
  });
  jest.dontMock("../lib/i18n");
  return out!;
}

describe("typefaces", () => {
  it("English: Inter only, nothing Arabic is loaded, and text styles are passed on untouched", () => {
    const { fonts, theme, text } = load(false);
    expect(Object.keys(fonts.FONTS).sort()).toEqual(["Inter_400Regular", "Inter_500Medium", "Inter_600SemiBold", "Inter_700Bold"]);
    expect(theme.font).toBe(theme.latinFont);
    expect(text.arabicFace({ fontSize: 16, fontWeight: "600" })).toBeNull();
    const style = { color: "red" };
    expect(text.withArabicFace(style)).toBe(style);
  });

  it("Arabic: every role is the Arabic face at the same weight, and its file is loaded at start-up", () => {
    const { fonts, theme } = load(true);
    expect(fonts.ARABIC_FAMILY).toBe("IBMPlexSansArabic");
    expect(theme.font).toBe(theme.arabicFont);
    for (const [role, family] of Object.entries(theme.arabicFont)) {
      expect(family.startsWith(`${fonts.ARABIC_FAMILY}_`)).toBe(true);
      expect(Object.keys(fonts.FONTS)).toContain(family);
      expect(family.split("_")[1].slice(0, 3)).toBe((theme.latinFont as Record<string, string>)[role].split("_")[1].slice(0, 3));
    }
    for (const k of Object.keys(theme.latinFont)) expect(Object.keys(fonts.FONTS)).toContain((theme.latinFont as Record<string, string>)[k]);
  });

  it("Arabic: text styled by weight alone gets the face at that weight; Arabic lines are at least 1.7 of the size", () => {
    const { text } = load(true);
    expect(text.arabicFace({ fontSize: 16, fontWeight: "600" })).toEqual({ letterSpacing: 0, lineHeight: 28, fontFamily: "IBMPlexSansArabic_600SemiBold", fontWeight: "normal" });
    expect(text.arabicFace({ fontSize: 14, fontWeight: "bold" })?.fontFamily).toBe("IBMPlexSansArabic_700Bold");
    expect(text.arabicFace({ fontSize: 15 })?.fontFamily).toBe("IBMPlexSansArabic_400Regular");
    // a family already chosen is kept, and a taller line is never shortened
    expect(text.arabicFace({ fontFamily: "Inter_600SemiBold", fontSize: 13, lineHeight: 30 })).toEqual({ letterSpacing: 0, lineHeight: 30 });
    expect(text.arabicStyle({ fontSize: 27, lineHeight: 33 }).lineHeight).toBe(46);
  });

  it("the MatchSlot name and slogan stay Inter in both languages, and no screen names a typeface directly", () => {
    const brand = read("components/Brand.tsx");
    expect(brand).toMatch(/name: \{ fontFamily: latinFont\.bold/);
    expect(brand).toMatch(/slogan: \{ fontFamily: latinFont\.semibold/);
    expect(brand).not.toMatch(/\bfont\./);
    for (const f of ["app/desk/(ws)/calendar.tsx", "components/desk/ui.tsx"]) expect(read(f)).not.toMatch(/fontFamily: "Inter_/);
  });

  it("the Arabic files and their licence are in the app, as JavaScript assets (no native font plugin: the build is unchanged)", () => {
    for (const w of ["400Regular", "500Medium", "600SemiBold", "700Bold"]) expect(existsSync(join(root, `assets/fonts/IBMPlexSansArabic_${w}.ttf`))).toBe(true);
    expect(read("assets/fonts/OFL-IBMPlexSansArabic.txt")).toMatch(/SIL Open Font License, Version 1\.1/);
    expect(read("app.config.ts")).not.toMatch(/expo-font/);
    expect(read("app.json")).not.toMatch(/expo-font/);
  });
});

describe("financial words (Paul, 23 Dec: natural in Lebanon; revenue, payments and amounts still owed kept apart)", () => {
  it("revenue, received, still owed and the money screen", () => {
    expect(AR["Earned"]).toBe("الإيرادات");
    expect(AR["Earned today"]).toBe("إيرادات اليوم");
    expect(AR["Cash received"]).toBe("المقبوض نقداً");
    expect(AR["Card received"]).toBe("المقبوض بالبطاقة");
    expect(AR["Still owed"]).toBe("المتبقي");
    expect(AR["Outstanding"]).toBe("المستحق");
    expect(AR["Money"]).toBe("المالية");
    expect(AR["Money report not available on this server"]).toBe("التقرير المالي غير متاح على هذا الخادم");
  });
  it("no المكسب (a gain or winnings, not revenue), and the cash drawer is the صندوق everywhere", () => {
    const all = Object.values(AR).join("\n");
    expect(all).not.toMatch(/مكسب|المستلم/);
    expect(all).not.toMatch(/(?<![\u0621-\u064A])(لل|ال)?درج(ي|ك|ه|اً)?(?![\u0621-\u064A])/);
    expect(AR["My cash drawer"]).toBe("صندوقي");
  });
  it("directions to a tab use the tab's own name", () => {
    expect(read("lib/i18n/index.ts")).toMatch(/Profile: "حسابي"/);
    const invite = Object.entries(AR).find(([en]) => en.startsWith("Hi {0}, to see our lessons in MatchSlot"))![1];
    expect(invite).toContain("افتح حسابي ← دروسي");
  });
});

describe("language choice (Paul, 23 Dec: easy to find before and after signing in)", () => {
  it("sits right under the sign-in prompt or the account card, before everything else on the screen", () => {
    const src = read("app/(tabs)/profile.tsx");
    const at = src.indexOf("<LanguageChoice");
    expect(src.split("<LanguageChoice").length).toBe(2);
    expect(at).toBeGreaterThan(src.indexOf("<SignInPrompt"));
    expect(at).toBeGreaterThan(src.indexOf('testID="profile-account"'));
    expect(at).toBeLessThan(src.indexOf("<ClubEntry"));
    expect(at).toBeLessThan(src.indexOf("Sports and levels"));
  });
});
