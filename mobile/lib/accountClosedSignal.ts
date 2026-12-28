/**
 * Draft 128 (Main, 28 Dec): a blocked account's calls are refused with `account_closed` (HTTP 403). Any such answer is
 * reported here, by account, so the pending-deletion screen (lib/deletionGate.ts) reads the account's state at once.
 * No imports: lib/query.ts reports into it without a cycle.
 */
export function isAccountClosed(error: unknown): boolean {
  const e = (error ?? {}) as { message?: unknown };
  return typeof e.message === "string" && /\baccount_closed\b/.test(e.message);
}
/**
 * The last refusal: whose, and its number (one more per refusal, never reused). A state read that STARTED at or after
 * refusal n (readSeq() ≥ n, taken when the read starts) is newer than it; anything read before is not (Paul, 28 Dec:
 * a refusal overrides cached open-account data at once, even if the next read fails).
 */
export type Refusal = { userId: string; seq: number };
let seq = 0;
/**
 * Per account (Paul, 28 Dec, edge case): a refusal for one account never replaces another account's. One slot would let
 * a late refusal for B erase A's — and A's cached open data would be believed again while A is still signed in.
 */
const byAccount = new Map<string, Refusal>();
let last: Refusal | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of [...listeners]) l(); };
export function noteAccountClosed(userId: string | null) {
  seq += 1;
  if (!userId) return;
  last = { userId, seq };
  byAccount.set(userId, last);
  emit();
}
/** "Keep my account" succeeded for `userId`: only ITS refusal is cleared; every other account's stays */
export function clearAccountClosed(userId: string) {
  if (!byAccount.delete(userId)) return;
  if (last?.userId === userId) last = null;
  emit();
}
export const subscribeRefused = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** the account of the most recent refusal still in force, or null */
export const refusedAccount = () => last?.userId ?? null;
/** `userId`'s last refusal, or null (the same object until it changes, for useSyncExternalStore) */
export const refusalFor = (userId: string): Refusal | null => byAccount.get(userId) ?? null;
/** the number a state read takes when it starts: it is newer than every refusal up to this number */
export const readSeq = () => seq;
/** tests only */
export function __resetAccountClosed() { last = null; byAccount.clear(); listeners.clear(); }

/**
 * Main's review (R4 parity with the website's /account-pending, 28 Dec): EVERY gate refusal reaches the pending-deletion
 * screen, not only those of React Query reads — a direct rpc (a reservation, a recovery read, a payment check), a
 * mutation, a GraphQL call. Watched at the client's fetch, for the Data API only (/rest/v1, /graphql/v1): a 403 whose
 * body names account_closed. The refusal is credited to the account whose token the REQUEST carried (its JWT subject),
 * never to whoever is signed in when the answer arrives, so a late refusal of a previous account opens nothing for the
 * next one. A request with no user token (anon key) credits nobody. The response is returned untouched (read on a clone).
 */
export function watchGateRefusals(base: typeof fetch): typeof fetch {
  return (async (...args: Parameters<typeof fetch>) => {
    const res = await base(...args);
    try {
      if (res.status === 403 && isDataApi(args[0])) {
        const subject = tokenSubject(authorizationOf(args[0], args[1]));
        if (subject) {
          const body = await res.clone().text();
          if (/\baccount_closed\b/.test(body)) noteAccountClosed(subject);
        }
      }
    } catch { /* the signal is best effort; the answer is what the caller gets */ }
    return res;
  }) as typeof fetch;
}

function urlOf(input: unknown): string {
  if (typeof input === "string") return input;
  if (input && typeof (input as { url?: unknown }).url === "string") return (input as { url: string }).url;
  if (input && typeof (input as { href?: unknown }).href === "string") return (input as { href: string }).href;
  return "";
}
function isDataApi(input: unknown): boolean {
  const u = urlOf(input);
  const path = u.replace(/^[a-z]+:\/\/[^/]+/i, "");
  return path.startsWith("/rest/v1/") || path.startsWith("/graphql/v1");
}
function headerOf(h: unknown, name: string): string | null {
  if (!h) return null;
  if (typeof (h as Headers).get === "function") return (h as Headers).get(name);
  if (Array.isArray(h)) { const e = h.find(([k]) => String(k).toLowerCase() === name); return e ? String(e[1]) : null; }
  for (const [k, v] of Object.entries(h as Record<string, unknown>)) if (k.toLowerCase() === name) return String(v);
  return null;
}
function authorizationOf(input: unknown, init: unknown): string | null {
  return headerOf((init as { headers?: unknown } | undefined)?.headers, "authorization") ?? headerOf((input as { headers?: unknown } | null)?.headers, "authorization");
}
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64urlDecode(s: string): string {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  let bits = 0, acc = 0; const bytes: number[] = [];
  for (const ch of t) {
    if (ch === "=") break;
    const v = B64.indexOf(ch);
    if (v < 0) throw new Error("not base64");
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 0xff); }
  }
  return decodeURIComponent(bytes.map((b) => `%${b.toString(16).padStart(2, "0")}`).join(""));
}
/** The user a bearer token was issued to (its `sub`), or null for none, the anon key, or anything unreadable. Not a
 *  verification (the server verified it): only which account the request was made for. Exported for tests. */
export function tokenSubject(authorization: string | null): string | null {
  const m = authorization ? /^Bearer\s+([^.\s]+)\.([^.\s]+)\.[^.\s]*$/i.exec(authorization.trim()) : null;
  if (!m) return null;
  try {
    const claims = JSON.parse(b64urlDecode(m[2])) as { sub?: unknown; role?: unknown };
    return typeof claims.sub === "string" && claims.sub && claims.role === "authenticated" ? claims.sub : null;
  } catch { return null; }
}
