/**
 * WS8 (Paul's brief 16 Dec): a "legal only" surface, so the store URLs (privacy policy, terms, account deletion,
 * support) can be public on the production domain before the application itself is launched there.
 *
 * OFF unless NEXT_PUBLIC_SITE_SURFACE=legal. It is meant for a separate Vercel project that holds the production domain
 * until the production cutover and has no database keys: there, every page except the four public legal pages (and the
 * files they need) is sent to /support, and the proxy never builds a database client. Nothing changes anywhere else.
 */
export const LEGAL_PATHS = ["/privacy", "/terms", "/delete-account", "/support"] as const;
const FILES = /^\/(?:_next|\.well-known)(?:\/|$)|^\/(?:robots\.txt|sitemap\.xml|manifest\.webmanifest|favicon\.ico|icon\.png)$/;

export function isLegalSurface(value: string | undefined = process.env.NEXT_PUBLIC_SITE_SURFACE): boolean {
  return value === "legal";
}

/** Where a request goes on the legal surface: null = serve it as it is; otherwise the path to send it to. */
export function legalSurfaceTarget(pathname: string): string | null {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if ((LEGAL_PATHS as readonly string[]).includes(p) || FILES.test(p)) return null;
  return "/support";
}
