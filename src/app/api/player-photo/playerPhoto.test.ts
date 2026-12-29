// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import sharp from "sharp";

/**
 * Player photo (DRAFT): the re-encode, the byte helpers, and both routes against mock Supabase clients that record
 * which client ran which call. The database rules themselves are tested in supabase/tests/photo/player_photos.sh.
 */
vi.mock("server-only", () => ({}));
type Call = { client: "user" | "service" | "app"; fn: string; args?: unknown };
let calls: Call[];
let user: { id: string } | null;
let userRpc: Record<string, { data?: unknown; error?: { message: string; code?: string } | null }>;
let serviceRpc: Record<string, { data?: unknown; error?: { message: string; code?: string } | null }>;
// the app's caller: the token TOKEN belongs to appUser (null = Supabase Auth refuses it: expired, revoked or forged)
let appUser: { id: string } | null;
let appRpc: Record<string, { data?: unknown; error?: { message: string; code?: string } | null }>;
let authAsked: number;
const TOKEN = "aaaa.bbbb.cccc";
let appRefused: "blocked" | "unknown" | null = null;   // what the database said of an account Auth accepts
vi.mock("@/lib/supabase/bearer", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/supabase/bearer")>();
  return {
    ...real,
    // the real header parsing; only the Auth server's answer is simulated
    bearerOrRefusal: async (request: Request) => {
      const token = real.bearerToken(request.headers.get("authorization"));
      if (!token) return { refused: "signed_out" as const };
      authAsked++;
      if (appRefused) return { refused: appRefused };
      if (token !== TOKEN || !appUser) return { refused: "signed_out" as const };
      return {
        userId: appUser.id,
        player: { rpc: async (fn: string, args?: unknown) => { calls.push({ client: "app", fn, args }); return { data: null, error: null, ...(appRpc[fn] ?? {}) }; } },
      };
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc: async (fn: string, args?: unknown) => { calls.push({ client: "user", fn, args }); return { data: null, error: null, ...(userRpc[fn] ?? {}) }; },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args?: unknown) => { calls.push({ client: "service", fn, args }); return { data: null, error: null, ...(serviceRpc[fn] ?? {}) }; },
  }),
}));

// #222: the provider is never called in tests; its verdict is set per test (the decision rule itself is tested in
// src/lib/playerPhoto/screening.test.ts). The copy it receives is recorded.
type Verdict = import("@/lib/playerPhoto/screening").ScreenOutcome;
let verdict: Verdict;
let screened: Buffer[];
vi.mock("@/lib/playerPhoto/screening", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/playerPhoto/screening")>()),
  screenPhoto: async (copy: Buffer) => { calls.push({ client: "app", fn: "PROVIDER" }); screened.push(copy); return verdict; },
}));
let reported: { key: string; code?: unknown }[];
vi.mock("@/lib/report", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/report")>()),
  report: async (key: string, _area: string, detail: { code?: unknown } = {}) => { reported.push({ key, code: detail.code }); },
}));

const { processPhoto } = await import("@/lib/playerPhoto/process");
const shared = await import("@/lib/playerPhoto/shared");
const upload = await import("./route");
const view = await import("./[id]/route");
const evidence = await import("../admin/photo-evidence/[id]/route");
const pending = await import("./pending/route");
const review = await import("../admin/photo-review/[profile]/[version]/route");

const ME = "a0000000-0000-4000-8000-00000000000a";
const OTHER = "b0000000-0000-4000-8000-00000000000b";
const SITE = "https://courtbook.example";

async function jpegWithGps(w = 1200, h = 900) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 60, b: 40 } } })
    .jpeg()
    .withExifMerge({ IFD0: { Make: "TestPhone", Copyright: "secret-owner" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "34/1 15/1 0/1" } })
    .toBuffer();
}
async function noise(w: number, h: number) {
  const raw = Buffer.alloc(w * h * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) >>> 24;
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}
function form(file: Blob | string | null, headers: Record<string, string> = { origin: SITE, "sec-fetch-site": "same-origin" }) {
  const body = new FormData();
  if (file !== null) body.append("file", file as Blob);
  return new Request(`${SITE}/api/player-photo`, { method: "POST", headers, body });
}

const OK_RPCS = () => ({ claim_photo_screening: { data: 7 }, take_photo_screening_unit: { data: true }, publish_player_photo: { data: 3 } });
const FULL = ["service:claim_photo_screening", "service:take_photo_screening_unit", "app:PROVIDER", "service:publish_player_photo"];
beforeEach(() => { calls = []; user = { id: ME }; userRpc = {}; serviceRpc = OK_RPCS(); appUser = { id: OTHER }; appRpc = {}; authAsked = 0; verdict = { outcome: "pass" }; screened = []; reported = []; });

