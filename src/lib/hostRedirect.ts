/**
 * MatchSlot rebrand: page visits on an old address (e.g. courtbook-three.vercel.app) move permanently to the new one.
 *
 * OFF unless both are configured: CANONICAL_ORIGIN (e.g. https://matchslot.app) and OLD_HOSTS (a comma list of exact
 * host names to move away from). Until then nothing changes anywhere.
 *
 * Only page visits move (GET and HEAD). Never moved:
 *  - /api/…: the released CourtBook apps call the old address (account deletion, payments) until they are retired;
 *  - /auth/…: a sign-in that started on the old address must finish there (its code verifier cookie lives there);
 *  - /.well-known/…: app-link files must be served where they are asked for, never through a redirect.
 * Path and query are kept. 308 keeps the method. Any other host, including the canonical one, is untouched.
 */
const KEEP = /^\/(?:api|auth|\.well-known)(?:\/|$)/;

export function oldHostRedirect(
  req: { method: string; host: string | null; pathname: string; search: string },
  env: { CANONICAL_ORIGIN?: string; OLD_HOSTS?: string },
): string | null {
  let canonical: URL;
  try { canonical = new URL(env.CANONICAL_ORIGIN ?? ""); } catch { return null; }
  if (canonical.protocol !== "https:" || canonical.pathname !== "/" || canonical.search || canonical.username) return null;
  const old = (env.OLD_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  const host = (req.host ?? "").toLowerCase();
  if (!host || !old.includes(host) || host === canonical.host) return null;
  if (req.method !== "GET" && req.method !== "HEAD") return null;
  if (KEEP.test(req.pathname)) return null;
  return `${canonical.origin}${req.pathname}${req.search}`;
}
