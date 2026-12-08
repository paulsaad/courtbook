/**
 * WS1 (8 Dec): which payment page addresses may be opened. The website's copy is proposed to Main in #372
 * (src/lib/payments/paymentPage.ts); scripts/check-payment-page-parity.sh fails when the code of the two differs.
 *
 * A page is opened only when ALL hold:
 *   - a string of at most 2048 characters with no whitespace or control characters;
 *   - the host is written in plain ASCII (letters, digits, dots, hyphens): a %-encoded or unicode host is refused even
 *     when a parser would decode it to an authorised one (parsers differ), and it parses as a URL (WHATWG);
 *   - scheme exactly https (no http, no matchslot:// or other app scheme, no javascript:, data:, intent:);
 *   - no user name or password in it;
 *   - the default port only;
 *   - the host is EXACTLY one of the provider's authorised hosts (no wildcard, no subdomain match, no suffix match):
 *     "pay.provider.example" does not admit "evil.pay.provider.example", "pay.provider.example.evil.com" or
 *     "pay-provider.example"; an IP address or a trailing dot never matches a host name.
 * No authorised host configured → nothing is opened (fail closed). The provider's real hosts must come from the
 * provider's written documentation before activation; none are invented here.
 *
 * What it cannot do: once opened, the provider's page may redirect inside the browser. That is the provider's page,
 * not ours; the return to the app is only through our own return link, and the outcome is decided by the server asking
 * the provider, never by where the page went or how it was closed.
 */
export const MAX_PAGE_URL = 2048;

export function normaliseHosts(list: string | readonly string[] | undefined | null): string[] {
  const raw = typeof list === "string" ? list.split(",") : list ?? [];
  const out: string[] = [];
  for (const h of raw) {
    const v = String(h).trim().toLowerCase();
    // only plain ASCII host names: letters, digits, hyphens, dots; at least one dot; no trailing dot
    if (/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(v)) out.push(v);
  }
  return out;
}

export function isAllowedPaymentPage(url: unknown, allowedHosts: readonly string[]): url is string {
  if (typeof url !== "string" || url.length === 0 || url.length > MAX_PAGE_URL) return false;
  if (/[\s\u0000-\u001f\u007f]/.test(url)) return false;
  // the address as written must already be in its plain form: scheme "https://", then a host of ASCII letters, digits,
  // dots and hyphens (no %-encoding, no unicode, no user part, no backslash), then "/", "?", "#" or the end. A parser
  // may decode an encoded host to the authorised one, but another parser (the browser, the provider) may not: refused.
  const raw = /^https:\/\/([^/?#]*)/i.exec(url);
  if (!raw || !/^[A-Za-z0-9.-]+(:443)?$/.test(raw[1])) return false;
  const hosts = normaliseHosts(allowedHosts);
  if (hosts.length === 0) return false;
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== "https:") return false;
  if (u.username || u.password) return false;
  if (u.port !== "") return false;
  return hosts.includes(u.hostname.toLowerCase());
}
