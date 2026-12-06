import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));
vi.mock("sharp", () => ({ default: vi.fn() }));
const A = await import("./googleAuth");
const S = await import("./screening");
const { federationConfig, federationSetting, federatedAccessToken, audienceOf, clearTokenCache, STS_ENDPOINT, IAM_CREDENTIALS_BASE } = A;

const ENV = {
  GCP_PROJECT_NUMBER: "123456789012",
  GCP_WORKLOAD_IDENTITY_POOL_ID: "vercel",
  GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID: "vercel",
  GCP_SERVICE_ACCOUNT_EMAIL: "photo-screening-staging@matchslot-screening.iam.gserviceaccount.com",
};
const CFG = federationConfig(ENV)!;
const SUBJECT = "eyJ.vercel.subject";
const json = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const inOneHour = (now: number) => new Date(now + 3600_000).toISOString();

/** A fake Google: STS then IAM Credentials, then Vision; answers per host, records every call. */
function google(opts: { sts?: Response | (() => Response); iam?: Response | (() => Response); vision?: Response; now?: number } = {}) {
  const now = opts.now ?? Date.parse("2026-12-06T10:00:00Z");
  const calls: { url: string; init: RequestInit }[] = [];
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url); calls.push({ url: u, init: init ?? {} });
    if (u === STS_ENDPOINT) return typeof opts.sts === "function" ? opts.sts() : opts.sts ?? json(200, { access_token: "federated-1", token_type: "Bearer", expires_in: 3600 });
    if (u.startsWith(IAM_CREDENTIALS_BASE)) return typeof opts.iam === "function" ? opts.iam() : opts.iam ?? json(200, { accessToken: "sa-token-1", expireTime: inOneHour(now) });
    return opts.vision ?? json(200, { responses: [{ safeSearchAnnotation: { adult: "VERY_UNLIKELY", violence: "VERY_UNLIKELY", racy: "UNLIKELY", spoof: "UNLIKELY", medical: "UNLIKELY" } }] });
  });
  return { f: f as unknown as typeof fetch, calls, now };
}
beforeEach(() => clearTokenCache());

describe("federationConfig: all four settings, well-formed, or nothing", () => {
  it("complete and well-formed", () => {
    expect(CFG).toEqual({ projectNumber: "123456789012", poolId: "vercel", providerId: "vercel", serviceAccount: ENV.GCP_SERVICE_ACCOUNT_EMAIL });
    expect(audienceOf(CFG)).toBe("//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel/providers/vercel");
  });
  it("missing or malformed → not set up (never half-used)", () => {
    for (const k of Object.keys(ENV)) expect(federationConfig({ ...ENV, [k]: undefined })).toBeNull();
    expect(federationConfig({ ...ENV, GCP_PROJECT_NUMBER: "my-project" })).toBeNull();          // the NUMBER, not the id
    expect(federationConfig({ ...ENV, GCP_WORKLOAD_IDENTITY_POOL_ID: "Vercel" })).toBeNull();
    expect(federationConfig({ ...ENV, GCP_SERVICE_ACCOUNT_EMAIL: "someone@gmail.com" })).toBeNull();
    expect(federationConfig({})).toBeNull();
  });
});

describe("federationSetting: once selected, never silently falls back (review of #288, finding 4)", () => {
  it("none of the four present (or all blank): off, the key path applies", () => {
    expect(federationSetting({})).toEqual({ mode: "off" });
    expect(federationSetting({ GCP_PROJECT_NUMBER: " ", GCP_SERVICE_ACCOUNT_EMAIL: "" })).toEqual({ mode: "off" });
  });
  it("all four well-formed: federation", () => {
    expect(federationSetting(ENV)).toEqual({ mode: "federation", config: CFG });
  });
  it("any one present but the set partial or malformed: invalid", () => {
    for (const k of Object.keys(ENV)) expect(federationSetting({ ...ENV, [k]: undefined })).toEqual({ mode: "invalid" });
    expect(federationSetting({ GCP_SERVICE_ACCOUNT_EMAIL: ENV.GCP_SERVICE_ACCOUNT_EMAIL })).toEqual({ mode: "invalid" });
    expect(federationSetting({ ...ENV, GCP_PROJECT_NUMBER: "my-project" })).toEqual({ mode: "invalid" });
  });
});

