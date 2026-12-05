import { router } from "expo-router";
import { supabase } from "./supabase";
import { cacheGeneration } from "./cacheGeneration";
import { classify } from "./errors";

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
 *   - "dead": the server refuses the current session: sign out and sign in again, as before;
 *   - "unknown": no answer (offline): nothing is decided now; the next refused request tries again.
 * And if the account changes while the check runs (cache generation), the old failure decides nothing.
 * `startedGeneration`: callers that know when their request started pass cacheGeneration() from then; a failure from
 * an earlier generation is ignored at once.
 */
export type SessionCheck = "valid" | "dead" | "unknown";
export async function checkCurrentSession(getUser: () => Promise<{ data: { user: unknown } | null; error: unknown }> = () => supabase.auth.getUser() as never): Promise<SessionCheck> {
  try {
    const { data, error } = await getUser();
    if (!error && data?.user) return "valid";
    return error && classify(error).kind === "network" ? "unknown" : "dead";
  } catch (e) {
    return classify(e).kind === "network" ? "unknown" : "dead";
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
