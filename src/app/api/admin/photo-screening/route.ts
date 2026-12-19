import { NextResponse } from "next/server";
import sharp from "sharp";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { federationSetting, federatedAccessToken } from "@/lib/playerPhoto/googleAuth";
import { screenPhoto } from "@/lib/playerPhoto/screening";
import { SCREENINGS_PER_DAY } from "@/app/api/player-photo/route";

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

async function admin(request: Request, change: boolean): Promise<boolean> {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  if (change) {
    const origin = request.headers.get("origin");
    if (!origin || origin !== new URL(request.url).origin) return false;
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;
  const { data, error } = await supabase.rpc("is_admin");
  return !error && data === true;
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
  if (!(await admin(request, false))) return NONE();
  if (new URL(request.url).searchParams.get("probe") === "vision") return probe(request);
  const s = await steps(request);
  return NextResponse.json({ ...s, ready: s.federation === "ok" }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  if (!(await admin(request, true))) return NONE();
  return probe(request);
}

async function probe(request: Request) {
  const s = await steps(request);
  if (s.federation !== "ok") return NextResponse.json({ ...s, vision: "not_tried", ready: false }, { headers: NO_STORE });
  const unit = await createAdminClient().rpc("take_photo_screening_unit", { p_cap: SCREENINGS_PER_DAY });
  if (unit.error || unit.data !== true) return NextResponse.json({ ...s, vision: unit.error ? "cap_unavailable" : "cap_reached", ready: false }, { headers: NO_STORE });
  const w = 320, h = 320, raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3; raw[i] = (x * 255) / w; raw[i + 1] = (y * 255) / h; raw[i + 2] = 160; }
  const jpeg = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
  const v = await screenPhoto(jpeg, { subjectToken: request.headers.get("x-vercel-oidc-token") });
  const vision = v.outcome === "pass" ? "pass" : v.outcome === "flagged" ? "flagged" : "why" in v ? `${v.outcome}:${v.why}` : v.outcome;
  return NextResponse.json({ ...s, vision, ready: vision === "pass" }, { headers: NO_STORE });
}
