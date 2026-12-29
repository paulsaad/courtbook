/**
 * 4 Dec: every native API client uses the one origin per variant in lib/apiOrigins.ts, staging
 * https://staging.matchslot.app. The protected Vercel alias (302 to Vercel's login) is used nowhere.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { API_ORIGIN } from "../lib/apiOrigins";
import { DELETION_SERVER } from "../lib/appleDeletionNative";
import { PHOTO_SERVER } from "../lib/playerPhoto";
import { PAYMENT_SERVER } from "../lib/feePayment";

describe("native API origin", () => {
  it("is staging.matchslot.app for staging and matchslot.app for live", () => {
    expect(API_ORIGIN).toEqual({ production: "https://matchslot.app", staging: "https://staging.matchslot.app" });
  });
  it("deletion, photos (and Apple capture, which uses DELETION_SERVER) and payments all use it", () => {
    expect(DELETION_SERVER).toEqual(API_ORIGIN);
    expect(PHOTO_SERVER).toEqual(API_ORIGIN);
    expect(PAYMENT_SERVER).toEqual(API_ORIGIN);
    expect(readFileSync(join(__dirname, "../lib/appleTokenCapture.ts"), "utf8")).toMatch(/DELETION_SERVER\[installedVariant\]/);
  });
  it("no app code names the protected Vercel staging alias", () => {
    const files: string[] = [];
    const walk = (d: string) => readdirSync(d).forEach((f) => { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(f)) files.push(p); });
    ["app", "components", "lib"].forEach((d) => walk(join(__dirname, "..", d)));
    const hits = files.filter((f) => /git-staging-web|courtbook-staging[^"'`]*\.vercel\.app/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
