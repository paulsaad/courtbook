import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

vi.mock("server-only", () => ({}));
const sharp = (await import("sharp")).default;
const S = await import("@/lib/playerPhoto/screening");
const { processPhoto } = await import("@/lib/playerPhoto/process");
const { screenDecision, screenPhoto, screeningRequest, screeningCopy, LIKELIHOODS, THRESHOLDS } = S;

const A = await import("@/lib/playerPhoto/googleAuth");
const ok = (ann: Record<string, unknown>) => JSON.stringify({ responses: [{ safeSearchAnnotation: ann }] });
const clean = { adult: "VERY_UNLIKELY", spoof: "UNLIKELY", medical: "VERY_LIKELY", violence: "UNLIKELY", racy: "POSSIBLE" };
// Keyless (7 Dec, §19): every Vision call authenticates through Workload Identity Federation. `fed` routes Google's
// token exchange (STS, then IAM Credentials) to fixed short-lived tokens and everything else to the Vision fake under test.
const CFG = A.federationConfig({ GCP_PROJECT_NUMBER: "123456789012", GCP_WORKLOAD_IDENTITY_POOL_ID: "vercel",
  GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID: "vercel", GCP_SERVICE_ACCOUNT_EMAIL: "photo-screening-staging@matchslot-screening.iam.gserviceaccount.com" })!;
const TOKEN = "sa-token-under-test";
function fed(vision: (u: string, init: RequestInit) => Promise<Response> | Response) {
  A.clearTokenCache();
  const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u === A.STS_ENDPOINT) return new Response(JSON.stringify({ access_token: "federated", token_type: "Bearer", expires_in: 3600 }), { status: 200 });
    if (u.startsWith(A.IAM_CREDENTIALS_BASE)) return new Response(JSON.stringify({ accessToken: TOKEN, expireTime: new Date(Date.now() + 3600_000).toISOString() }), { status: 200 });
    return vision(u, init ?? {});
  });
  return { federation: CFG, subjectToken: "vercel.oidc.subject", fetch: f as unknown as typeof fetch };
}

describe("screenDecision: thresholds", () => {
  it("a clean answer passes (medical and spoof are ignored)", () => {
    expect(screenDecision(200, ok(clean))).toEqual({ outcome: "pass" });
  });
  for (const [cat, limit] of Object.entries(THRESHOLDS)) {
    for (const v of LIKELIHOODS) {
      const refuse = LIKELIHOODS.indexOf(v) >= LIKELIHOODS.indexOf(limit);
      it(`${cat}=${v} → ${refuse ? "flagged" : "pass"}`, () => {
        expect(screenDecision(200, ok({ ...clean, [cat]: v }))).toEqual({ outcome: refuse ? "flagged" : "pass" });
      });
    }
  }
  it("a flagged result never names the category", () => {
    expect(Object.keys(screenDecision(200, ok({ ...clean, adult: "VERY_LIKELY" })))).toEqual(["outcome"]);
  });
});