describe("processPhoto", () => {
  it("re-encodes to a 256 px square WebP with no EXIF (GPS and owner gone)", async () => {
    const input = await jpegWithGps();
    expect((await sharp(input).metadata()).exif).toBeDefined();         // the control: the input does carry EXIF
    const r = await processPhoto(input);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const meta = await sharp(r.webp).metadata();
    expect(meta.format).toBe("webp");
    expect([meta.width, meta.height]).toEqual([256, 256]);
    expect(meta.exif).toBeUndefined();
    expect(r.webp.includes(Buffer.from("secret-owner"))).toBe(false);
    expect(r.webp.byteLength).toBeLessThanOrEqual(shared.PHOTO.maxOutput);
  });
  it("starts with RIFF…WEBP, which the table checks", async () => {
    const r = await processPhoto(await jpegWithGps(300, 300));
    if (!r.ok) throw new Error("expected ok");
    expect(r.webp.subarray(0, 4).toString()).toBe("RIFF");
    expect(r.webp.subarray(8, 12).toString()).toBe("WEBP");
  });
  it("a noisy photo still fits under the cap", async () => {
    const r = await processPhoto(await noise(1024, 1024));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.webp.byteLength).toBeLessThanOrEqual(shared.PHOTO.maxOutput);
  });
  it("a renamed non-image is refused", async () => {
    expect(await processPhoto(Buffer.from("%PDF-1.4 not a photo at all"))).toEqual({ ok: false, reason: "not_image" });
  });
  it("an input over the upload cap (4 MB) is refused before decoding", async () => {
    expect(await processPhoto(Buffer.alloc(shared.PHOTO.maxInput + 1))).toEqual({ ok: false, reason: "too_large" });
  });
});

describe("the body is measured before it is parsed (review 3 Dec)", () => {
  const raw = (body: BodyInit | null, headers: Record<string, string>) =>
    upload.POST(new Request(`${SITE}/api/player-photo`, { method: "POST", headers: { origin: SITE, "sec-fetch-site": "same-origin", ...headers }, body, duplex: "half" } as RequestInit));
  it("a declared length over the cap is refused (413) without reading or counting anything", async () => {
    const res = await raw("x", { "content-type": "multipart/form-data; boundary=b", "content-length": String(shared.PHOTO.maxBody + 1) });
    expect(res.status).toBe(413);
    expect(calls).toEqual([]);
  });
  it("a body larger than the cap with no or a false length is cut off at the cap (413), never parsed", async () => {
    let sent = 0;
    const endless = new ReadableStream({ pull(c) { sent += 65536; c.enqueue(new Uint8Array(65536)); if (sent > 50 * 1024 * 1024) c.close(); } });
    const res = await raw(endless, { "content-type": "multipart/form-data; boundary=b" });
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(shared.PHOTO.maxBody + 3 * 65536);   // stopped reading at the cap, not 50 MB
    expect(calls).toEqual([]);
  });
  it("malformed multipart, or not multipart at all, is 400 and nothing is counted", async () => {
    expect((await raw("--b\r\ngarbage", { "content-type": "multipart/form-data; boundary=b" })).status).toBe(400);
    expect((await raw("{}", { "content-type": "application/json" })).status).toBe(400);
    expect(calls).toEqual([]);
  });
  it("a photo just under the limit still fits in the body cap with its multipart wrapping", async () => {
    expect(shared.PHOTO.maxBody).toBeLessThan(4.5 * 1000 * 1000);   // under Vercel's function body ceiling
    expect(shared.PHOTO.maxBody - shared.PHOTO.maxInput).toBeGreaterThanOrEqual(64 * 1024);
  });
});

