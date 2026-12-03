// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { randomBytes } from "node:crypto";

/**
 * 0112 POST /api/account/apple-token (draft, OFF unless configured). The capture rules are tested in
 * src/lib/apple/storedTokens.test.ts; here: off by default, bearer only (a cookie session is not enough), the account
 * is the bearer's whatever the body says, and no answer or report carries a token or a code.
 */
vi.mock("server-only", () => ({}));
const SECRET_CODE = "c.SECRET-code-0123456789";
const SECRET_TOKEN = "r.SECRET-refresh-0123456789";
let configured: boolean;
let bearer: string | null;
let linked: string[];
const stored: Record<string, unknown>[] = [];
const reported: unknown[] = [];

vi.mock("@/lib/supabase/bearer", () => ({
  playerFromBearer: async (req: Request) => (bearer && req.headers.get("authorization") === `Bearer ${bearer}` ? { userId: "9a000000-0000-4000-8000-0000000000b1", player: {} } : null),
}));
vi.mock("@/lib/report", () => ({ report: async (...a: unknown[]) => { reported.push(a); } }));
vi.mock("@/lib/apple/routeDeps", async () => {
  const { tokenVault } = await import("@/lib/apple/tokenVault");
  const { AppleToken } = await import("@/lib/apple/revoke");
  const vault = tokenVault({ APPLE_TOKEN_KEY: randomBytes(32).toString("base64"), APPLE_TOKEN_KEY_ID: "k1" })!;
  return {
    appleTokenSetup: () => (configured ? { cfg: {}, vault } : null),
    appleCaptureDeps: (_s: unknown, who: { userId: string }) => ({
      userId: who.userId, vault,
      exchange: async (code: string) => (code === SECRET_CODE ? { ok: true, idToken: "h.p.s", token: new AppleToken(SECRET_TOKEN, "refresh_token") } : { ok: false, code: "code_rejected" }),
      verify: async () => ({ ok: true, sub: "001.mine" }),
      linkedSubs: async () => linked,
      rpc: async (_fn: string, args: Record<string, unknown>) => { stored.push(args); return { data: "stored", error: null }; },
    }),
  };
});
const route = await import("./route");
const post = (body: unknown, headers: Record<string, string> = { authorization: "Bearer good" }) =>
  new Request("https://matchslot.test/api/account/apple-token", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

beforeEach(() => { configured = true; bearer = "good"; linked = ["001.mine"]; stored.length = 0; reported.length = 0; });

describe("POST /api/account/apple-token (0112)", () => {
  it("off unless configured: 503 not_configured, nothing done", async () => {
    configured = false;
    const res = await route.POST(post({ authorizationCode: SECRET_CODE }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "not_configured" });
    expect(stored).toEqual([]);
  });
  it("bearer only: no or a wrong bearer (a cookie session included) is 401", async () => {
    for (const h of [{}, { authorization: "Bearer other" }, { cookie: "sb-access-token=xyz" }] as Record<string, string>[]) {
      const res = await route.POST(post({ authorizationCode: SECRET_CODE }, h));
      expect(res.status).toBe(401);
    }
    expect(stored).toEqual([]);
  });
  it("stores for the bearer's account, ignoring any account named in the body; answers without the token", async () => {
    const res = await route.POST(post({ authorizationCode: SECRET_CODE, profile_id: "9a000000-0000-4000-8000-0000000000ff", p_profile: "x" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ stored: true });
    expect(stored).toHaveLength(1);
    expect(stored[0].p_profile).toBe("9a000000-0000-4000-8000-0000000000b1");
    expect(JSON.stringify(stored)).not.toContain(SECRET_TOKEN);
  });
  it("an Apple ID not linked to this account: 403, nothing stored, reported by code only", async () => {
    linked = ["001.someone-else"];
    const res = await route.POST(post({ authorizationCode: SECRET_CODE }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "wrong_apple_account" });
    expect(stored).toEqual([]);
    expect(reported).toEqual([["appleTokenNotStored", "account", { code: "wrong_apple_account" }]]);
  });
  it("no answer or report ever contains the code or a token", async () => {
    const bodies: string[] = [];
    for (const b of [{ authorizationCode: SECRET_CODE }, { authorizationCode: "c.wrong-SECRET" }, {}, "not json"]) {
      bodies.push(await (await route.POST(post(b))).text());
    }
    linked = [];
    bodies.push(await (await route.POST(post({ authorizationCode: SECRET_CODE }))).text());
    expect(bodies.join(" ") + JSON.stringify(reported)).not.toContain("SECRET");
  });
});