describe("screenDecision: fail closed", () => {
  const refuses = (status: number, text: string) => expect(screenDecision(status, text).outcome).not.toBe("pass");
  for (const cat of ["adult", "violence", "racy"]) {
    it(`${cat} missing`, () => { const a: Record<string, unknown> = { ...clean }; delete a[cat]; refuses(200, ok(a)); });
    it(`${cat} = UNKNOWN`, () => refuses(200, ok({ ...clean, [cat]: "UNKNOWN" })));
    it(`${cat} = an unknown string`, () => refuses(200, ok({ ...clean, [cat]: "SOMEWHAT_LIKELY" })));
    it(`${cat} = lower case`, () => refuses(200, ok({ ...clean, [cat]: "very_unlikely" })));
    it(`${cat} = a number`, () => refuses(200, ok({ ...clean, [cat]: 1 })));
    it(`${cat} = null`, () => refuses(200, ok({ ...clean, [cat]: null })));
  }
  it("empty body", () => refuses(200, ""));
  it("malformed JSON", () => refuses(200, "{\"responses\": ["));
  it("JSON null / array / string", () => { refuses(200, "null"); refuses(200, "[]"); refuses(200, "\"ok\""); });
  it("a top-level error", () => refuses(200, JSON.stringify({ error: { code: 7 }, responses: [{ safeSearchAnnotation: clean }] })));
  it("a per-image error, even with an annotation", () =>
    refuses(200, JSON.stringify({ responses: [{ error: { code: 3 }, safeSearchAnnotation: clean }] })));
  it("no annotation", () => refuses(200, JSON.stringify({ responses: [{}] })));
  it("no responses / zero / two responses", () => {
    refuses(200, "{}");
    refuses(200, JSON.stringify({ responses: [] }));
    refuses(200, JSON.stringify({ responses: [{ safeSearchAnnotation: clean }, { safeSearchAnnotation: clean }] }));
  });
  for (const status of [400, 401, 403, 404, 429, 500, 502, 503, 504, 201, 204, 302]) {
    it(`HTTP ${status}, even with a clean body`, () => {
      expect(screenDecision(status, ok(clean))).toEqual({ outcome: "unavailable", why: `http_${status}` });
    });
  }
});

describe("screeningRequest: privacy", () => {
  it("exactly one image and the one feature SAFE_SEARCH_DETECTION", () => {
    const r = screeningRequest(Buffer.from("abc"));
    expect(r.requests).toHaveLength(1);
    expect(r.requests[0].features).toEqual([{ type: "SAFE_SEARCH_DETECTION" }]);
    expect(Object.keys(r.requests[0]).sort()).toEqual(["features", "image"]);
    expect(Object.keys(r.requests[0].image)).toEqual(["content"]);   // inline bytes only: never a URL to fetch
    expect(r.requests[0].image.content).toBe(Buffer.from("abc").toString("base64"));
  });
});

