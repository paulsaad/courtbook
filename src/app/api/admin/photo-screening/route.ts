import { NextResponse } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { federationSetting, federatedAccessToken } from "@/lib/playerPhoto/googleAuth";
import { screenPhoto } from "@/lib/playerPhoto/screening";
import { SCREENINGS_PER_DAY } from "@/app/api/player-photo/route";
import { accountOpen } from "@/lib/supabase/accountOpen";

/**
 * Photo screening READINESS (WS3, 19 Dec): for an admin, before photo uploads are resumed (AUTH-PH1), whether this
 * deployment can screen, step by step, with no player's photo and with uploads still paused. Answers codes only: no
 * setting's value, no token, nothing about the setup beyond "set / not set / which step refused".
 *
 *   GET  — 1. the four federation settings (off / invalid / set); 2. Vercel's OIDC token on this request (present or
 *          not: "Secure backend access with OIDC federation" on); 3. the token exchange at Google (STS, then the service
 *          account): ok, or the refusing step. No image is sent, nothing is spent at Vision.
 *   GET ?probe=vision — the same, then ONE SafeSearch call on a built-in synthetic image (a gradient: no person), taking
 *          one unit of the shared daily cap first, exactly as an upload would. Expected "pass". Opened directly (address
 *          bar) or from this site only: a link from another site is refused (Sec-Fetch-Site), so it cannot be triggered
 *          for an admin from elsewhere. POST does the same for scripts (same-origin only).
 * Anyone but an admin (signed out, a player, another site) gets the same 404. Never cached.
 */
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0", Pragma: "no-cache" };
const NONE = () => new Response(null, { status: 404, headers: NO_STORE });

/** The signed-in admin's id, or null (not signed in, not an admin, another site). */
async function admin(request: Request, change: boolean): Promise<string | null> {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return null;
  if (change) {
    const origin = request.headers.get("origin");
    if (!origin || origin !== new URL(request.url).origin) return null;
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  if ((await accountOpen(user.id)) !== "open") return null;   // 28 Dec: database, not only Auth
  const { data, error } = await supabase.rpc("is_admin");
  return !error && data === true ? user.id : null;
}

async function steps(request: Request) {
  const setting = federationSetting();
  const oidc = (request.headers.get("x-vercel-oidc-token") ?? "").trim() !== "";
  let federation: string = "not_tried";
  if (setting.mode === "federation" && oidc) {
    const t = await federatedAccessToken(request.headers.get("x-vercel-oidc-token"), setting.config);
    federation = t.ok ? "ok" : t.why;
  }
  return { settings: setting.mode === "federation" ? "set" : setting.mode, oidc_token: oidc ? "present" : "absent", federation };
}

export async function GET(request: Request) {
  const who = await admin(request, false);
  if (!who) return NONE();
  if (new URL(request.url).searchParams.get("probe") === "vision") return probe(request, who);
  const s = await steps(request);
  return NextResponse.json({ ...s, ready: s.federation === "ok" }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const who = await admin(request, true);
  if (!who) return NONE();
  return probe(request, who);
}

/**
 * Cost bounds of the Vision probe (WS3, 19 Dec), all on the server: an admin only; at most 10 an hour per admin, counted
 * with that admin's own photo attempts (claim_photo_upload, the same per-account limit, serialised per account so
 * concurrent probes count one by one); and a unit of the shared 500/day cap taken atomically before each call (the
 * same cap uploads use: probes can never add to it). One call each, no retry. Worst case: 500 calls a day in total.
 */
async function probe(request: Request, who: string) {
  const s = await steps(request);
  if (s.federation !== "ok") return NextResponse.json({ ...s, vision: "not_tried", ready: false }, { headers: NO_STORE });
  const limit = await createAdminClient().rpc("claim_photo_upload", { p_actor: who });
  if (limit.error) {
    const vision = limit.error.message === "too_many_uploads" ? "rate_limited" : "limit_unavailable";
    return NextResponse.json({ ...s, vision, ready: false }, { headers: NO_STORE });
  }
  const unit = await createAdminClient().rpc("take_photo_screening_unit", { p_cap: SCREENINGS_PER_DAY });
  if (unit.error || unit.data !== true) return NextResponse.json({ ...s, vision: unit.error ? "cap_unavailable" : "cap_reached", ready: false }, { headers: NO_STORE });
  const w = 320, h = 320, raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; raw[i] = (x * 255) / w; raw[i + 1] = (y * 255) / h; raw[i + 2] = 160; }
  const jpeg = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
  const v = await screenPhoto(jpeg, { subjectToken: request.headers.get("x-vercel-oidc-token") });
  const vision = v.outcome === "pass" ? "pass" : v.outcome === "flagged" ? "flagged" : "why" in v ? `${v.outcome}:${v.why}` : v.outcome;
  return NextResponse.json({ ...s, vision, ready: vision === "pass" }, { headers: NO_STORE });
}
