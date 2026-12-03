import { describe, expect, it } from "vitest";
import { oldHostRedirect } from "./hostRedirect";

const ENV = { CANONICAL_ORIGIN: "https://matchslot.app", OLD_HOSTS: "courtbook-three.vercel.app" };
const visit = (o: Partial<{ method: string; host: string | null; pathname: string; search: string }> = {}) =>
  ({ method: "GET", host: "courtbook-three.vercel.app", pathname: "/matches/abc", search: "?x=1", ...o });

describe("old address → MatchSlot (rebrand)", () => {
  it("a page visit on the old host moves to the same path and query on the new site", () => {
    expect(oldHostRedirect(visit(), ENV)).toBe("https://matchslot.app/matches/abc?x=1");
    expect(oldHostRedirect(visit({ method: "HEAD", pathname: "/", search: "" }), ENV)).toBe("https://matchslot.app/");
    expect(oldHostRedirect(visit({ host: "COURTBOOK-THREE.vercel.app" }), ENV)).toBe("https://matchslot.app/matches/abc?x=1");
  });
  it("off until both settings exist, and off for a malformed or non-https canonical address", () => {
    expect(oldHostRedirect(visit(), {})).toBeNull();
    expect(oldHostRedirect(visit(), { CANONICAL_ORIGIN: ENV.CANONICAL_ORIGIN })).toBeNull();
    expect(oldHostRedirect(visit(), { OLD_HOSTS: ENV.OLD_HOSTS })).toBeNull();
    expect(oldHostRedirect(visit(), { ...ENV, CANONICAL_ORIGIN: "http://matchslot.app" })).toBeNull();
    expect(oldHostRedirect(visit(), { ...ENV, CANONICAL_ORIGIN: "https://matchslot.app/x" })).toBeNull();
    expect(oldHostRedirect(visit(), { ...ENV, CANONICAL_ORIGIN: "not a url" })).toBeNull();
  });
  it("the apps' API calls, sign-in returns and app-link files are never moved", () => {
    for (const p of ["/api/account/apple-delete", "/api", "/auth/callback", "/.well-known/assetlinks.json"]) {
      expect(oldHostRedirect(visit({ pathname: p }), ENV)).toBeNull();
    }
    expect(oldHostRedirect(visit({ pathname: "/apix" }), ENV)).toBe("https://matchslot.app/apix?x=1");
  });
  it("only page visits: a POST stays where it is", () => {
    expect(oldHostRedirect(visit({ method: "POST" }), ENV)).toBeNull();
  });
  it("other hosts are untouched: the new site itself, staging, a look-alike, a missing host", () => {
    for (const host of ["matchslot.app", "courtbook-staging-git-staging-web-paul-bc50.vercel.app", "courtbook-three.vercel.app.evil.example", null]) {
      expect(oldHostRedirect(visit({ host }), ENV)).toBeNull();
    }
    expect(oldHostRedirect(visit({ host: "matchslot.app" }), { ...ENV, OLD_HOSTS: "matchslot.app" })).toBeNull();
  });
  it("cannot be turned into a redirect to another site (open redirect)", () => {
    for (const pathname of ["//evil.example/x", "/\\evil.example", "/%2F%2Fevil.example", "/@evil.example"]) {
      const to = oldHostRedirect(visit({ pathname, search: "?next=https://evil.example" }), ENV)!;
      expect(new URL(to).host).toBe("matchslot.app");
    }
  });
  it("scheduled jobs, webhooks, monitoring and health checks are /api and never move", () => {
    for (const p of ["/api/internal/deletions/retry", "/api/pay/webhook", "/api/health", "/api/monitoring/test", "/api/notify/email"]) {
      for (const method of ["GET", "POST", "HEAD"]) expect(oldHostRedirect(visit({ pathname: p, method }), ENV)).toBeNull();
    }
  });
  it("the query string is kept exactly", () => {
    expect(oldHostRedirect(visit({ pathname: "/club/x", search: "?d=2026-12-03&sport=padel" }), ENV)).toBe("https://matchslot.app/club/x?d=2026-12-03&sport=padel");
  });
});

