// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import sitemap from "./sitemap";

afterEach(() => vi.unstubAllEnvs());
const prod = () => { vi.stubEnv("VERCEL_ENV", "production"); vi.stubEnv("SITE_URL", "https://matchslot.app"); };

describe("sitemap", () => {
  it("the legal-only site lists only its four legal pages (every other address redirects to /support)", () => {
    prod(); vi.stubEnv("NEXT_PUBLIC_SITE_SURFACE", "legal");
    expect(sitemap().map((e) => e.url)).toEqual(["https://matchslot.app/privacy", "https://matchslot.app/terms",
      "https://matchslot.app/delete-account", "https://matchslot.app/support"]);
  });
  it("the full website lists its public pages, legal pages included", () => {
    prod(); vi.stubEnv("NEXT_PUBLIC_SITE_SURFACE", "");
    const urls = sitemap().map((e) => e.url);
    expect(urls).toContain("https://matchslot.app/courts");
    expect(urls).toContain("https://matchslot.app/privacy");
  });
  it("nothing is listed outside production", () => {
    vi.stubEnv("VERCEL_ENV", "preview"); vi.stubEnv("SITE_URL", "https://matchslot.app"); vi.stubEnv("NEXT_PUBLIC_SITE_SURFACE", "legal");
    expect(sitemap()).toEqual([]);
  });
});
