import "server-only";
import sharp from "sharp";
import { MAX_INPUT_PIXELS } from "./process";
import { federatedAccessToken, federationSetting, type AuthFailure, type FederationConfig } from "./googleAuth";

/**
 * Automatic photo screening (#222). Uploads stay paused until screening is configured and resuming is approved.
 *
 * One automated check before a photo is published: Google Cloud Vision SafeSearch
 * (docs/profile-photo/AUTOMATIC-SCREENING-PROPOSAL.md §1, §4). Three rules, each tested:
 *
 * 1. FAIL CLOSED. A photo passes only on HTTP 200 with a parseable body, no error anywhere, a safeSearchAnnotation, and
 *    each of adult / violence / racy present, one of the five known likelihoods, and below its threshold. Everything
 *    else (missing field, UNKNOWN, an unknown value, malformed JSON, 4xx/5xx, timeout, network error, no key) refuses.
 * 2. PRIVACY. Exactly one image and one feature (SAFE_SEARCH_DETECTION) per request; never face detection. The image
 *    sent is an in-memory copy of the same centre crop that is published, at most 640 px, re-encoded (no metadata),
 *    never written anywhere and never logged. The credential goes in a header, never the URL: a short-lived token
 *    from Workload Identity Federation when that is set up (googleAuth.ts; preferred), otherwise the API key. Results carry no image, no
 *    provider text and no user data, only an outcome code.
 * 3. COST. One request = one image x one feature = one billable unit. The global daily cap
 *    (supabase/drafts/photo_screening_cap.sql, take_photo_screening_unit) must be taken by the caller BEFORE
 *    screenPhoto; screenPhoto itself never retries.
 */

export const SCREENING_ENDPOINT = "https://vision.googleapis.com/v1/images:annotate";
export const SCREENING_TIMEOUT_MS = 5000;
export const SCREENING_MAX_SIDE = 640;   // Google's recommended resolution for SafeSearch (proposal §4.2)

export const LIKELIHOODS = ["VERY_UNLIKELY", "UNLIKELY", "POSSIBLE", "LIKELY", "VERY_LIKELY"] as const;
type Likelihood = (typeof LIKELIHOODS)[number];

/** Refuse at this likelihood or above (proposal §4). medical and spoof are not used. */
export const THRESHOLDS = { adult: "POSSIBLE", violence: "LIKELY", racy: "VERY_LIKELY" } as const satisfies Record<string, Likelihood>;
const CATEGORIES = Object.keys(THRESHOLDS) as (keyof typeof THRESHOLDS)[];

export type ScreenOutcome =
  | { outcome: "pass" }
  | { outcome: "flagged" }                                   // never says which category (proposal §4)
  | { outcome: "unreadable"; why: string }                   // answered, but not a usable verdict: refuse
  | { outcome: "unavailable"; why: "timeout" | "network" | `http_${number}` | `auth_${AuthFailure}` }
  | { outcome: "not_configured" };

/** The decision, from Google's HTTP status and raw body text only. Pure; every non-pass path refuses. */
export function screenDecision(httpStatus: number, bodyText: string): ScreenOutcome {
  if (httpStatus !== 200) return { outcome: "unavailable", why: `http_${httpStatus}` };
  let body: unknown;
  try { body = JSON.parse(bodyText); } catch { return { outcome: "unreadable", why: "malformed_json" }; }
  if (!isObject(body)) return { outcome: "unreadable", why: "not_an_object" };
  if ("error" in body) return { outcome: "unreadable", why: "error" };
  const responses = body.responses;
  if (!Array.isArray(responses) || responses.length !== 1) return { outcome: "unreadable", why: "responses" };
  const first: unknown = responses[0];
  if (!isObject(first)) return { outcome: "unreadable", why: "response" };
  if ("error" in first) return { outcome: "unreadable", why: "image_error" };
  const ann = first.safeSearchAnnotation;
  if (!isObject(ann)) return { outcome: "unreadable", why: "no_annotation" };
  let flagged = false;
  for (const c of CATEGORIES) {
    const v = ann[c];
    if (typeof v !== "string" || !(LIKELIHOODS as readonly string[]).includes(v)) return { outcome: "unreadable", why: `${c}_value` };
    if (LIKELIHOODS.indexOf(v as Likelihood) >= LIKELIHOODS.indexOf(THRESHOLDS[c])) flagged = true;
  }
  return flagged ? { outcome: "flagged" } : { outcome: "pass" };
}

