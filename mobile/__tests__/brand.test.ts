/**
 * B2 (MatchSlot, Paul 2 Dec): the app's own code shows no CourtBook name, scheme or contact address to players.
 * Comments are ignored. The exceptions are listed with their reason; each is removed when its reason ends.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import appJson from "../app.json";
import { APP_NAME, STAGING_APP_NAME, SUPPORT_EMAIL, TAGLINE } from "../lib/brand";
import { WEBSITE_URL as LEGAL_WEBSITE, LEGAL_PAGES } from "../lib/legal";
import { CONTACT_EMAIL, SUSPENDED_TEXT } from "../lib/safety";

const ROOT = join(__dirname, "..");
const sources = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap((f) => {
  const p = join(dir, f);
  return statSync(join(ROOT, p)).isDirectory() ? sources(p) : /\.tsx?$/.test(f) ? [p] : [];
});
const code = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Allowed, and why. */
const ALLOWED: Record<string, RegExp> = {
  // must stay word for word the website's (src/lib/deletion/copy.ts): renamed together with the website's B1
  "lib/accountClosing.ts": /CourtBook/,
  // the CourtBook test installs keep working until R6 (variant.test)
  "lib/variant.ts": /app\.courtbook\.mobile/,
  // internal Sentry event titles, never shown to players; alert rules match them
  "lib/crash.ts": /CourtBook (test report|privacy probe)/,
};
const FORBIDDEN = /CourtBook|courtbook:\/\/|courtbook-staging:\/\/|courtbook\.contact@/;

describe("MatchSlot in the app (B2)", () => {
  it("no player-visible CourtBook in app/, components/, lib/ (comments ignored; listed exceptions only)", () => {
    const offenders = ["app", "components", "lib"].flatMap(sources).flatMap((p) =>
      code(p).split("\n").filter((l) => FORBIDDEN.test(l) && !(ALLOWED[p]?.test(l))).map((l) => `${p}: ${l.trim()}`));
    expect(offenders).toEqual([]);
  });

  it("the native identity, the website and the contact address", () => {
    expect(appJson.expo.name).toBe(APP_NAME);
    expect(appJson.expo.scheme).toBe("matchslot");
    expect(appJson.expo.ios.bundleIdentifier).toBe("app.matchslot.mobile");
    expect(appJson.expo.android.package).toBe("app.matchslot.mobile");
    expect(STAGING_APP_NAME).toBe("MatchSlot Staging");
    expect(TAGLINE).toBe("FIND • BOOK • PLAY");
    expect(LEGAL_WEBSITE).toBe("https://matchslot.app");
    expect(LEGAL_PAGES.map((p) => p.url)).toEqual(["https://matchslot.app/privacy", "https://matchslot.app/terms", "https://matchslot.app/delete-account"]);
    expect(CONTACT_EMAIL).toBe(SUPPORT_EMAIL);
    expect(SUSPENDED_TEXT).toContain("support@matchslot.app");
  });

  it("the location permission text names MatchSlot", () => {
    const loc = JSON.stringify(appJson.expo.plugins);
    expect(loc).toContain("MatchSlot uses your approximate location");
    expect(loc).not.toContain("CourtBook");
  });
});
