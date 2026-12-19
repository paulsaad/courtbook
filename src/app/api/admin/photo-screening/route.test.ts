import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
let user: { id: string } | null = { id: "u1" }, isAdmin = true;
const units: number[] = [];
let unitAnswer: { data: unknown; error: unknown } = { data: true, error: null };
let limitAnswer: { data: unknown; error: { message: string } | null } = { data: null, error: null };
const claims: string[] = [];
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user } }) },
  rpc: async (fn: string) => (fn === "is_admin" ? { data: isAdmin, error: null } : { data: null, error: { message: "x" } }),
}) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({
  rpc: async (fn: string, a: { p_cap?: number; p_actor?: string }) => {
    if (fn === "claim_photo_upload") { claims.push(a.p_actor!); return limitAnswer; }
    if (fn === "take_photo_screening_unit") units.push(a.p_cap!);
    return unitAnswer;
  },
}) }));
let token: { ok: true; token: string } | { ok: false; why: string } = { ok: true, token: "t" };
const exchanged: (string | null)[] = [];
vi.mock("@/lib/playerPhoto/googleAuth", async (orig) => ({
  ...(await orig<typeof import("@/lib/playerPhoto/googleAuth")>()),
  federatedAccessToken: async (s: string | null) => { exchanged.push(s); return token; },
}));
let verdict: unknown = { outcome: "pass" };
const screened: Buffer[] = [];
vi.mock("@/lib/playerPhoto/screening", async (orig) => ({
  ...(await orig<typeof import("@/lib/playerPhoto/screening")>()),
  screenPhoto: async (b: Buffer) => { screened.push(b); return verdict; },
}));
vi.mock("@/app/api/player-photo/route", () => ({ SCREENINGS_PER_DAY: 500 }));
const { GET, POST } = await import("./route");

const SET = { GCP_PROJECT_NUMBER: "123456789012", GCP_WORKLOAD_IDENTITY_POOL_ID: "vercel", GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID: "vercel", GCP_SERVICE_ACCOUNT_EMAIL: "photo-screening-staging@proj-1.iam.gserviceaccount.com" };
const req = (method: string, h: Record<string, string> = {}, q = "") =>
  new Request(`https://staging.matchslot.app/api/admin/photo-screening${q}`, { method, headers: { "sec-fetch-site": "same-origin", "x-vercel-oidc-token": "oidc.jwt", ...(method === "POST" ? { origin: "https://staging.matchslot.app" } : {}), ...h } });
const body = async (r: Response) => JSON.parse(await r.text());

beforeEach(() => {
  user = { id: "u1" }; isAdmin = true; token = { ok: true, token: "t" }; verdict = { outcome: "pass" }; unitAnswer = { data: true, error: null };
  units.length = 0; screened.length = 0; exchanged.length = 0; claims.length = 0; limitAnswer = { data: null, error: null };
  for (const [k, v] of Object.entries(SET)) vi.stubEnv(k, v);
});