/** The request body: exactly one image and exactly one feature. Nothing else is ever sent. */
export function screeningRequest(image: Buffer): { requests: [{ image: { content: string }; features: [{ type: "SAFE_SEARCH_DETECTION" }] }] } {
  return { requests: [{ image: { content: image.toString("base64") }, features: [{ type: "SAFE_SEARCH_DETECTION" }] }] };
}

export type ScreenDeps = {
  key?: string;                                     // PHOTO_SCREENING_KEY; absent or short → not_configured
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Workload Identity Federation (VISION-AUTH.md, option D): a config, "invalid" (selected but partial or malformed),
   *  or null (not selected). Default: federationSetting(process.env). When selected, NEVER falls back to the key. */
  federation?: FederationConfig | "invalid" | null;
  subjectToken?: string | null;                     // the upload request's Vercel OIDC token header
};

/** How this call authenticates: federation when selected (preferred; no stored credential; an invalid selection refuses),
 *  else the key, else none. */
async function authHeader(deps: ScreenDeps): Promise<{ header: Record<string, string> } | ScreenOutcome> {
  let fed: FederationConfig | "invalid" | null;
  if (deps.federation !== undefined) fed = deps.federation;
  else { const st = federationSetting(); fed = st.mode === "federation" ? st.config : st.mode === "invalid" ? "invalid" : null; }
  if (fed === "invalid") return { outcome: "unavailable", why: "auth_config_invalid" };   // fail closed: no key fallback
  if (fed) {
    const t = await federatedAccessToken(deps.subjectToken, fed, { fetch: deps.fetch });
    return t.ok ? { header: { authorization: `Bearer ${t.token}` } } : { outcome: "unavailable", why: `auth_${t.why}` };
  }
  const key = (deps.key ?? process.env.PHOTO_SCREENING_KEY ?? "").trim();
  if (key.length < 20) return { outcome: "not_configured" };
  return { header: { "x-goog-api-key": key } };
}

/**
 * One screening call. Never throws, never retries, never logs the image or the answer.
 * The caller must already hold a unit of the daily cap (take_photo_screening_unit) and must store nothing unless the
 * outcome is "pass".
 */
export async function screenPhoto(copy: Buffer, deps: ScreenDeps = {}): Promise<ScreenOutcome> {
  const auth = await authHeader(deps);
  if ("outcome" in auth) return auth;
  const doFetch = deps.fetch ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? SCREENING_TIMEOUT_MS);
  try {
    const res = await doFetch(SCREENING_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8", ...auth.header },
      body: JSON.stringify(screeningRequest(copy)),
      signal: controller.signal,
      cache: "no-store",
      redirect: "error",
    });
    const text = await res.text();
    return screenDecision(res.status, text);
  } catch {
    return { outcome: "unavailable", why: controller.signal.aborted ? "timeout" : "network" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The screening copy: the same orientation and centre square crop as the stored photo (processPhoto), at most 640 px
 * and never enlarged, re-encoded as JPEG in memory (no metadata). Returns null when the input does not decode; the
 * caller has already run processPhoto, so that should not happen.
 */
export async function screeningCopy(input: Buffer): Promise<{ jpeg: Buffer; side: number } | null> {
  try {
    const meta = await sharp(input, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (!meta.width || !meta.height) return null;
    const side = Math.min(SCREENING_MAX_SIDE, meta.width, meta.height);   // a square crop's side is the short edge
    const jpeg = await sharp(input, { failOn: "error", limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize(side, side, { fit: "cover", position: "centre" })
      .jpeg({ quality: 85 })
      .toBuffer();
    return { jpeg, side };
  } catch {
    return null;
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
