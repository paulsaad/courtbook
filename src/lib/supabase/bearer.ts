import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { accountOpen } from "./accountOpen";

/**
 * The signed-in player behind an app request (M12.4). The app sends its Supabase access token in
 * `Authorization: Bearer <token>` — never in a URL, a body or a cookie. The token is checked with Supabase Auth
 * (getUser asks the Auth server, so an expired, revoked or forged token is refused), then a database client is built
 * that acts as that player: row-level security and auth.uid() apply exactly as they do in the app itself.
 *
 * Nothing here logs or returns the token. A missing or malformed header is refused without asking Auth.
 */
const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const clientFor = (url: string, anon: string, token: string) => createSupabaseClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { headers: { Authorization: `Bearer ${token}` } },
});

/** `signedInAt`: when this session last signed in (seconds), from the token Auth has just accepted; null if it says none. */
export type BearerPlayer = { userId: string; player: ReturnType<typeof clientFor>; signedInAt?: number | null };

/** The newest sign-in in the token's `amr` list, by recently_authenticated()'s own rule (objects with a whole-number
 *  timestamp). ONLY for a token Auth has accepted (playerFromBearer): nothing is verified here. */
export function lastSignIn(token: string): number | null {
  try {
    const { amr } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as { amr?: unknown };
    const times = (Array.isArray(amr) ? amr : [])
      .map((e) => (e && typeof e === "object" ? String((e as { timestamp?: unknown }).timestamp) : ""))
      .filter((t) => /^[0-9]{1,12}$/.test(t)).map(Number);
    return times.length ? Math.max(...times) : null;
  } catch { return null; }
}

export function bearerToken(header: string | null): string | null {
  if (!header || header.length > 8192) return null;
  const m = /^Bearer (\S+)$/.exec(header);
  return m && JWT.test(m[1]) ? m[1] : null;
}

/** 28 Dec: the account must also be OPEN in the database (accountOpen: no deletion record in an open state), not
 *  only accepted by Auth. `deletionFlow`: only the account-deletion routes themselves (Apple revocation), which a
 *  closing account must still reach — the database's allowlist counterpart. */
export async function playerFromBearer(request: Request, opts: { deletionFlow?: true } = {}): Promise<BearerPlayer | null> {
  const r = await bearerOrRefusal(request, opts);
  return "refused" in r ? null : r;
}

/** The same, saying WHY it is refused (Aux W1, 29 Dec): "signed_out" (no token Auth accepts), "blocked" (the account's
 *  deletion is requested or under way) or "unknown" (the database could not be read just now: never told as an expired
 *  sign-in). See accountRefusal. */
export async function bearerOrRefusal(request: Request, opts: { deletionFlow?: true } = {}): Promise<BearerPlayer | { refused: "signed_out" | "blocked" | "unknown" }> {
  const signedOut = { refused: "signed_out" } as const;
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return signedOut;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return signedOut;
  const player = clientFor(url, anon, token);
  let user;
  try { ({ data: { user } } = await player.auth.getUser(token)); } catch { return signedOut; }
  if (!user?.id) return signedOut;
  if (!opts.deletionFlow) {
    const state = await accountOpen(user.id);
    if (state !== "open") return { refused: state };
  }
  return { userId: user.id, player, signedInAt: lastSignIn(token) };
}