describe("federatedAccessToken", () => {
  it("exchanges the Vercel token at STS, impersonates the one service account for 1 h, returns its token", async () => {
    const g = google();
    expect(await federatedAccessToken(SUBJECT, CFG, { fetch: g.f, now: () => g.now })).toEqual({ ok: true, token: "sa-token-1" });
    expect(g.calls.map((c) => c.url)).toEqual([STS_ENDPOINT, `${IAM_CREDENTIALS_BASE}${encodeURIComponent(ENV.GCP_SERVICE_ACCOUNT_EMAIL)}:generateAccessToken`]);
    const form = new URLSearchParams(String(g.calls[0].init.body));
    expect(Object.fromEntries(form)).toEqual({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange", audience: audienceOf(CFG), scope: "https://www.googleapis.com/auth/cloud-platform",
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token", subject_token: SUBJECT, subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    });
    expect((g.calls[1].init.headers as Record<string, string>).authorization).toBe("Bearer federated-1");
    expect(JSON.parse(String(g.calls[1].init.body))).toEqual({ scope: ["https://www.googleapis.com/auth/cloud-platform"], lifetime: "3600s" });
    for (const c of g.calls) { expect(c.init.redirect).toBe("error"); expect(c.url).not.toContain(SUBJECT); }
  });
  it("the token is reused (no new exchange) for up to 50 minutes, then renewed", async () => {
    let t = Date.parse("2026-12-06T10:00:00Z");
    const g = google({ iam: () => json(200, { accessToken: `sa-token-${t}`, expireTime: inOneHour(t) }) });
    const first = await federatedAccessToken(SUBJECT, CFG, { fetch: g.f, now: () => t });
    t += 49 * 60_000;
    expect(await federatedAccessToken(SUBJECT, CFG, { fetch: g.f, now: () => t })).toEqual(first);
    expect(g.calls).toHaveLength(2);
    t += 2 * 60_000;
    const renewed = await federatedAccessToken(SUBJECT, CFG, { fetch: g.f, now: () => t });
    expect(renewed).not.toEqual(first);
    expect(g.calls).toHaveLength(4);
  });
  it("a token with less than 5 minutes of life is never cached", async () => {
    const now = Date.parse("2026-12-06T10:00:00Z");
    const g = google({ iam: json(200, { accessToken: "short", expireTime: new Date(now + 4 * 60_000).toISOString() }), now });
    await federatedAccessToken(SUBJECT, CFG, { fetch: g.f, now: () => now });
    await federatedAccessToken(SUBJECT, CFG, { fetch: g.f, now: () => now });
    expect(g.calls).toHaveLength(4);
  });
  it("every failure is an outcome, never a throw; nothing is cached", async () => {
    const cases: [Parameters<typeof google>[0], string][] = [
      [{ sts: json(400, { error: "invalid_grant" }) }, "sts_refused"],
      [{ sts: json(403, "") }, "sts_refused"],
      [{ sts: json(503, "") }, "sts_unavailable"],
      [{ sts: json(429, "") }, "sts_unavailable"],
      [{ sts: json(200, "not json") }, "sts_unreadable"],
      [{ sts: json(200, { token_type: "Bearer" }) }, "sts_unreadable"],
      [{ iam: json(403, { error: { status: "PERMISSION_DENIED" } }) }, "iam_refused"],
      [{ iam: json(500, "") }, "iam_unavailable"],
      [{ iam: json(200, { accessToken: "x" }) }, "iam_unreadable"],
      [{ iam: json(200, { expireTime: "2026-12-06T11:00:00Z" }) }, "iam_unreadable"],
    ];
    for (const [opts, why] of cases) {
      clearTokenCache();
      const g = google(opts);
      expect(await federatedAccessToken(SUBJECT, CFG, { fetch: g.f, now: () => g.now })).toEqual({ ok: false, why });
    }
    const thrown = vi.fn(async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
    expect(await federatedAccessToken(SUBJECT, CFG, { fetch: thrown })).toEqual({ ok: false, why: "sts_unavailable" });
  });
  it("no Vercel token (not on Vercel, or the header absent): refused without calling Google", async () => {
    const g = google();
    for (const s of [null, undefined, "", "   "]) expect(await federatedAccessToken(s, CFG, { fetch: g.f })).toEqual({ ok: false, why: "no_subject_token" });
    expect(g.calls).toHaveLength(0);
  });
  it("a hung STS call times out (3 s by default) as unavailable", async () => {
    const hung = vi.fn((_u: unknown, init?: RequestInit) => new Promise<Response>((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
    expect(await federatedAccessToken(SUBJECT, CFG, { fetch: hung, timeoutMs: 20 })).toEqual({ ok: false, why: "sts_unavailable" });
  });
});

describe("screenPhoto with federation", () => {
  const img = Buffer.from("image-bytes");
  it("when set up, Vision gets the short-lived Bearer token and NEVER the API key, even if one exists", async () => {
    const g = google();
    expect(await S.screenPhoto(img, { federation: CFG, subjectToken: SUBJECT, key: "AIza-a-long-enough-api-key-123", fetch: g.f })).toEqual({ outcome: "pass" });
    const vision = g.calls.find((c) => c.url === S.SCREENING_ENDPOINT)!;
    const h = vision.init.headers as Record<string, string>;
    expect(h.authorization).toBe("Bearer sa-token-1");
    expect(h["x-goog-api-key"]).toBeUndefined();
  });
  it("a federation failure refuses the photo (fail closed) without calling Vision", async () => {
    const g = google({ sts: json(400, "") });
    expect(await S.screenPhoto(img, { federation: CFG, subjectToken: SUBJECT, fetch: g.f })).toEqual({ outcome: "unavailable", why: "auth_sts_refused" });
    expect(g.calls.some((c) => c.url === S.SCREENING_ENDPOINT)).toBe(false);
  });
  it("selected but invalid (partial or malformed settings): refused, and the API key is NOT used instead; nothing is sent", async () => {
    const g = google();
    expect(await S.screenPhoto(img, { federation: "invalid", key: "AIza-a-long-enough-api-key-123", fetch: g.f })).toEqual({ outcome: "unavailable", why: "auth_config_invalid" });
    expect(g.calls).toHaveLength(0);
    const saved = { ...process.env };
    try {
      process.env.PHOTO_SCREENING_KEY = "AIza-a-long-enough-api-key-123";
      process.env.GCP_SERVICE_ACCOUNT_EMAIL = ENV.GCP_SERVICE_ACCOUNT_EMAIL;   // one of four: selected, invalid
      for (const k of ["GCP_PROJECT_NUMBER", "GCP_WORKLOAD_IDENTITY_POOL_ID", "GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID"]) delete process.env[k];
      expect(await S.screenPhoto(img, { fetch: g.f })).toEqual({ outcome: "unavailable", why: "auth_config_invalid" });
      expect(g.calls).toHaveLength(0);
    } finally { process.env = saved; }
  });
  it("not set up: the key path is unchanged; neither set up: not_configured", async () => {
    const g = google();
    expect(await S.screenPhoto(img, { federation: null, key: "AIza-a-long-enough-api-key-123", fetch: g.f })).toEqual({ outcome: "pass" });
    expect(g.calls.map((c) => c.url)).toEqual([S.SCREENING_ENDPOINT]);
    expect(await S.screenPhoto(img, { federation: null, key: "", fetch: g.f })).toEqual({ outcome: "not_configured" });
  });
});

describe("static guard: Google's hosts are reached from one file each", () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p); } };
  walk("src");
  const using = (host: string) => files.filter((f) => readFileSync(f, "utf8").includes(host)).sort();
  it("STS and IAM Credentials only in googleAuth.ts; Vision only in screening.ts", () => {
    expect(using("sts.googleapis.com")).toEqual(["src/lib/playerPhoto/googleAuth.ts"]);
    expect(using("iamcredentials.googleapis.com")).toEqual(["src/lib/playerPhoto/googleAuth.ts"]);
    expect(using("vision.googleapis.com")).toEqual(["src/lib/playerPhoto/screening.ts"]);
  });
  it("the Vercel token is read in one place only: the upload route, from its own request", () => {
    expect(using("x-vercel-oidc-token").filter((f) => !f.endsWith("googleAuth.ts"))).toEqual(["src/app/api/player-photo/route.ts"]);
  });
});
