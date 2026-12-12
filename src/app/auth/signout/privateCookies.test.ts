import { describe, expect, it, vi } from "vitest";

// Review of #441 (12 Dec): sign-out clears the private search cookies of every club workspace the account can open
const signOut = vi.fn(async () => ({ error: null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc: async () => ({ data: [{ slug: "cedars" }, { slug: "tripoli-tennis" }], error: null }), auth: { signOut } }),
}));
import { POST } from "./route";

describe("sign-out and the private search cookies", () => {
  it("ends the session and expires the three cookies on each club's /staff path", async () => {
    const res = await POST(new Request("http://localhost:3000/auth/signout", { method: "POST" }));
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    const set = res.headers.getSetCookie();
    for (const slug of ["cedars", "tripoli-tennis"]) for (const n of ["ms_customers_q", "ms_customers_c", "ms_bookings_q"])
      expect(set.some((c) => c.startsWith(`${n}=;`) && c.includes(`Path=/staff/${slug}`) && /Max-Age=0/.test(c) && /HttpOnly/i.test(c))).toBe(true);
    expect(set.length).toBe(6);
    expect(res.status).toBe(303);
  });
});
