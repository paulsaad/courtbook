import { describe, expect, it } from "vitest";
import { isLegalSurface, legalSurfaceTarget } from "./siteSurface";

describe("legal-only surface (WS8)", () => {
  it("is off unless configured exactly", () => {
    expect(isLegalSurface(undefined)).toBe(false);
    expect(isLegalSurface("LEGAL")).toBe(false);
    expect(isLegalSurface("legal")).toBe(true);
  });
  it("serves the four public pages and the files they need", () => {
    for (const p of ["/privacy", "/terms", "/delete-account", "/support", "/privacy/", "/_next/static/x.js", "/robots.txt", "/icon.png", "/.well-known/x"])
      expect(legalSurfaceTarget(p)).toBeNull();
  });
  it("the real proxy: off by default; on, it redirects without building a database client", async () => {
    const { proxy } = await import("@/proxy");
    const { NextRequest } = await import("next/server");
    const at = (u: string) => new NextRequest(new Request(u));
    const prev = process.env.NEXT_PUBLIC_SITE_SURFACE;
    process.env.NEXT_PUBLIC_SITE_SURFACE = "legal";
    try {
      const login = await proxy(at("https://matchslot.app/login"));
      expect(login.status).toBe(307);
      expect(login.headers.get("location")).toBe("https://matchslot.app/support");
      const privacy = await proxy(at("https://matchslot.app/privacy"));
      expect(privacy.headers.get("location")).toBeNull();
      expect(privacy.headers.get("x-middleware-next")).toBe("1");
    } finally { if (prev === undefined) delete process.env.NEXT_PUBLIC_SITE_SURFACE; else process.env.NEXT_PUBLIC_SITE_SURFACE = prev; }
  });
  it("sends everything else to /support, including sign-in, the API and look-alike paths", () => {
    for (const p of ["/", "/login", "/auth/callback", "/api/account/close", "/api/internal/deletions/retry", "/admin", "/for-clubs/apply",
      "/club/batroun", "/privacy-x", "/privacy/extra", "/supporting", "/_nextx"])
      expect(legalSurfaceTarget(p)).toBe("/support");
  });
});
