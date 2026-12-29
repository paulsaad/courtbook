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
import { CLOSE_MESSAGES, CONFIRM_TITLE, PROCESSING_PAUSED, REAUTH_UNREACHABLE, sendReauthCode } from "../lib/accountClosing";

const ROOT = join(__dirname, "..");
const sources = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap((f) => {
  const p = join(dir, f);
  return statSync(join(ROOT, p)).isDirectory() ? sources(p) : /\.tsx?$/.test(f) ? [p] : [];
});
const code = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

/** Allowed, and why. */
const ALLOWED: Record<string, RegExp> = {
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
    expect(SUPPORT_EMAIL).toBe("matchslot.contact@gmail.com");   // Paul, 19 Dec (D6): the legal pages' address
    expect(SUSPENDED_TEXT).toContain("matchslot.contact@gmail.com");
  });

  it("account deletion says MatchSlot (3 Dec: the website renamed its deletion copy in #190, ending the exception)", async () => {
    expect(CONFIRM_TITLE).toBe("Delete your MatchSlot account?");
    expect(CLOSE_MESSAGES.staff_role).toBe("Your club role changed while we were closing your account, so nothing was changed. Please try again.");
    expect(CLOSE_MESSAGES.admin_role).toBe("Admin accounts can't be deleted here. Contact MatchSlot support.");
    expect(PROCESSING_PAUSED).toContain("delete it on the MatchSlot website");
    expect(REAUTH_UNREACHABLE).toBe("We couldn't reach MatchSlot just now. Check your connection and try again.");
    const noEmail = await sendReauthCode({ getUser: async () => ({ data: { user: { email: null } }, error: null }), reauthenticate: async () => ({ error: null }) } as never);
    expect(JSON.stringify(noEmail)).toContain("Contact MatchSlot support to delete your account.");
  });

  it("the location permission text names MatchSlot", () => {
    const loc = JSON.stringify(appJson.expo.plugins);
    expect(loc).toContain("Allow MatchSlot to use your approximate location");   // wording approved by Paul, 12 Dec
    expect(loc).not.toContain("CourtBook");
  });
});

it("no player-facing text still shows the old support address (Paul, 19 Dec, D6)", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { ERRORS } = require("../shared/types") as { ERRORS: Record<string, string> };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GAME_ERRORS } = require("../lib/gameErrors") as { GAME_ERRORS: Record<string, string> };
  const texts = [...Object.values(ERRORS), ...Object.values(GAME_ERRORS), CONTACT_EMAIL, SUSPENDED_TEXT];
  expect(texts.filter((t) => t.includes("support@matchslot.app"))).toEqual([]);
  expect(ERRORS.account_suspended).toBe(GAME_ERRORS.account_suspended);
});
