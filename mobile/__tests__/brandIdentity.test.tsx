/**
 * MatchSlot branding in the app (Paul, 3 Dec 2026): only the approved artwork, the official colours, Inter.
 * The files themselves are proven reproducible from the approved originals by `python3 brand/exports.py --check` (CI).
 */
const mockVariant = { v: "live" as string };
jest.mock("../lib/appIdentity", () => ({ get installedVariant() { return mockVariant.v; }, get serverVariant() { return mockVariant.v; } }));

import { createHash } from "crypto";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { render, screen } from "@testing-library/react-native";
import { Brand, BrandLogo, WEBSITE_LOGO_RATIO } from "../components/Brand";
import { color, elevation, font } from "../lib/theme";
import { FONTS } from "../lib/fonts";

const ROOT = join(__dirname, "..");
const ORIG = join(ROOT, "../brand/approved/MatchSlot_Approved_Brand_Complete");
const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");

function contrast(a: string, b: string) {
  const L = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [x, y] = [L(a), L(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

describe("logo: the approved files, never a drawn or placeholder mark", () => {
  it("Home's logo is 06_Website/MatchSlot_Website_A.png byte for byte, shown at its own proportions", async () => {
    expect(sha(join(ROOT, "assets/brand/website-logo.png"))).toBe(sha(join(ORIG, "06_Website/MatchSlot_Website_A.png")));
    await render(<Brand width={200} />);
    const img = screen.getByTestId("brand-logo");
    const style = [img.props.style].flat(3).reduce((a: object, b: object) => ({ ...a, ...b }), {});
    expect(style.width / style.height).toBeCloseTo(WEBSITE_LOGO_RATIO, 1);
    expect(WEBSITE_LOGO_RATIO).toBeCloseTo(1000 / 260, 5);
    expect(img.props.resizeMode).toBe("contain");
    expect(img.props.accessibilityLabel).toBe("MatchSlot");
  });
  it("the light-surface logo comes from Transparent B (a resized export with its alpha)", () => {
    const src = readFileSync(join(ROOT, "assets/brand/logo-light.png"));
    expect(src.readUInt32BE(16)).toBe(512);
    expect(src.readUInt32BE(20)).toBe(512);
    expect(src[25]).toBe(6);   // RGBA
  });
  it("Brand draws nothing itself: no SVG, no cedar, no text wordmark", () => {
    const code = readFileSync(join(ROOT, "components/Brand.tsx"), "utf8");
    expect(code).not.toMatch(/react-native-svg|Cedar|<Path|Wordmark/);
  });
  it("sign-in shows the light logo, decorative (the heading names the screen)", async () => {
    await render(<BrandLogo size={112} />);
    const img = screen.getByTestId("brand-logo-light");
    expect(img.props.accessible).toBe(false);
    expect(readFileSync(join(ROOT, "app/sign-in.tsx"), "utf8")).toMatch(/<BrandLogo /);
  });
  it("the staging app still says STAGING next to the logo, without covering anything", async () => {
    mockVariant.v = "staging";
    await render(<Brand />);
    expect(screen.getByText("STAGING")).toBeTruthy();
    mockVariant.v = "live";
  });
  it("no app source refers to the retired CourtBook cedar mark", () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === "node_modules" ? [] : walk(join(d, e.name))) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []);
    for (const f of ["app", "components", "lib"].flatMap((d) => walk(join(ROOT, d)))) {
      expect([f, /CedarTile|<Cedar\b/.test(readFileSync(f, "utf8"))]).toEqual([f, false]);
    }
  });
});

