/**
 * Apple's private e-mail relay addresses (Hide My Email): @privaterelay.appleid.com and, since 2025,
 * @private.icloud.com. Pure and client-safe (the website's deletion screen and the server routes both use it).
 */
const RELAY_DOMAINS = ["privaterelay.appleid.com", "private.icloud.com"];

export function isAppleRelay(email: string | null | undefined): boolean {
  const e = (email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return false;
  return RELAY_DOMAINS.includes(e.slice(at + 1));
}
