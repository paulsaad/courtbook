/**
 * Search engines (MatchSlot launch). Only the production website may be indexed: it is the one deployment built with
 * VERCEL_ENV=production and SITE_URL=https://matchslot.app. Staging (staging.matchslot.app, the vercel.app addresses),
 * previews and local builds tell every crawler to stay out, even if someone links to them.
 */
export const PRODUCTION_ORIGIN = "https://matchslot.app";

export function indexable(env: { VERCEL_ENV?: string; SITE_URL?: string }): boolean {
  return env.VERCEL_ENV === "production" && (env.SITE_URL ?? "").replace(/\/+$/, "") === PRODUCTION_ORIGIN;
}

/** Public pages worth listing for search engines. Nothing behind a sign-in, nothing invented. */
export const PUBLIC_PATHS = ["/", "/courts", "/play", "/coaches", "/levels", "/support", "/privacy", "/terms", "/delete-account"] as const;

/** Never crawled even in production: sign-in, accounts, staff and admin tools, the API. */
export const PRIVATE_PREFIXES = ["/api/", "/auth/", "/admin", "/staff", "/profile", "/me", "/bookings", "/notifications", "/login", "/details", "/age", "/account-closed"] as const;