describe("admin photo screening readiness (WS3)", () => {
  it("the probe is limited per admin (10 an hour, with their own photo attempts): over it, no unit and no call", async () => {
    expect((await body(await POST(req("POST")))).vision).toBe("pass");
    expect(claims).toEqual(["u1"]);
    limitAnswer = { data: null, error: { message: "too_many_uploads" } };
    expect(await body(await POST(req("POST")))).toMatchObject({ vision: "rate_limited", ready: false });
    limitAnswer = { data: null, error: { message: "connection lost" } };
    expect((await body(await POST(req("POST")))).vision).toBe("limit_unavailable");
    expect(units).toEqual([500]); expect(screened.length).toBe(1);
  });
  it("concurrent probes: each claims and takes its own unit (the database serialises both); none is retried", async () => {
    const out = await Promise.all([1, 2, 3, 4, 5].map(() => POST(req("POST")).then(body)));
    expect(out.every((o) => o.vision === "pass")).toBe(true);
    expect(claims).toHaveLength(5); expect(units).toHaveLength(5); expect(screened).toHaveLength(5);
  });
  it("never discloses a setting, a token or the OIDC token, whatever the outcome", async () => {
    token = { ok: false, why: "sts_refused" };
    const texts = [await (await GET(req("GET"))).text()];
    token = { ok: true, token: "ya29.SECRET-ACCESS-TOKEN" };
    texts.push(await (await GET(req("GET"))).text(), await (await POST(req("POST"))).text(), await (await GET(req("GET", {}, "?probe=vision"))).text());
    for (const t of texts) {
      for (const v of [...Object.values(SET), "oidc.jwt", "ya29.SECRET-ACCESS-TOKEN", "123456789012", "photo-screening-staging"]) expect(t).not.toContain(v);
      expect(Object.keys(JSON.parse(t)).sort()).toEqual(expect.arrayContaining(["federation", "oidc_token", "ready", "settings"]));
    }
  });
  it("signed out, a player, another site: the same 404, nothing tried", async () => {
    user = null; expect((await GET(req("GET"))).status).toBe(404);
    user = { id: "u1" }; isAdmin = false; expect((await GET(req("GET"))).status).toBe(404);
    isAdmin = true; expect((await GET(req("GET", { "sec-fetch-site": "cross-site" }))).status).toBe(404);
    expect((await POST(req("POST", { origin: "https://evil.example" }))).status).toBe(404);
    expect(exchanged).toEqual([]); expect(units).toEqual([]); expect(screened).toEqual([]);
  });
  it("GET: settings set, OIDC token present, exchange ok → ready; no Vision call, no unit, never cached", async () => {
    const r = await GET(req("GET"));
    expect(await body(r)).toEqual({ settings: "set", oidc_token: "present", federation: "ok", ready: true });
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(exchanged).toEqual(["oidc.jwt"]); expect(units).toEqual([]); expect(screened).toEqual([]);
  });
  it("GET: each failing step is named, nothing more is tried", async () => {
    for (const k of Object.keys(SET)) vi.stubEnv(k, "");
    expect(await body(await GET(req("GET")))).toEqual({ settings: "off", oidc_token: "present", federation: "not_tried", ready: false });
    vi.stubEnv("GCP_PROJECT_NUMBER", "abc"); for (const [k, v] of Object.entries(SET)) if (k !== "GCP_PROJECT_NUMBER") vi.stubEnv(k, v);
    expect((await body(await GET(req("GET")))).settings).toBe("invalid");
    vi.stubEnv("GCP_PROJECT_NUMBER", SET.GCP_PROJECT_NUMBER);
    expect(await body(await GET(req("GET", { "x-vercel-oidc-token": "" })))).toEqual({ settings: "set", oidc_token: "absent", federation: "not_tried", ready: false });
    token = { ok: false, why: "sts_refused" };
    expect((await body(await GET(req("GET")))).federation).toBe("sts_refused");
    token = { ok: false, why: "iam_refused" };
    expect(await body(await GET(req("GET")))).toEqual({ settings: "set", oidc_token: "present", federation: "iam_refused", ready: false });
  });
  it("POST: one unit of the daily cap (500), then one SafeSearch call on a synthetic image → pass", async () => {
    expect(await body(await POST(req("POST")))).toEqual({ settings: "set", oidc_token: "present", federation: "ok", vision: "pass", ready: true });
    expect(units).toEqual([500]); expect(screened.length).toBe(1);
    expect(screened[0].subarray(0, 2).toString("hex")).toBe("ffd8");   // a JPEG
  });
  it("GET ?probe=vision from the address bar: the same probe; from another site: 404, nothing spent", async () => {
    expect(await body(await GET(req("GET", { "sec-fetch-site": "none" }, "?probe=vision")))).toMatchObject({ vision: "pass", ready: true });
    expect(units).toEqual([500]);
    expect((await GET(req("GET", { "sec-fetch-site": "cross-site" }, "?probe=vision"))).status).toBe(404);
    expect((await GET(req("GET", { "sec-fetch-site": "same-site" }, "?probe=vision"))).status).toBe(404);
    expect(units).toEqual([500]); expect(screened.length).toBe(1);
  });
  it("POST: the cap reached, or the exchange refused: no Vision call", async () => {
    unitAnswer = { data: false, error: null };
    expect((await body(await POST(req("POST")))).vision).toBe("cap_reached");
    token = { ok: false, why: "sts_refused" };
    expect((await body(await POST(req("POST")))).vision).toBe("not_tried");
    expect(screened).toEqual([]);
  });
  it("POST: Vision's answer as a code (unavailable with its reason, flagged)", async () => {
    verdict = { outcome: "unavailable", why: "http_403" };
    expect(await body(await POST(req("POST")))).toMatchObject({ vision: "unavailable:http_403", ready: false });
    verdict = { outcome: "flagged" };
    expect((await body(await POST(req("POST")))).vision).toBe("flagged");
  });
});
