/**
 * The configured CourtBook address as a bare origin, or null if it is not a plain https address (http only for
 * localhost): no user name or password, no path beyond "/", no query or fragment.
 */
export function siteOrigin(value: string | undefined): string | null {
  if (!value) return null;
  let u: URL;
  try { u = new URL(value); } catch { return null; }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return null;
  if (u.username || u.password || (u.pathname !== "/" && u.pathname !== "") || u.search || u.hash) return null;
  return u.origin;
}