describe("formats: decided by the bytes, only JPEG, PNG and WebP (WP2.2)", () => {
  const pic = (fmt: "png" | "webp" | "jpeg" | "gif" | "tiff") => sharp({ create: { width: 300, height: 200, channels: 3, background: { r: 10, g: 120, b: 60 } } })[fmt]().toBuffer();
  it.each(["jpeg", "png", "webp"] as const)("%s is accepted and becomes a 256 px WebP", async (fmt) => {
    const r = await processPhoto(await pic(fmt));
    expect(r.ok).toBe(true);
    if (r.ok) expect((await sharp(r.webp).metadata()).format).toBe("webp");
  });
  it.each(["gif", "tiff"] as const)("%s is refused, though the library could read it", async (fmt) => {
    expect(await processPhoto(await pic(fmt))).toEqual({ ok: false, reason: "not_image" });
  });
  it("an SVG is refused before it is rendered (even a tiny, valid one)", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="red"/></svg>');
    expect((await sharp(svg).metadata()).format).toBe("svg");                     // the control: the library would read it
    expect(await processPhoto(svg)).toEqual({ ok: false, reason: "not_image" });
  });
  it("a PNG renamed .jpg and sent as image/jpeg is judged by its bytes (accepted as PNG); a text file named .png is refused", async () => {
    const res = await upload.POST(form(new File([new Uint8Array(await pic("png"))], "x.jpg", { type: "image/jpeg" })));
    expect(res.status).toBe(200);
    calls = [];
    const bad = await upload.POST(form(new File(["GIF89a not really"], "x.png", { type: "image/png" })));
    expect(bad.status).toBe(415);
  });
  it("an animated WebP keeps one frame (no animation is stored)", async () => {
    const frames = await sharp({ create: { width: 64, height: 128, channels: 3, background: "#123456" } }).webp().toBuffer();
    const anim = await sharp(frames, { pages: -1 }).webp({ loop: 0 }).toBuffer();
    const r = await processPhoto(anim);
    expect(r.ok).toBe(true);
    if (r.ok) expect((await sharp(r.webp).metadata()).pages ?? 1).toBe(1);
  });
  it("a form field naming another player is ignored: the photo is always the caller's", async () => {
    const body = new FormData();
    body.append("file", new File([new Uint8Array(await pic("png"))], "x.png", { type: "image/png" }));
    body.append("profile_id", OTHER); body.append("p_actor", OTHER);
    const res = await upload.POST(new Request(`${SITE}/api/player-photo`, { method: "POST", headers: { origin: SITE, "sec-fetch-site": "same-origin" }, body }));
    expect(res.status).toBe(200);
    const withActor = calls.filter((c) => c.client === "service" && c.fn !== "take_photo_screening_unit");   // the cap names nobody
    expect(withActor.length).toBe(2);
    expect(withActor.every((c) => (c.args as { p_actor: string }).p_actor === ME)).toBe(true);
  });
});

describe("pixel limit (decompression bomb)", () => {
  it("a small file holding a valid image just over the pixel limit is refused, not decoded", async () => {
    const { MAX_INPUT_PIXELS } = await import("@/lib/playerPhoto/process");
    const w = 7000, h = Math.ceil(MAX_INPUT_PIXELS / w) + 10;      // just over the limit
    const bomb = await sharp(Buffer.alloc(w * h), { raw: { width: w, height: h, channels: 1 } }).png({ compressionLevel: 9 }).toBuffer();
    expect(bomb.byteLength).toBeLessThan(PHOTO_MAX_INPUT());          // passes the byte cap: only the pixel limit stops it
    expect(await processPhoto(bomb)).toEqual({ ok: false, reason: "not_image" });
  }, 30_000);
  it("an image just under the limit is accepted (the limit is not set too low)", async () => {
    const r = await processPhoto(await sharp(Buffer.alloc(4000 * 3000), { raw: { width: 4000, height: 3000, channels: 1 } }).png().toBuffer());
    expect(r.ok).toBe(true);
  }, 30_000);
});
const PHOTO_MAX_INPUT = () => shared.PHOTO.maxInput;

describe("browser shrink sizes", () => {
  it.each([[4032, 3024, 1024, 768], [3024, 4032, 768, 1024], [800, 600, 800, 600], [5000, 10, 1024, 2]])(
    "%i×%i → %i×%i (longer side ≤ 1024, never enlarged)", async (w, h, ew, eh) => {
      const { scaledSize } = await import("@/lib/playerPhoto/shrink");
      expect(scaledSize(w, h)).toEqual({ width: ew, height: eh });
    });
});

describe("byte helpers", () => {
  it("bytea round trip", () => {
    const b = Buffer.from([0, 1, 254, 255]);
    expect(shared.toPgBytea(b)).toBe("\\x0001feff");
    expect(shared.fromPgBytea("\\x0001feff")).toEqual(b);
  });
  it.each([null, 5, "0001", "\\x0", "\\xzz"])("refuses a malformed bytea %s", (v) => {
    expect(shared.fromPgBytea(v)).toBeNull();
  });
  it("initials follow the profile header's rule", () => {
    expect(shared.initialsOf("Rami Khoury")).toBe("RK");
    expect(shared.initialsOf(null)).toBe("?");
    expect(shared.initialsOf("  ")).toBe("?");
  });
});