describe("colours: the official palette, readable", () => {
  it("dark emerald, primary emerald and signature red are the guideline values", () => {
    const g = readFileSync(join(ORIG, "10_Brand_Guidelines.txt"), "utf8");
    expect(g).toMatch(/Primary emerald #063D30/);
    expect(g).toMatch(/Dark emerald #002A19/);
    expect(g).toMatch(/Signature red #FF0000/);
    expect(color.cedar).toBe("#063D30");
    expect(color.night).toBe("#002A19");
    expect(color.red).toBe("#FF0000");
  });
  it("text contrast holds: white on emerald, emerald on the page, notification red (redInk) on white and as a badge fill ≥ 4.5:1", () => {
    expect(contrast(color.onDark, color.cedar)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color.onDark, color.night)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color.cedarDeep, color.ground)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color.cedarDeep, color.cedarSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color.emInk, color.cedarSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color.redInk, color.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color.onDark, color.redInk)).toBeGreaterThanOrEqual(4.5);
    // amendment 3 (Paul, 13 Dec): notification red #D9252A is 4.4:1 on the page ground, so red TEXT is used on white
    // surfaces only; the one red text style (PlayerSlots "last spot") sits inside a white game card
    expect(contrast(color.redInk, color.ground)).toBeLessThan(4.5);
    expect(readFileSync(join(ROOT, "components/PlayerSlots.tsx"), "utf8")).toMatch(/last: \{ color: color\.redInk \}/);
    // the signature red itself only for large bold text (≥ 3:1) and marks
    expect(contrast(color.red, color.ground)).toBeGreaterThanOrEqual(3);
  });
  it("A+ (amendment 1–3): cool neutral ground #F0F3F2; text and status colours stay readable on it and on white; cards are hairline + soft shadow", () => {
    expect(color.ground).toBe("#F0F3F2");
    expect(color.line).toBe("#E1E7E4");
    expect(color.redInk).toBe("#D9252A");
    for (const c of [color.ink, color.muted, color.ink3, color.cedarDeep, color.danger, color.booked]) {
      expect([c, contrast(c, color.ground) >= 4.5, contrast(c, color.card) >= 4.5]).toEqual([c, true, true]);
    }
    expect(contrast(color.warnInk, color.warnSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color.danger, color.dangerSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color.ok, color.okSoft)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(color.requestedInk, color.requestedSoft)).toBeGreaterThanOrEqual(4.5);
    // the hairline is still darker than both surfaces, but alone it is ~1.1:1 on the cooler ground: every card style
    // that draws the hairline on white also carries the card shadow (amendment 2)
    expect(contrast(color.line, color.card)).toBeGreaterThan(contrast(color.card, color.ground));
    expect(elevation.card.shadowOpacity).toBeGreaterThan(0);
    expect(elevation.card.elevation).toBeGreaterThanOrEqual(1);
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : /\.tsx$/.test(e.name) ? [join(d, e.name)] : []);
    for (const f of ["app", "components"].flatMap((d) => walk(join(ROOT, d)))) {
      for (const line of readFileSync(f, "utf8").split("\n").filter((l) => /^\s*(card|tile|row|panel|list|stats|club|courtRow): \{.*backgroundColor: color\.card.*borderColor: color\.line\b/.test(l))) {
        expect([f, line.trim(), /elevation\.(card|floating)/.test(line)]).toEqual([f, line.trim(), true]);
      }
    }
  });
  it("the signature red is never small text: every text style that uses color.red is ≥ 18.7 px bold", () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : /\.tsx$/.test(e.name) ? [join(d, e.name)] : []);
    for (const f of ["app", "components"].flatMap((d) => walk(join(ROOT, d)))) {
      for (const line of readFileSync(f, "utf8").split("\n").filter((l) => /\bcolor: color\.red\b/.test(l))) {
        const size = Number(/fontSize: (\d+)/.exec(line)?.[1] ?? 0);
        expect([f, line.trim(), size >= 19 && /font\.(bold|score|display)/.test(line)]).toEqual([f, line.trim(), true]);
      }
    }
  });
});

describe("typography: Inter only", () => {
  it("every family the app uses and loads is Inter; titles and headings 600 (amendment 5), buttons and labels Medium; Bold only for the name MatchSlot and badge numbers", () => {
    for (const v of Object.values(font)) expect(v).toMatch(/^Inter_/);
    for (const k of Object.keys(FONTS)) expect(k).toMatch(/^Inter_/);
    expect(font.displayHeavy).toBe("Inter_600SemiBold");
    expect(font.display).toBe("Inter_600SemiBold");
    expect(readFileSync(join(ROOT, "components/Button.tsx"), "utf8")).toMatch(/text: \{ fontFamily: font\.medium/);
    expect(readFileSync(join(ROOT, "components/Text.tsx"), "utf8")).toMatch(/label: \{ fontFamily: font\.medium/);
  });
  it("font scaling is not disabled anywhere; only the brand lockup keeps a fixed size (shared spec §2: it is artwork)", () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []);
    for (const f of ["app", "components"].flatMap((d) => walk(join(ROOT, d)))) {
      const code = readFileSync(f, "utf8");
      expect([f, /allowFontScaling=\{false\}|allowFontScaling: false/.test(code)]).toEqual([f, false]);
      // a multiplier of 1 is the same as no scaling: allowed only for the lockup (components/Brand.tsx LOCKUP_FONT_SCALE)
      if (!f.endsWith("components/Brand.tsx")) expect([f, /maxFontSizeMultiplier=\{1\}|LOCKUP_FONT_SCALE/.test(code)]).toEqual([f, false]);
    }
  });
});

describe("presentation review (3 Dec): sizes and the full game time", () => {
  it("Home logo is shown at 240 dp (≈ +28% from 188), at its own proportions", async () => {
    await render(<Brand />);
    const style = [screen.getByTestId("brand-logo").props.style].flat(3).reduce((a: object, b: object) => ({ ...a, ...b }), {}) as { width: number; height: number };
    expect(style.width).toBe(240);
    expect(style.height).toBe(Math.round(240 / WEBSITE_LOGO_RATIO));
  });
  it("sign-in logo is 176 dp (its emblem ≈ 128, design standards v1) and the page starts at the top, not centred in empty space", () => {
    const code = readFileSync(join(ROOT, "app/sign-in.tsx"), "utf8");
    expect(code).toMatch(/<BrandLogo size=\{176\} \/>/);
    expect(code).toMatch(/page: \{[^}]*justifyContent: "flex-start"/);
  });
});
