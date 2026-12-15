import "server-only";

/**
 * DRAFT (Paul, 6 Dec: "proceed with developing the Workload Identity Federation approach for Vision in draft code").
 * Nothing is configured: with none of the four variables set, nothing here runs and screening behaves exactly as
 * before (API key, or not_configured). With any of them set, federation is selected and a partial or malformed set
 * refuses every photo (federationSetting). docs/profile-photo/VISION-AUTH.md, option D.
 *
 * How the website gets a short-lived Google access token WITHOUT any stored Google credential:
 *   1. Vercel gives each function invocation an OIDC token for this project and environment (request header
 *      x-vercel-oidc-token). It is the "subject token".
 *   2. Google's Security Token Service exchanges it (RFC 8693) for a federated token, but only if the workload
 *      identity pool's provider trusts Vercel's issuer AND its attribute condition matches the token's subject
 *      (owner:<team>:project:courtbook-staging:environment:preview). Nothing else can pass that condition.
 *   3. The federated token impersonates one service account (IAM Credentials generateAccessToken, 1 h), which holds
 *      only Service Usage Consumer on the screening project.
 *   4. Vision is called with "Authorization: Bearer <that token>".
 * The access token is cached in memory for at most 50 minutes and never logged, stored or returned to a client.
 * Every failure is an outcome code; the caller refuses the photo (fail closed). No retry here.
 */

export const STS_ENDPOINT = "https://sts.googleapis.com/v1/token";
export const IAM_CREDENTIALS_BASE = "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/";
export const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";
export const AUTH_TIMEOUT_MS = 3000;
export const TOKEN_LIFETIME_S = 3600;
export const CACHE_MAX_MS = 50 * 60_000;   // reuse a token for at most 50 min, and only while 5 min of life remain
const MIN_REMAINING_MS = 5 * 60_000;

export type FederationConfig = { projectNumber: string; poolId: string; providerId: string; serviceAccount: string };
export type AuthFailure = "config_invalid" | "no_subject_token" | "sts_refused" | "sts_unavailable" | "sts_unreadable" | "iam_refused" | "iam_unavailable" | "iam_unreadable";
export type TokenResult = { ok: true; token: string } | { ok: false; why: AuthFailure };

const ID = /^[a-z][a-z0-9-]{3,31}$/;   // Google's pool and provider id rules (4–32 chars, lowercase, digits, hyphens)
const SA = /^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/;

export const FEDERATION_KEYS = ["GCP_PROJECT_NUMBER", "GCP_WORKLOAD_IDENTITY_POOL_ID", "GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID", "GCP_SERVICE_ACCOUNT_EMAIL"] as const;

/**
 * Which way screening authenticates (review of #288, finding 4). Federation is SELECTED as soon as any one of its four
 * settings is present (not blank). Once selected it is used only if all four are present and well-formed; a partial or
 * malformed set is "invalid" and FAILS CLOSED: the photo is refused, and the API key, even if set, is never used
 * instead. Only when none of the four is present does the API-key path (or not_configured) apply.
 */
export function federationSetting(env: Record<string, string | undefined> = process.env):
  { mode: "off" } | { mode: "federation"; config: FederationConfig } | { mode: "invalid" } {
  if (!FEDERATION_KEYS.some((k) => (env[k] ?? "").trim() !== "")) return { mode: "off" };
  const config = federationConfig(env);
  return config ? { mode: "federation", config } : { mode: "invalid" };
}

/** The four settings parsed, or null unless all four are present and well-formed (see federationSetting). */
export function federationConfig(env: Record<string, string | undefined> = process.env): FederationConfig | null {
  const projectNumber = (env.GCP_PROJECT_NUMBER ?? "").trim();
  const poolId = (env.GCP_WORKLOAD_IDENTITY_POOL_ID ?? "").trim();
  const providerId = (env.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID ?? "").trim();
  const serviceAccount = (env.GCP_SERVICE_ACCOUNT_EMAIL ?? "").trim();
  if (!/^\d{6,20}$/.test(projectNumber) || !ID.test(poolId) || !ID.test(providerId) || !SA.test(serviceAccount)) return null;
  return { projectNumber, poolId, providerId, serviceAccount };
}

export const audienceOf = (c: FederationConfig) =>
  `//iam.googleapis.com/projects/${c.projectNumber}/locations/global/workloadIdentityPools/${c.poolId}/providers/${c.providerId}`;

type Deps = { fetch?: typeof fetch; now?: () => number; timeoutMs?: number };
let cache: { key: string; token: string; until: number } | null = null;
/** Tests only. */
export function clearTokenCache() { cache = null; }

/** A Google access token for the service account, from the Vercel subject token. Never throws. */
export async function federatedAccessToken(subjectToken: string | null | undefined, c: FederationConfig, deps: Deps = {}): Promise<TokenResult> {
  const now = deps.now ?? Date.now;
  const key = `${audienceOf(c)}|${c.serviceAccount}`;
  if (cache && cache.key === key && cache.until > now()) return { ok: true, token: cache.token };
  const subject = (subjectToken ?? "").trim();
  if (!subject) return { ok: false, why: "no_subject_token" };
  const doFetch = deps.fetch ?? fetch;

  // 1. STS token exchange (RFC 8693, form-encoded as Google's own client libraries send it)
  const sts = await call(doFetch, STS_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      audience: audienceOf(c),
      scope: CLOUD_PLATFORM_SCOPE,
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
      subject_token: subject,
      subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
    }).toString(),
  }, deps.timeoutMs);
  if (sts.kind !== "ok") return { ok: false, why: sts.kind === "refused" ? "sts_refused" : "sts_unavailable" };
  const federated = stringField(sts.body, "access_token");
  if (!federated) return { ok: false, why: "sts_unreadable" };

  // 2. impersonate the one service account, for one hour
  const iam = await call(doFetch, `${IAM_CREDENTIALS_BASE}${encodeURIComponent(c.serviceAccount)}:generateAccessToken`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${federated}` },
    body: JSON.stringify({ scope: [CLOUD_PLATFORM_SCOPE], lifetime: `${TOKEN_LIFETIME_S}s` }),
  }, deps.timeoutMs);
  if (iam.kind !== "ok") return { ok: false, why: iam.kind === "refused" ? "iam_refused" : "iam_unavailable" };
  const token = stringField(iam.body, "accessToken");
  const expires = Date.parse(stringField(iam.body, "expireTime") ?? "");
  if (!token || !Number.isFinite(expires)) return { ok: false, why: "iam_unreadable" };

  const until = Math.min(now() + CACHE_MAX_MS, expires - MIN_REMAINING_MS);
  if (until > now()) cache = { key, token, until };
  return { ok: true, token };
}

type Called = { kind: "ok"; body: unknown } | { kind: "refused" } | { kind: "unavailable" };
async function call(doFetch: typeof fetch, url: string, init: RequestInit, timeoutMs = AUTH_TIMEOUT_MS): Promise<Called> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await doFetch(url, { ...init, signal: controller.signal, cache: "no-store", redirect: "error" });
    const text = await res.text();
    if (res.status >= 500 || res.status === 429) return { kind: "unavailable" };
    if (res.status !== 200) return { kind: "refused" };
    try { return { kind: "ok", body: JSON.parse(text) }; } catch { return { kind: "ok", body: null }; }
  } catch {
    return { kind: "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}

function stringField(body: unknown, name: string): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const v = (body as Record<string, unknown>)[name];
  return typeof v === "string" && v.length > 0 ? v : null;
}
