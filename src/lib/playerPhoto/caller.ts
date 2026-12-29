import "server-only";
import { accountOpen } from "@/lib/supabase/accountOpen";
import { createClient } from "@/lib/supabase/server";
import { bearerOrRefusal } from "@/lib/supabase/bearer";
import { sameOrigin } from "@/lib/playerPhoto/shared";

/**
 * Who is asking, for the photo routes: the website (its session cookie) or the app (its Supabase access token in
 * `Authorization: Bearer`, checked with Supabase Auth by playerFromBearer).
 *
 * - A request that carries an Authorization header is an APP request, and only the token counts. Supabase Auth is asked
 *   about the token every time: a missing, malformed, forged or expired token is refused, and so is a token whose
 *   session Auth no longer accepts. We do not claim that signing out elsewhere revokes an access token at once: an
 *   access token can stay usable until it expires unless Auth refuses its session (docs/profile-photo/API.md; staging
 *   test S-REVOKE records the real behaviour). A refused token NEVER falls back to a cookie, so a request cannot be
 *   authenticated as one player by its token and as another by its cookie.
 * - A request without one is a WEBSITE request: the cookie session, and for a change (POST/DELETE) the same-origin
 *   check first, as before. Cross-site forgery needs the browser to attach the cookie by itself; an app request
 *   carries no cookie, and a browser on another site cannot set an Authorization header on our routes without a CORS
 *   preflight that these routes never answer.
 *
 * `db` acts as that player (row-level security and auth.uid() apply), for the reads and the removal that run as the
 * player. The upload itself is still written by the server key (set_player_photo refuses anyone else).
 */
export type PhotoCaller = {
  userId: string;
  via: "app" | "site";
  db: { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }> };
};
export type PhotoCallerResult = { ok: true; caller: PhotoCaller } | { ok: false; reason: "cross_site" | "signed_out" | "blocked" | "unknown" };

export async function photoCaller(request: Request, opts: { change: boolean }): Promise<PhotoCallerResult> {
  if (request.headers.has("authorization")) {
    const who = await bearerOrRefusal(request);
    if ("refused" in who) return { ok: false, reason: who.refused };
    return { ok: true, caller: { userId: who.userId, via: "app", db: who.player as unknown as PhotoCaller["db"] } };
  }
  if (opts.change && !sameOrigin(request)) return { ok: false, reason: "cross_site" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "signed_out" };
  const state = await accountOpen(user.id);
  if (state !== "open") return { ok: false, reason: state };   // 28 Dec: database, not only Auth
  return { ok: true, caller: { userId: user.id, via: "site", db: supabase as unknown as PhotoCaller["db"] } };
}
