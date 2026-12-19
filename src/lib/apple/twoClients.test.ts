// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { generateKeyPairSync } from "node:crypto";

/** 19 Dec: the route wiring: the id_token is verified against the identifier the exchange actually used. */
let used: string[] = [];
vi.mock("./revoke", async (orig) => {
  const real = await orig<typeof import("./revoke")>();
  return {
    ...real,
    exchangeAnyClient: async (_cfg: unknown, _code: string, hint: unknown) =>
      hint === "x" ? { ok: false, code: "code_rejected" } : { ok: true, idToken: "I", token: new real.AppleToken("RT", "refresh_token", String(hint ?? "app.matchslot.mobile.staging")), clientId: String(hint ?? "app.matchslot.mobile.staging") },
    verifyAppleIdToken: async (_t: string, o: { clientId: string }) => { used.push(o.clientId); return { ok: true, sub: "s" }; },
  };
});
const { exchangeThenVerify } = await import("./routeDeps");
const { appleConfig } = await import("./revoke");
const PEM = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const cfg = appleConfig({ APPLE_TEAM_ID: "ABCDE12345", APPLE_KEY_ID: "KEY1234567", APPLE_CLIENT_ID: "app.matchslot.mobile.staging,app.matchslot.mobile", APPLE_SIGNIN_KEY: PEM })!;

describe("exchange, then verify against the identifier used", () => {
  it("the live app's code: verified for the live identifier", async () => {
    used = [];
    const ev = exchangeThenVerify(cfg, "app.matchslot.mobile", () => new Date());
    expect((await ev.exchange("C")).ok).toBe(true);
    await ev.verify("I");
    expect(used).toEqual(["app.matchslot.mobile"]);
  });
  it("no exchange (or a refused one) first: verification refuses without asking Apple", async () => {
    used = [];
    const ev = exchangeThenVerify(cfg, "x", () => new Date());
    expect(await ev.verify("I")).toEqual({ ok: false, code: "wrong_audience" });
    expect((await ev.exchange("C")).ok).toBe(false);
    expect(await ev.verify("I")).toEqual({ ok: false, code: "wrong_audience" });
    expect(used).toEqual([]);
  });
});
