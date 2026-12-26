import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { bearerToken } from "@/lib/supabase/bearer";
import { sameSiteJson } from "@/lib/deletion/request";
import { sessionOfToken } from "@/lib/deletion/code";
import { appleSubsFromUser } from "@/lib/apple/deletion";

/**
 * Who asks to close their account by code: the website (session cookie, same-site JSON only) or the app (its Supabase
 * access token in Authorization: Bearer). As for the photo routes: a request with an Authorization header is an APP
 * request and only the token counts (never a cookie fallback). Supabase Auth verifies the token (getUser) before
 * anything is read from it; the session id is then taken from that verified token. The e-mail address is the one
 * Supabase Auth holds for the account, never one from the request.
 */
type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
export type CodeCaller = { userId: string; email: string | null; appleLinked: boolean; sessionId: string; via: "app" | "web"; db: { rpc: Rpc }; site: Awaited<ReturnType<typeof createClient>> | null };
export type CodeCallerResult = { ok: true; caller: CodeCaller } | { ok: false; reason: "cross_site" | "signed_out" | "no_session" };

export async function deletionCaller(request: Request): Promise<CodeCallerResult> {
  if (request.headers.has("authorization")) {
    const token = bearerToken(request.headers.get("authorization"));
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!token || !url || !anon) return { ok: false, reason: "signed_out" };
    const player = createSupabaseClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    let user;
    try { ({ data: { user } } = await player.auth.getUser(token)); } catch { return { ok: false, reason: "signed_out" }; }
    if (!user?.id) return { ok: false, reason: "signed_out" };
    const sessionId = sessionOfToken(token);
    if (!sessionId) return { ok: false, reason: "no_session" };
    return { ok: true, caller: { userId: user.id, email: user.email ?? null, appleLinked: appleSubsFromUser(user).length > 0, sessionId, via: "app", db: player as unknown as { rpc: Rpc }, site: null } };
  }
  if (!sameSiteJson(request)) return { ok: false, reason: "cross_site" };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: "signed_out" };
  const { data } = await supabase.auth.getSession();
  const sessionId = sessionOfToken(data.session?.access_token);
  if (!sessionId) return { ok: false, reason: "no_session" };
  return { ok: true, caller: { userId: user.id, email: user.email ?? null, appleLinked: appleSubsFromUser(user).length > 0, sessionId, via: "web", db: supabase as unknown as { rpc: Rpc }, site: supabase } };
}