describe("POST /api/player-photo", () => {
  it("stores the re-encoded bytes through the service client, never the upload itself", async () => {
    const input = await jpegWithGps();
    const res = await upload.POST(form(new Blob([new Uint8Array(input)], { type: "image/jpeg" })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ version: 3, state: "approved" });
    expect(calls.map((c) => `${c.client}:${c.fn}`)).toEqual(FULL);
    expect(calls[0].args).toEqual({ p_actor: ME });
    expect(calls[1].args).toEqual({ p_cap: 500 });
    const args = calls[3].args as { p_actor: string; p_ticket: number; p_image: string; p_width: number };
    expect(args.p_ticket).toBe(7);   // the claim's ticket, unchanged
    expect(args.p_actor).toBe(ME);
    expect(args.p_width).toBe(256);
    const stored = shared.fromPgBytea(args.p_image)!;
    expect((await sharp(stored).metadata()).format).toBe("webp");
    expect(stored.equals(input)).toBe(false);
  });
  it("refuses a cross-site request before anything else", async () => {
    const res = await upload.POST(form(new Blob(["x"]), { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
    expect(calls).toEqual([]);
  });
  it("refuses a missing Origin", async () => {
    expect((await upload.POST(form(new Blob(["x"]), {}))).status).toBe(403);
  });
  it("needs a signed-in user", async () => {
    user = null;
    expect((await upload.POST(form(new Blob(["x"])))).status).toBe(401);
    expect(calls).toEqual([]);
  });
  it("a non-image is 415 and nothing is written (the attempt still counts toward the limit)", async () => {
    const res = await upload.POST(form(new Blob(["not an image"], { type: "image/jpeg" })));
    expect(res.status).toBe(415);
    expect(calls.map((c) => `${c.client}:${c.fn}`)).toEqual(["service:claim_photo_screening"]);   // no cap unit, no provider
  });
  it("an upload over the cap is 413 and nothing is decoded or written", async () => {
    const res = await upload.POST(form(new Blob([new Uint8Array(shared.PHOTO.maxInput + 1)], { type: "image/jpeg" })));
    expect(res.status).toBe(413);
    expect(calls).toEqual([]);
  });
  it("no file is 400", async () => {
    expect((await upload.POST(form(null))).status).toBe(400);
  });
  // review requirement 3: the limit is the server's; refused before any decode
  it.each([["too_many_uploads", 429], ["account_closed", 403], ["suspended", 403], ["uploads_paused", 503], ["rules_not_accepted", 403], ["something else", 500]])("the claim refuses %s → %i, before anything is decoded, screened or written", async (msg, status) => {
    serviceRpc = { ...OK_RPCS(), claim_photo_screening: { error: { message: msg, code: "P0001" } } };
    const res = await upload.POST(form(new Blob([new Uint8Array(await jpegWithGps(300, 300))])));
    expect(res.status).toBe(status);
    expect(calls.map((c) => `${c.client}:${c.fn}`)).toEqual(["service:claim_photo_screening"]);
    if (msg === "rules_not_accepted") expect((await res.json()).error).toBe("Please accept the photo rules first.");
    if (msg === "too_many_uploads") expect((await res.json()).error).toMatch(/many times in the last hour/);
  });
  it.each([["account_closed", 403], ["suspended", 403], ["uploads_paused", 503], ["rules_not_accepted", 403], ["superseded", 409], ["something else", 500]])("publication refusal %s → %i", async (msg, status) => {
    serviceRpc = { ...OK_RPCS(), publish_player_photo: { error: { message: msg, code: "P0001" } } };
    const res = await upload.POST(form(new Blob([new Uint8Array(await jpegWithGps(300, 300))])));
    expect(res.status).toBe(status);
  });
});

describe("DELETE /api/player-photo", () => {
  const del = (headers: Record<string, string> = { origin: SITE, "sec-fetch-site": "same-origin" }) =>
    new Request(`${SITE}/api/player-photo`, { method: "DELETE", headers });
  it("runs as the player, not the service key", async () => {
    const res = await upload.DELETE(del());
    expect(res.status).toBe(200);
    expect(calls.map((c) => `${c.client}:${c.fn}`)).toEqual(["user:remove_player_photo"]);
  });
  it("refuses cross-site", async () => {
    expect((await upload.DELETE(del({ origin: "https://evil.example" }))).status).toBe(403);
    expect(calls).toEqual([]);
  });
});

describe("GET /api/player-photo/[id]", () => {
  const get = (id: string, headers: Record<string, string> = {}) =>
    view.GET(new Request(`${SITE}/api/player-photo/${id}?v=1`, { headers }), { params: Promise.resolve({ id }) });
  const img = async () => shared.toPgBytea((await processPhoto(await jpegWithGps(300, 300)) as { webp: Buffer }).webp);

  it("serves a visible photo as WebP, privately and revalidated, asking the database as the viewer", async () => {
    userRpc = { player_photo: { data: [{ image: await img(), version: 4 }] } };
    const res = await get(OTHER);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(res.headers.get("etag")).toBe('"v4"');
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(calls).toEqual([{ client: "user", fn: "player_photo", args: { p_subject: OTHER } }]);
  });
  it("304 when the cached version still matches", async () => {
    userRpc = { player_photo: { data: [{ image: await img(), version: 4 }] } };
    expect((await get(OTHER, { "if-none-match": '"v4"' })).status).toBe(304);
  });
  it("not visible (no row) is a 404 that is not cached", async () => {
    userRpc = { player_photo: { data: [] } };
    const res = await get(OTHER);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
  it("signed out is the same 404, without asking the database", async () => {
    user = null;
    expect((await get(OTHER)).status).toBe(404);
    expect(calls).toEqual([]);
  });
  it("a malformed id is 404 without asking the database", async () => {
    expect((await get("../../etc")).status).toBe(404);
    expect(calls).toEqual([]);
  });
  it("a database error is 500, not a 404 that would hide the fault", async () => {
    userRpc = { player_photo: { error: { message: "boom", code: "XX000" } } };
    expect((await get(OTHER)).status).toBe(500);
  });
});

describe("GET /api/admin/photo-evidence/[id] (#67, decision 4)", () => {
  const EV = "e0000000-0000-4000-8000-00000000000e";
  const get = (id: string) => evidence.GET(new Request(`${SITE}/api/admin/photo-evidence/${id}`), { params: Promise.resolve({ id }) });
  const img = async () => shared.toPgBytea((await processPhoto(await jpegWithGps(300, 300)) as { webp: Buffer }).webp);

  it("a photo moderator gets the copy as WebP, never stored by any cache; the database is asked as the caller", async () => {
    userRpc = { moderator_photo_evidence: { data: await img() } };
    const res = await get(EV);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("etag")).toBeNull();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(calls).toEqual([{ client: "user", fn: "moderator_photo_evidence", args: { p_evidence: EV } }]);
    expect(calls.some((c) => c.client === "service")).toBe(false);
  });
  it("not a photo moderator (forbidden), no such copy, or no schema: the same uncached 404", async () => {
    for (const message of ["forbidden", "not_found", "Could not find the function public.moderator_photo_evidence"]) {
      userRpc = { moderator_photo_evidence: { error: { message } } };
      const res = await get(EV);
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    }
  });
  it("signed out, or a malformed id: 404 without asking the database", async () => {
    user = null;
    expect((await get(EV)).status).toBe(404);
    user = { id: ME };
    expect((await get("../etc")).status).toBe(404);
    expect(calls).toEqual([]);
  });
  it("a cross-site or same-site request is refused before the database is asked (no log entry from a foreign link)", async () => {
    for (const site of ["cross-site", "same-site"]) {
      const res = await evidence.GET(new Request(`${SITE}/api/admin/photo-evidence/${EV}`, { headers: { "sec-fetch-site": site } }), { params: Promise.resolve({ id: EV }) });
      expect(res.status).toBe(404);
    }
    expect(calls).toEqual([]);
    userRpc = { moderator_photo_evidence: { data: await img() } };
    const ok = await evidence.GET(new Request(`${SITE}/api/admin/photo-evidence/${EV}`, { headers: { "sec-fetch-site": "same-origin" } }), { params: Promise.resolve({ id: EV }) });
    expect(ok.status).toBe(200);
  });
  it("any other failure is an uncached 500", async () => {
    userRpc = { moderator_photo_evidence: { error: { message: "boom", code: "XX000" } } };
    const res = await get(EV);
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  });
});

// B3 (MatchSlot, 2 Dec): the app calls the same routes with its access token. Only the token counts; it never falls
// back to the cookie; same limits, refusals and re-encoding; no Origin needed (an app request carries no cookie).
describe("app requests (Authorization: Bearer)", () => {
  const app = (headers: Record<string, string> = {}) => ({ authorization: `Bearer ${TOKEN}`, ...headers });
  const appForm = (file: Blob | null, headers?: Record<string, string>) => form(file, headers ?? app());
  const appDel = (headers?: Record<string, string>) => new Request(`${SITE}/api/player-photo`, { method: "DELETE", headers: headers ?? app() });
  const appGet = (id: string, headers?: Record<string, string>) =>
    view.GET(new Request(`${SITE}/api/player-photo/${id}?v=1`, { headers: headers ?? app() }), { params: Promise.resolve({ id }) });

  it("an upload is stored for the TOKEN's player (not the cookie's), re-encoded, through the service client", async () => {
    const input = await jpegWithGps();
    const res = await upload.POST(appForm(new Blob([new Uint8Array(input)], { type: "image/jpeg" })));
    expect(res.status).toBe(200);
    expect(calls.map((c) => `${c.client}:${c.fn}`)).toEqual(FULL);
    expect(calls[0].args).toEqual({ p_actor: OTHER });
    const args = calls[3].args as { p_actor: string; p_image: string };
    expect(args.p_actor).toBe(OTHER);
    const stored = shared.fromPgBytea(args.p_image)!;
    const meta = await sharp(stored).metadata();
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(["webp", 256, 256, undefined]);
    expect(stored.includes(Buffer.from("secret-owner"))).toBe(false);
  });
  it("needs no Origin header (apps send none), but a cookie-only request without Origin is still refused", async () => {
    expect((await upload.POST(appForm(new Blob([new Uint8Array(await jpegWithGps(300, 300))])))).status).toBe(200);
    calls = [];
    expect((await upload.POST(form(new Blob(["x"]), {}))).status).toBe(403);
    expect(calls).toEqual([]);
  });
  it.each([
    ["an expired, revoked or forged token (Auth refuses it)", () => { appUser = null; }, app()],
    ["another token", () => {}, { authorization: "Bearer xxxx.yyyy.zzzz" }],
    ["a malformed header", () => {}, { authorization: "Bearer not-a-jwt" }],
    ["an empty Bearer", () => {}, { authorization: "Bearer " }],
    ["another scheme", () => {}, { authorization: `Basic ${TOKEN}` }],
  ])("%s is 401 and never falls back to the signed-in cookie", async (_label, setup, headers) => {
    setup();
    expect(user).not.toBeNull();                                   // the control: a valid cookie session exists
    const res = await upload.POST(appForm(new Blob([new Uint8Array(await jpegWithGps(300, 300))]), { ...headers, origin: SITE, "sec-fetch-site": "same-origin" }));
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
    expect((await upload.DELETE(appDel({ ...headers, origin: SITE, "sec-fetch-site": "same-origin" }))).status).toBe(401);
    expect(calls).toEqual([]);
    expect((await appGet(ME, headers)).status).toBe(404);
    expect(calls).toEqual([]);
  });
  it("a malformed header is refused without asking Auth", async () => {
    await upload.POST(appForm(new Blob(["x"]), { authorization: "Bearer not-a-jwt" }));
    expect(authAsked).toBe(0);
  });
  it("same limits and refusals as the website: over 4 MB 413 before any call; non-image 415; 429/403 from the limit", async () => {
    expect((await upload.POST(appForm(new Blob([new Uint8Array(shared.PHOTO.maxInput + 1)], { type: "image/jpeg" })))).status).toBe(413);
    expect(calls).toEqual([]);
    expect((await upload.POST(appForm(new Blob(["not an image"], { type: "image/jpeg" })))).status).toBe(415);
    expect(calls.map((c) => `${c.client}:${c.fn}`)).toEqual(["service:claim_photo_screening"]);
    for (const [msg, status] of [["too_many_uploads", 429], ["account_closed", 403], ["suspended", 403], ["rules_not_accepted", 403]] as const) {
      calls = [];
      serviceRpc = { ...OK_RPCS(), claim_photo_screening: { error: { message: msg, code: "P0001" } } };
      expect((await upload.POST(appForm(new Blob([new Uint8Array(await jpegWithGps(300, 300))])))).status).toBe(status);
      expect(calls.map((c) => `${c.client}:${c.fn}`)).toEqual(["service:claim_photo_screening"]);
    }
  });
  it("removal runs as the token's player (the database's own rules), never the service key or the cookie", async () => {
    const res = await upload.DELETE(appDel());
    expect(res.status).toBe(200);
    expect(calls.map((c) => `${c.client}:${c.fn}`)).toEqual(["app:remove_player_photo"]);
  });
  it("viewing asks the database as the token's player; same private headers; 304 on a matching version", async () => {
    const webp = (await processPhoto(await jpegWithGps(300, 300)) as { webp: Buffer }).webp;
    appRpc = { player_photo: { data: [{ image: shared.toPgBytea(webp), version: 7 }] } };
    const res = await appGet(ME);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(res.headers.get("etag")).toBe('"v7"');
    expect(calls).toEqual([{ client: "app", fn: "player_photo", args: { p_subject: ME } }]);
    expect((await appGet(ME, app({ "if-none-match": '"v7"' }))).status).toBe(304);
  });
  it("not visible to the token's player is the same uncached 404", async () => {
    appRpc = { player_photo: { data: [] } };
    const res = await appGet(ME);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});

// 0111 photo pre-approval: the owner's own pending photo, and a moderator's view of one exact pending version
describe("GET /api/player-photo/pending (0111: the caller's own only)", () => {
  const img = async () => shared.toPgBytea((await processPhoto(await jpegWithGps(300, 300)) as { webp: Buffer }).webp);
  it("website: the caller's pending photo, never cached, asked as the caller with no argument", async () => {
    userRpc = { my_pending_photo: { data: [{ image: await img(), version: 9, uploaded_at: "x" }] } };
    const res = await pending.GET(new Request(`${SITE}/api/player-photo/pending`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(res.headers.get("x-photo-version")).toBe("9");
    expect(calls).toEqual([{ client: "user", fn: "my_pending_photo", args: undefined }]);
  });
  it("app: by its token only", async () => {
    appRpc = { my_pending_photo: { data: [{ image: await img(), version: 4, uploaded_at: "x" }] } };
    const res = await pending.GET(new Request(`${SITE}/api/player-photo/pending`, { headers: { authorization: `Bearer ${TOKEN}` } }));
    expect(res.status).toBe(200);
    expect(calls.map((c) => c.client)).toEqual(["app"]);
    const bad = await pending.GET(new Request(`${SITE}/api/player-photo/pending`, { headers: { authorization: "Bearer nope" } }));
    expect(bad.status).toBe(404);
  });
  it("none, signed out, or no schema: 404; a database fault: 500", async () => {
    userRpc = { my_pending_photo: { data: [] } };
    expect((await pending.GET(new Request(`${SITE}/api/player-photo/pending`))).status).toBe(404);
    user = null;
    expect((await pending.GET(new Request(`${SITE}/api/player-photo/pending`))).status).toBe(404);
    user = { id: ME };
    userRpc = { my_pending_photo: { error: { message: "Could not find the function public.my_pending_photo", code: "PGRST202" } } };
    expect((await pending.GET(new Request(`${SITE}/api/player-photo/pending`))).status).toBe(404);
    userRpc = { my_pending_photo: { error: { message: "boom", code: "XX000" } } };
    expect((await pending.GET(new Request(`${SITE}/api/player-photo/pending`))).status).toBe(500);
  });
});

describe("GET /api/admin/photo-review/[profile]/[version] (0111)", () => {
  const get = (profile: string, version: string, headers: Record<string, string> = {}) =>
    review.GET(new Request(`${SITE}/api/admin/photo-review/${profile}/${version}`, { headers }), { params: Promise.resolve({ profile, version }) });
  const img = async () => shared.toPgBytea((await processPhoto(await jpegWithGps(300, 300)) as { webp: Buffer }).webp);
  it("a moderator gets that exact version, never cached, asked as the caller", async () => {
    userRpc = { photo_review_image: { data: await img() } };
    const res = await get(OTHER, "41");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(calls).toEqual([{ client: "user", fn: "photo_review_image", args: { p_profile: OTHER, p_version: 41 } }]);
  });
  it("every refusal is the same uncached 404", async () => {
    for (const message of ["forbidden", "stale_version", "account_closed", "version_required", "Could not find the function public.photo_review_image"]) {
      userRpc = { photo_review_image: { error: { message } } };
      const res = await get(OTHER, "41");
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    }
  });
  it("a malformed id or version, signed out, or a cross-site request: 404 without asking the database", async () => {
    for (const [p, v] of [["../x", "1"], [OTHER, "0"], [OTHER, "-1"], [OTHER, "1.5"], [OTHER, "abc"], [OTHER, "99999999999"], [OTHER, ""]]) expect((await get(p, v)).status).toBe(404);
    expect((await get(OTHER, "41", { "sec-fetch-site": "cross-site" })).status).toBe(404);
    user = null;
    expect((await get(OTHER, "41")).status).toBe(404);
    expect(calls).toEqual([]);
  });
  it("any other failure is an uncached 500", async () => {
    userRpc = { photo_review_image: { error: { message: "boom", code: "XX000" } } };
    expect((await get(OTHER, "41")).status).toBe(500);
  });
});

describe("0111 forward recovery: uploads paused", () => {
  it("503 with a plain message; the current photo is said to be unchanged", async () => {
    serviceRpc = { ...OK_RPCS(), publish_player_photo: { error: { message: "uploads_paused" } } };
    const res = await upload.POST(form(new Blob([await jpegWithGps(400, 400)], { type: "image/jpeg" })));
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("New photos are paused for now. Your current photo hasn't changed. Please try again later.");
  });
});

describe("#222 automatic screening in the upload route", () => {
  const send = async () => upload.POST(form(new Blob([new Uint8Array(await jpegWithGps(1200, 900))], { type: "image/jpeg" })));
  const seq = () => calls.map((c) => `${c.client}:${c.fn}`);

  it("a clean pass is published at once; the provider got the same crop at 640 px, as JPEG, never the upload", async () => {
    const res = await send();
    expect(res.status).toBe(200);
    expect(seq()).toEqual(FULL);
    const m = await sharp(screened[0]).metadata();
    expect([m.width, m.height, m.format]).toEqual([640, 640, "jpeg"]);
    expect(m.exif).toBeUndefined();
  });

  it("flagged: 422 with the neutral message, nothing published, nothing reported", async () => {
    verdict = { outcome: "flagged" };
    const res = await send();
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe("We couldn't use this photo. Please choose another one.");
    expect(seq()).toEqual(FULL.slice(0, 3));
    expect(reported).toEqual([]);
  });

  it.each([
    [{ outcome: "unavailable", why: "timeout" }, "photoScreeningUnavailable", "timeout"],
    [{ outcome: "unavailable", why: "http_503" }, "photoScreeningUnavailable", "http_503"],
    [{ outcome: "unreadable", why: "racy_value" }, "photoScreeningUnreadable", "racy_value"],
    [{ outcome: "not_configured" }, "photoScreeningUnavailable", "not_configured"],
  ] as [Verdict, string, string][])("fail closed: %o → 503, nothing published, reported with a code only", async (v, key, code) => {
    verdict = v;
    const res = await send();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("We couldn't check this photo. Please try again later. Your current photo hasn't changed.");
    expect(seq()).toEqual(FULL.slice(0, 3));
    expect(reported).toEqual([{ key, code }]);
  });

  it("the daily cap reached: 503 'busy', the provider is NOT called, nothing published", async () => {
    serviceRpc = { ...OK_RPCS(), take_photo_screening_unit: { data: false } };
    const res = await send();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/busy today/);
    expect(seq()).toEqual(FULL.slice(0, 2));
    expect(reported).toEqual([{ key: "photoScreeningCapReached", code: undefined }]);
  });

  it("the cap cannot be checked: fail closed, the provider is NOT called", async () => {
    serviceRpc = { ...OK_RPCS(), take_photo_screening_unit: { error: { message: "boom", code: "XX000" } } };
    const res = await send();
    expect(res.status).toBe(503);
    expect(seq()).toEqual(FULL.slice(0, 2));
  });

  it("removed or hidden while being checked: 409, the plain explanation", async () => {
    serviceRpc = { ...OK_RPCS(), publish_player_photo: { error: { message: "superseded", code: "P0001" } } };
    const res = await send();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Your photo was removed while this one was being checked. Please upload it again.");
  });
});

describe("API contract: every refusal carries a stable code (5 Dec)", () => {
  const send = async () => upload.POST(form(new Blob([new Uint8Array(await jpegWithGps(400, 400))], { type: "image/jpeg" })));
  it.each([
    ["claim", "uploads_paused", 503], ["claim", "rules_not_accepted", 403], ["claim", "too_many_uploads", 429],
    ["publish", "superseded", 409], ["publish", "uploads_paused", 503],
  ] as const)("%s refusal %s → code %s", async (where, msg, status) => {
    serviceRpc = { ...OK_RPCS(), [where === "claim" ? "claim_photo_screening" : "publish_player_photo"]: { error: { message: msg, code: "P0001" } } };
    const res = await send();
    expect(res.status).toBe(status);
    expect((await res.json()).code).toBe(msg);
  });
  it.each([
    [() => { verdict = { outcome: "flagged" }; }, 422, "photo_rejected"],
    [() => { verdict = { outcome: "unavailable", why: "timeout" }; }, 503, "screening_unavailable"],
    [() => { serviceRpc = { ...OK_RPCS(), take_photo_screening_unit: { data: false } }; }, 503, "screening_capacity"],
  ] as [() => void, number, string][])("screening answer → %i %s", async (arrange, status, code) => {
    arrange();
    const res = await send();
    expect([res.status, (await res.json()).code]).toEqual([status, code]);
  });
  it("the paused and the capacity answers are told apart (both 503)", async () => {
    serviceRpc = { ...OK_RPCS(), claim_photo_screening: { error: { message: "uploads_paused" } } };
    const a = await (await send()).json();
    serviceRpc = { ...OK_RPCS(), take_photo_screening_unit: { data: false } };
    const b = await (await send()).json();
    expect(a.code).not.toBe(b.code);
  });
});

describe("an app request whose account is not open (Aux W1, 29 Dec)", () => {
  const h = { authorization: `Bearer ${TOKEN}` };
  it("deletion under way: 403 closed; a failed check: 500, never 'sign in first' and never 'no photo'; nothing stored", async () => {
    const post = async () => { const f = new FormData(); f.append("file", new Blob(["x"])); const r = await upload.POST(new Request(`${SITE}/api/player-photo`, { method: "POST", headers: h, body: f })); return [r.status, (await r.json()).error]; };
    const own = async () => (await pending.GET(new Request(`${SITE}/api/player-photo/pending`, { headers: h }))).status;
    try {
      calls.length = 0;
      appRefused = "blocked"; expect(await post()).toEqual([403, "This account is closed."]); expect(await own()).toBe(404);
      appRefused = "unknown"; expect(await post()).toEqual([500, "account_check_failed"]); expect(await own()).toBe(500);
      expect(calls).toEqual([]);
    } finally { appRefused = null; }
  });
});
