// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
// Paul, 28 Dec: a late refusal of one account must not move another account that has signed in since
let opts: { global: { fetch: typeof fetch } };
let session: () => Promise<unknown>;
vi.mock("@supabase/ssr", () => ({ createBrowserClient: (_u: string, _k: string, o: typeof opts) => { opts = o; return { auth: { getSession: () => session() } }; } }));
const { createClient } = await import("./client");
const assign = vi.fn();
const tok = (sub: string) => `h.${btoa(JSON.stringify({ sub }))}.s`;
const as = (id: string | null) => async () => ({ data: { session: id ? { user: { id } } : null }, error: null });
async function refused(sub: string, path = "/courts") {
  Object.defineProperty(window, "location", { value: { assign, pathname: path }, writable: true });
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ message: "account_closed" }), { status: 403 }));
  createClient();
  await opts.global.fetch("https://p.supabase.co/rest/v1/rpc/my_levels", { headers: { authorization: `Bearer ${tok(sub)}` } });
  await new Promise((r) => setTimeout(r, 5));
}
beforeEach(() => assign.mockReset());
describe("the browser client on a gate refusal", () => {
  it("the account still signed in here: to /account-pending", async () => { session = as("a"); await refused("a"); expect(assign).toHaveBeenCalledWith("/account-pending"); });
  it("another account signed in since: nobody is moved", async () => { session = as("b"); await refused("a"); expect(assign).not.toHaveBeenCalled(); });
  it("no session, an unreadable one, or already there: nobody is moved", async () => {
    session = as(null); await refused("a");
    session = async () => { throw new Error("storage"); }; await refused("a");
    session = async () => ({ data: { session: { user: { id: "a" } } }, error: new Error("x") }); await refused("a");
    session = as("a"); await refused("a", "/account-pending");
    expect(assign).not.toHaveBeenCalled();
  });
});
