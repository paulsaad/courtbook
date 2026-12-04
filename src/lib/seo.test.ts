// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { indexable } from "./seo";

afterEach(() => vi.unstubAllEnvs());
const load = async () => ({ robots: (await import("@/app/robots")).default, sitemap: (await import("@/app/sitemap")).default });

describe("only the production website is indexed (MatchSlot launch)", () => {
  it("production with the production address: indexable", () => {
    expect(indexable({ VERCEL_ENV: "production", SITE_URL: "https://matchslot.app" })).toBe(true);
    expect(indexable({ VERCEL_ENV: "production", SITE_URL: "https://matchslot.app/" })).toBe(true);
  });
  it.each([
    ["staging on its own domain", { VERCEL_ENV: "preview", SITE_URL: "https://staging.matchslot.app" }],
    ["staging deployed as its project's production", { VERCEL_ENV: "production", SITE_URL: "https://staging.matchslot.app" }],
    ["the old production address", { VERCEL_ENV: "production", SITE_URL: "https://courtbook-three.vercel.app" }],
    ["a preview with the production address", { VERCEL_ENV: "preview", SITE_URL: "https://matchslot.app" }],
    ["local development", {}],
    ["a look-alike", { VERCEL_ENV: "production", SITE_URL: "https://matchslot.app.evil.example" }],
  ])("%s: never indexed", (_l, env) => expect(indexable(env)).toBe(false));

  it("robots.txt: staging disallows everything; production allows the public site, keeps private areas out, names the sitemap", async () => {
    vi.stubEnv("VERCEL_ENV", "preview"); vi.stubEnv("SITE_URL", "https://staging.matchslot.app");
    const { robots, sitemap } = await load();
    expect(robots()).toEqual({ rules: { userAgent: "*", disallow: "/" } });
    expect(sitemap()).toEqual([]);
    vi.stubEnv("VERCEL_ENV", "production"); vi.stubEnv("SITE_URL", "https://matchslot.app");
    const r = robots();
    expect(r.sitemap).toBe("https://matchslot.app/sitemap.xml");
    const rule = r.rules as { allow: string; disallow: string[] };
    expect(rule.allow).toBe("/");
    for (const p of ["/api/", "/admin", "/staff", "/profile", "/auth/"]) expect(rule.disallow).toContain(p);
  });
  it("the sitemap lists only public pages on the production address", async () => {
    vi.stubEnv("VERCEL_ENV", "production"); vi.stubEnv("SITE_URL", "https://matchslot.app");
    const urls = (await load()).sitemap().map((x) => x.url);
    expect(urls).toContain("https://matchslot.app");
    expect(urls).toContain("https://matchslot.app/privacy");
    expect(urls.every((u) => u.startsWith("https://matchslot.app"))).toBe(true);
    expect(urls.some((u) => /admin|staff|profile|api|login/.test(u))).toBe(false);
  });
});
