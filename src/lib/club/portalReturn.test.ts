import { describe, expect, it, vi } from "vitest";

// WS10 (16 Dec): after an expired session, signing in returns to the club section the person was on (it was always
// Overview). portalContext's redirect carries the section it was called for.
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));

describe("portalContext: an expired session goes to sign-in and back to the same section", () => {
  it("money", async () => {
    const { portalContext } = await import("./portal");
    await expect(portalContext("batroun", "money")).rejects.toThrow("REDIRECT /login?next=%2Fstaff%2Fbatroun%2Fmoney");
  });
  it("no section given: overview, as before", async () => {
    const { portalContext } = await import("./portal");
    await expect(portalContext("batroun")).rejects.toThrow("REDIRECT /login?next=%2Fstaff%2Fbatroun%2Foverview");
  });
});
