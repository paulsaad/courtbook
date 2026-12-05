import { router } from "expo-router";
import { supabase } from "./supabase";
import { cacheGeneration } from "./cacheGeneration";

/**
 * What happens when the server rejects the session mid-use (an access token that can no longer be
 * refreshed, a revoked account): sign out on this phone only, then open sign-in over the screen the
 * person was on, so finishing sign-in returns them there.
 *
 * `scope: "local"` matters: the session is already dead on the server, and a global sign-out would
 * be one more request that fails.
 *
 * Several queries usually fail together when this happens; only the first one acts.
 */
let currentPath = "/";
let recovering = false;

export function trackPath(path: string) {
  if (path !== "/sign-in") currentPath = path;
}

export function lastPath(): string {
  return currentPath;
}

/**
 * Account-switch privacy (5 Dec review): an authentication failure can arrive late, from a request made by an EARLIER
 * session (account A's request answering after B, or A again, has signed in). Signing out on that answer would end the
 * new, valid session. So before signing out, the CURRENT session is checked with the server:
 *   - "valid": the current session works; the failure belonged to an older session (or a token since refreshed): stay;
 *   - "dead": the server CONFIRMS it rejects the current session: sign out and sign in again, as before;
 *   - "unknown": anything else (offline, timeout, 5xx, 429, unrecognised): nothing is decided; a later refusal tries again.
 * And if the account changes while the check runs (cache generation), the old failure decides nothing.
 * `startedGeneration`: callers that know when their request started pass cacheGeneration() from then; a failure from
 * an earlier generation is ignored at once.
 */
export type SessionCheck = "valid" | "dead" | "unknown";

/**
 * Only a CONFIRMED rejection of the session is "dead" (5 Dec review): the auth server answered 401, or refused this
 * session by name (gone, expired, revoked, bad token), or there is no session at all. Anything else, a temporary
 * server failure (5xx), a rate limit (429), a timeout, no connection, a 403 without an auth reason, or an error this
 * app does not recognise, is "unknown": not evidence of anything, so nothing is decided and nobody is signed out.
 */
const REJECTION_CODES = new Set([
  "session_not_found", "session_expired", "refresh_token_not_found", "refresh_token_already_used",
  "bad_jwt", "no_authorization", "user_not_found", "not_authenticated",
]);
export function confirmedRejection(error: unknown): boolean {
  const e = (error ?? {}) as { status?: unknown; code?: unknown; name?: unknown; message?: unknown };
  const status = typeof e.status === "number" ? e.status : null;
  const code = typeof e.code === "string" ? e.code : "";
  if (e.name === "AuthSessionMissingError") return true;            // no session on this phone: nothing to keep
  if (REJECTION_CODES.has(code)) return true;
  if (status === 401) return true;
  if (status === 403 && typeof e.message === "string" && /jwt|session/i.test(e.message)) return true;
  return false;
}

export async function checkCurrentSession(getUser: () => Promise<{ data: { user: unknown } | null; error: unknown }> = () => supabase.auth.getUser() as never): Promise<SessionCheck> {
  try {
    const { data, error } = await getUser();
    if (!error && data?.user) return "valid";
    return error && confirmedRejection(error) ? "dead" : "unknown";
  } catch (e) {
    return confirmedRejection(e) ? "dead" : "unknown";
  }
}

export async function recoverFromAuthFailure(startedGeneration?: number, check: () => Promise<SessionCheck> = () => checkCurrentSession()): Promise<void> {
  if (startedGeneration !== undefined && startedGeneration !== cacheGeneration()) return;   // an earlier session's request
  if (recovering) return;
  recovering = true;
  const gen = cacheGeneration();
  try {
    const verdict = await check();
    if (gen !== cacheGeneration() || verdict !== "dead") return;   // another account meanwhile, or this session is fine
    await supabase.auth.signOut({ scope: "local" });
    router.push({ pathname: "/sign-in", params: { returnTo: currentPath, reason: "expired" } });
  } finally {
    // Long enough for the burst of failing queries to settle, short enough that a second real
    // expiry later in the session is still handled.
    setTimeout(() => {
      recovering = false;
    }, 3000);
  }
}
