import { describe, expect, it, vi } from "vitest";
import { ACCOUNT_PENDING_PATH, closedAwareFetch, isAccountClosed } from "./blocked";

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const GATE = { code: "42501", message: "account_closed", details: null, hint: null };

describe("draft 128 on the website: the gate's refusal", () => {
  it("isAccountClosed: only the gate's message", () => {
    expect(isAccountClosed(GATE)).toBe(true);
    expect(isAccountClosed({ code: "42501", message: "permission denied for table x" })).toBe(false);
    expect(isAccountClosed({ message: "account_closed_x" })).toBe(false);
    expect(isAccountClosed(null)).toBe(false);
    expect(isAccountClosed("account_closed")).toBe(false);
  });
  it("the browser fetch: a refused Data API call runs onClosed once; the answer reaches the caller unchanged", async () => {
    const on = vi.fn();
    const f = closedAwareFetch(async () => answer(403, GATE), on);
    const r = await f("https://p.supabase.co/rest/v1/rpc/my_levels", { method: "POST" });
    expect(on).toHaveBeenCalledTimes(1);
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual(GATE);
    await closedAwareFetch(async () => answer(403, GATE), on)(new URL("https://p.supabase.co/graphql/v1"));
    expect(on).toHaveBeenCalledTimes(2);
  });
  it("says which account the refused call was made as (its own token), whatever form the headers take", async () => {
    const tok = (sub: unknown) => `h.${btoa(JSON.stringify({ sub, n: "é?>" .slice(1) })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.s`;
    const on = vi.fn(), f = closedAwareFetch(async () => answer(403, GATE), on), u = "https://p.supabase.co/rest/v1/x";
    await f(u, { headers: { Authorization: `Bearer ${tok("acct-a")}` } });
    await f(u, { headers: new Headers({ authorization: `Bearer ${tok("acct-b")}` }) });
    await f(new Request(u, { headers: { authorization: `Bearer ${tok("acct-c")}` } }));
    await f(u, { headers: { authorization: "Bearer anon" } });
    await f(u);
    expect(on.mock.calls.map((c) => c[0])).toEqual(["acct-a", "acct-b", "acct-c", null, null]);
  });
  it("never for another 403, another status, a body that is not JSON, or a URL that is not the Data API", async () => {
    const on = vi.fn();
    await closedAwareFetch(async () => answer(403, { code: "42501", message: "permission denied" }), on)("https://p.supabase.co/rest/v1/x");
    await closedAwareFetch(async () => answer(400, GATE), on)("https://p.supabase.co/rest/v1/x");
    await closedAwareFetch(async () => new Response("<html>", { status: 403 }), on)("https://p.supabase.co/rest/v1/x");
    await closedAwareFetch(async () => answer(403, GATE), on)("https://p.supabase.co/auth/v1/user");
    await closedAwareFetch(async () => answer(403, GATE), on)("/api/pay/start");
    expect(on).not.toHaveBeenCalled();
  });
  it("the pending page is where both the server loads and the browser client go", () => {
    expect(ACCOUNT_PENDING_PATH).toBe("/account-pending");
  });
});
