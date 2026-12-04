// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/**
 * MatchSlot rebrand, old address and sign-in (#190). With the move configured (CANONICAL_ORIGIN + OLD_HOSTS), through
 * the REAL proxy and the REAL sign-in routes (Supabase mocked):
 *   - a sign-in STARTS only on the new address (the old /login moves there), so its code-verifier cookie lives there;
 *   - a Google return to the OLD /auth/callback (a sign-in started before the switch) still finishes there and lands on
 *     the same old address — never on another site — and the next page visit then moves to the new address, where the
 *     person signs in once more (cookies cannot follow across hosts: accepted, documented in the PR);
 *   - sign-out on the old address still works there; the session refresh still runs for /auth on the old address.
 * The email sign-in is a code typed on the page (no link), so no email ever points at the old /auth/callback.
 */
const auth = vi.hoisted(() => ({ claims: 0, exchanged: [] as string[], exchangeError: null as null | { status: number }, signedOut: 0 }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({ auth: { getClaims: async () => { auth.claims++; return { data: null, error: null }; } } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      exchangeCodeForSession: async (code: string) => { auth.exchanged.push(code); return { error: auth.exchangeError }; },
      signOut: async () => { auth.signedOut++; return { error: null }; },
    },
  }),
}));
vi.mock("@/lib/report", () => ({ reportAuthError: async () => {} }));

const { proxy } = await import("@/proxy");
const callback = await import("@/app/auth/callback/route");
const signout = await import("@/app/auth/signout/route");

const OLD = "courtbook-three.vercel.app", NEW = "https://matchslot.app";
const at = (url: string, method = "GET") => new NextRequest(url, { method, headers: { host: new URL(url).host } });

beforeEach(() => {
  vi.stubEnv("CANONICAL_ORIGIN", NEW); vi.stubEnv("OLD_HOSTS", OLD);
  auth.claims = 0; auth.exchanged = []; auth.exchangeError = null; auth.signedOut = 0;
});
afterEach(() => vi.unstubAllEnvs());

describe("old address and sign-in (rebrand)", () => {
  it("a sign-in starts on the new address: the old /login moves there, with where to go next", async () => {
    const res = await proxy(at(`https://${OLD}/login?next=%2Fbookings`));
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe(`${NEW}/login?next=%2Fbookings`);
    expect(auth.claims).toBe(0);                     // nothing about the session is touched on the way
  });
  it("a Google return to the old /auth/callback is not moved: the proxy refreshes as usual and lets it through", async () => {
    const res = await proxy(at(`https://${OLD}/auth/callback?code=c1&next=%2Fbookings`));
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(200);
    expect(auth.claims).toBe(1);
  });
  it("…and the callback finishes there, landing on the SAME old address (where its cookie is)", async () => {
    const res = await callback.GET(new Request(`https://${OLD}/auth/callback?code=c1&next=%2Fbookings`));
    expect(auth.exchanged).toEqual(["c1"]);
    expect(res.headers.get("location")).toBe(`https://${OLD}/bookings`);
  });
  it("…then that next page visit moves to the new address (signed out there: the person signs in once more)", async () => {
    const res = await proxy(at(`https://${OLD}/bookings`));
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe(`${NEW}/bookings`);
  });
  it("the callback never sends anyone to another site, on either address", async () => {
    for (const host of [OLD, "matchslot.app"]) {
      for (const next of ["//evil.example", "https://evil.example", "/\\evil.example", "%2F%2Fevil.example"]) {
        const res = await callback.GET(new Request(`https://${host}/auth/callback?code=c&next=${encodeURIComponent(next)}`));
        expect(new URL(res.headers.get("location")!).host).toBe(host);
      }
    }
  });
  it("a failed exchange on the old address goes to the old /login, which then moves to the new one", async () => {
    auth.exchangeError = { status: 400 };
    const res = await callback.GET(new Request(`https://${OLD}/auth/callback?code=bad`));
    expect(res.headers.get("location")).toBe(`https://${OLD}/login?error=link`);
    const moved = await proxy(at(res.headers.get("location")!));
    expect(moved.headers.get("location")).toBe(`${NEW}/login?error=link`);
  });
  it("sign-out on the old address is not moved (POST) and signs out there", async () => {
    const res = await proxy(at(`https://${OLD}/auth/signout`, "POST"));
    expect(res.headers.get("location")).toBeNull();
    const out = await signout.POST(new Request(`https://${OLD}/auth/signout`, { method: "POST" }));
    expect(auth.signedOut).toBe(1);
    expect(out.headers.get("location")).toBe(`https://${OLD}/`);
  });
  it("on the new address nothing moves, and sign-in works as before", async () => {
    for (const p of ["/login", "/auth/callback?code=c2", "/bookings"]) {
      const res = await proxy(at(`${NEW}${p}`));
      expect(res.headers.get("location")).toBeNull();
    }
    const res = await callback.GET(new Request(`${NEW}/auth/callback?code=c2&next=%2Fme`));
    expect(res.headers.get("location")).toBe(`${NEW}/me`);
  });
  it("not configured (today): the old address behaves exactly as now", async () => {
    vi.unstubAllEnvs();
    const res = await proxy(at(`https://${OLD}/login`));
    expect(res.headers.get("location")).toBeNull();
  });
  it("the email sign-in has no link to an old address: it is a code typed on the page", async () => {
    const { readFileSync } = await import("node:fs");
    const form = readFileSync("src/app/login/LoginForm.tsx", "utf8");
    expect(form).not.toMatch(/emailRedirectTo\s*:/);
    expect(form).toMatch(/signInWithOtp\(\{ email: email\.trim\(\) \}\)/);
    expect(form).toMatch(/redirectTo: `\$\{window\.location\.origin\}\/auth\/callback/);   // Google returns to the page's own address
  });
});