describe("screenPhoto", () => {
  const img = Buffer.from("image-bytes");
  const answer = (status: number, text: string) => vi.fn(async () => new Response(text, { status }));
  const visionCalls = (v: ReturnType<typeof vi.fn>) => v.mock.calls as unknown as [string, RequestInit][];

  it("not set up (no federation): not_configured, and nothing is sent; an API key in the environment changes nothing", async () => {
    const f = vi.fn(async () => new Response(ok(clean), { status: 200 }));
    const saved = { ...process.env };
    try {
      for (const k of A.FEDERATION_KEYS) delete process.env[k];
      process.env.PHOTO_SCREENING_KEY = "AIza-" + "k".repeat(34);   // a leftover key is ignored, never used
      expect(await screenPhoto(img, { fetch: f as unknown as typeof fetch })).toEqual({ outcome: "not_configured" });
      expect(await screenPhoto(img, { federation: null, fetch: f as unknown as typeof fetch })).toEqual({ outcome: "not_configured" });
    } finally { process.env = saved; }
    expect(f).not.toHaveBeenCalled();
  });

  it("one POST to the Vision endpoint with the short-lived Bearer token, never an API key; body = one image x one feature", async () => {
    const v = answer(200, ok(clean));
    expect(await screenPhoto(img, fed(v))).toEqual({ outcome: "pass" });
    expect(v).toHaveBeenCalledTimes(1);
    const [url, init] = visionCalls(v)[0];
    expect(url).toBe("https://vision.googleapis.com/v1/images:annotate");
    expect(init.method).toBe("POST");
    const h = init.headers as Record<string, string>;
    expect(h.authorization).toBe(`Bearer ${TOKEN}`);
    expect(h["x-goog-api-key"]).toBeUndefined();
    expect(url).not.toContain("key=");
    expect(init.redirect).toBe("error");
    expect(JSON.parse(String(init.body))).toEqual(screeningRequest(img));
    expect(String(init.body)).not.toMatch(/FACE|LABEL|TEXT_DETECTION|LOGO|WEB_DETECTION|OBJECT/);
  });

  it("flagged and unreadable answers come back as refusals; no retry", async () => {
    const v1 = answer(200, ok({ ...clean, adult: "LIKELY" }));
    expect(await screenPhoto(img, fed(v1))).toEqual({ outcome: "flagged" });
    const v2 = answer(200, "not json");
    expect((await screenPhoto(img, fed(v2))).outcome).toBe("unreadable");
    const v3 = answer(503, "");
    expect(await screenPhoto(img, fed(v3))).toEqual({ outcome: "unavailable", why: "http_503" });
    for (const v of [v1, v2, v3]) expect(v).toHaveBeenCalledTimes(1);
  });

  it("a slow provider → timeout after the limit, the request aborted", async () => {
    let signal: AbortSignal | undefined;
    const v = (_u: string, init: RequestInit) => new Promise<Response>((_r, reject) => {
      signal = init.signal ?? undefined;
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
    const t0 = Date.now();
    expect(await screenPhoto(img, { ...fed(v), timeoutMs: 50 })).toEqual({ outcome: "unavailable", why: "timeout" });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(signal?.aborted).toBe(true);
  });

  it("a network error → unavailable, never thrown", async () => {
    expect(await screenPhoto(img, fed(() => { throw new TypeError("fetch failed"); }))).toEqual({ outcome: "unavailable", why: "network" });
  });

  it("a body that cannot be read → unavailable", async () => {
    const v = () => ({ status: 200, text: async () => { throw new Error("reset"); } }) as unknown as Response;
    expect((await screenPhoto(img, fed(v))).outcome).toBe("unavailable");
  });

  it("an outcome never carries the image, the token or the provider's text", async () => {
    const v = answer(200, JSON.stringify({ responses: [{ error: { message: "secret detail" } }] }));
    const out = JSON.stringify(await screenPhoto(img, fed(v)));
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain("secret detail");
    expect(out).not.toContain(img.toString("base64"));
  });
});

describe("screeningCopy: the same crop as the stored photo, at most 640 px, never enlarged", () => {
  // four coloured quadrants, so a different crop or orientation shows up in the corners
  async function quadrants(w: number, h: number, orientation?: number) {
    const half = (c: [number, number, number], ww: number, hh: number) =>
      sharp({ create: { width: ww, height: hh, channels: 3, background: { r: c[0], g: c[1], b: c[2] } } }).png().toBuffer();
    const [a, b, c, d] = await Promise.all([
      half([255, 0, 0], Math.ceil(w / 2), Math.ceil(h / 2)), half([0, 255, 0], Math.floor(w / 2), Math.ceil(h / 2)),
      half([0, 0, 255], Math.ceil(w / 2), Math.floor(h / 2)), half([255, 255, 0], Math.floor(w / 2), Math.floor(h / 2)),
    ]);
    let img = sharp({ create: { width: w, height: h, channels: 3, background: "#000" } }).composite([
      { input: a, left: 0, top: 0 }, { input: b, left: Math.ceil(w / 2), top: 0 },
      { input: c, left: 0, top: Math.ceil(h / 2) }, { input: d, left: Math.ceil(w / 2), top: Math.ceil(h / 2) },
    ]).jpeg({ quality: 95 });
    if (orientation) img = img.withMetadata({ orientation });
    return img.toBuffer();
  }
  const corners = async (buf: Buffer) => {
    const { data, info } = await sharp(buf).resize(8, 8, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => Array.from(data.subarray((y * 8 + x) * info.channels, (y * 8 + x) * info.channels + 3));
    return [px(1, 1), px(6, 1), px(1, 6), px(6, 6)];
  };
  const close = (a: number[][], b: number[][]) => a.every((p, i) => p.every((v, j) => Math.abs(v - b[i][j]) < 40));

  for (const [w, h, side] of [[2000, 1000, 640], [1000, 2000, 640], [900, 900, 640], [300, 500, 300], [500, 300, 300], [200, 200, 200]] as const) {
    it(`${w}x${h} → ${side}x${side}, same corners as the stored 256 px photo`, async () => {
      const input = await quadrants(w, h);
      const copy = await screeningCopy(input);
      expect(copy?.side).toBe(side);
      const m = await sharp(copy!.jpeg).metadata();
      expect([m.width, m.height, m.format]).toEqual([side, side, "jpeg"]);
      const stored = await processPhoto(input);
      expect(stored.ok).toBe(true);
      if (stored.ok) expect(close(await corners(copy!.jpeg), await corners(stored.webp))).toBe(true);
    });
  }

  it("applies the EXIF orientation exactly as the stored photo does, and carries no metadata", async () => {
    const input = await quadrants(800, 400, 6);
    const copy = await screeningCopy(input);
    const stored = await processPhoto(input);
    expect(stored.ok).toBe(true);
    if (stored.ok) expect(close(await corners(copy!.jpeg), await corners(stored.webp))).toBe(true);
    const m = await sharp(copy!.jpeg).metadata();
    expect(m.exif).toBeUndefined();
    expect(m.orientation).toBeUndefined();
  });

  it("undecodable input → null", async () => {
    expect(await screeningCopy(Buffer.from("not an image"))).toBeNull();
  });
});

describe("static guards", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
  const src = files("src").map((p) => [p, readFileSync(p, "utf8")] as const);

  it("no face detection or other Vision feature anywhere in the website code", () => {
    for (const [p, text] of src) expect(`${p}: ${/FACE_DETECTION|LANDMARK_DETECTION|LABEL_DETECTION|TEXT_DETECTION|WEB_DETECTION|OBJECT_LOCALIZATION/.test(text)}`).toBe(`${p}: false`);
  });

  it("Vision is called from screening.ts only", () => {
    const callers = src.filter(([, t]) => t.includes("vision.googleapis.com")).map(([p]) => p);
    expect(callers).toEqual([join("src", "lib", "playerPhoto", "screening.ts")]);
  });

  it("only the upload route and the admins' readiness check use the screening module", () => {
    const importers = src.filter(([p, t]) => !p.endsWith("screening.ts") && !p.endsWith(".test.ts") && /playerPhoto\/screening/.test(t)).map(([p]) => p).sort();
    // WS3 (19 Dec): the readiness check calls Google once, on a built-in synthetic image, for an admin, after taking a unit
    // of the same daily cap (its own tests: src/app/api/admin/photo-screening/route.test.ts)
    expect(importers).toEqual([join("src", "app", "api", "admin", "photo-screening", "route.ts"), join("src", "app", "api", "player-photo", "route.ts")]);
  });

  it("in the route, the provider is called only after the claim and the cap, and publication only after a pass", () => {
    const route = readFileSync(join("src", "app", "api", "player-photo", "route.ts"), "utf8");
    const at = (s: string) => { const i = route.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
    expect(at('rpc("claim_photo_screening"')).toBeLessThan(at("processPhoto(input)"));
    expect(at("processPhoto(input)")).toBeLessThan(at('rpc("take_photo_screening_unit"'));
    expect(at('rpc("take_photo_screening_unit"')).toBeLessThan(at("await screenPhoto(copy.jpeg, { subjectToken"));
    expect(at('verdict.outcome !== "pass"')).toBeLessThan(at('rpc("publish_player_photo"'));
    expect(route.split("screenPhoto(").length - 1).toBe(1);
    expect(route.split('rpc("publish_player_photo"').length - 1).toBe(1);
    expect(route).not.toContain('rpc("set_player_photo"');
    for (const [p, t] of src) if (!p.endsWith(join("player-photo", "route.ts"))) expect(`${p}: ${t.includes("publish_player_photo")}`).toBe(`${p}: false`);
  });
});

describe("keyless (7 Dec, §19): no API-key path exists in the website", () => {
  it("no source file reads PHOTO_SCREENING_KEY or sends x-goog-api-key", () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(p); } };
    walk("src");
    const hits = files.filter((f) => /PHOTO_SCREENING_KEY|x-goog-api-key|[?&]key=/.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
