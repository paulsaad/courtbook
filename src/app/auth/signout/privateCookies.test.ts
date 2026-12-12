import { describe, expect, it, vi } from "vitest";

// Review of #441 (12 Dec): sign-out clears the private search cookies of every club workspace the account can open,
// through the request's cookie store (the one Next writes onto the response with the session cookies)
const signOut = vi.fn(async () => ({ error: null }));
const set = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ set, get: () => undefined, getAll: () => [] }) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: async () => ({ data: [{ slug: "cedars" }, { slug: "tripoli-tennis" }], error: null }), auth: { signOut } }),
}));
import { POST } from "./route";

describe("sign-out and the private search cookies", () => {
  it("ends the session and expires each club's three cookies on that club's /staff path, one name per club", async () => {
    const res = await POST(new Request("http://localhost:3000/auth/signout", { method: "POST" }));
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    const calls = set.mock.calls.map(([name, value, o]) => ({ name, value, path: o.path, maxAge: o.maxAge, expires: (o.expires as Date).getTime(), httpOnly: o.httpOnly }));
    expect(calls).toHaveLength(6);
    for (const [slug, key] of [["cedars", "cedars"], ["tripoli-tennis", "tripoli_tennis"]]) for (const n of ["customers_q", "customers_c", "bookings_q"])
      expect(calls).toContainEqual({ name: `ms_${key}_${n}`, value: "", path: `/staff/${slug}`, maxAge: 0, expires: 0, httpOnly: true });
    expect(new Set(calls.map((c) => c.name)).size).toBe(6);   // distinct names: none overwrites another club's
    expect(res.status).toBe(303);
  });
});
