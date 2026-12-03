/**
 * What came back from the browser after Google sign-in (WP2.3, 3 Dec).
 *
 * The code is accepted only from the exact return address this app sent Google to (its own scheme and
 * `auth-callback`): a staging callback is never read by the live app, nor the reverse, and nothing else that opens the
 * app is read as a sign-in. Even then, the code is only usable by this same sign-in: PKCE (lib/supabase.ts) keeps the
 * verifier on this phone, so a code from anywhere else cannot be exchanged, and an exchanged code cannot be used twice.
 *
 * Google or Supabase can come back with an error instead (the person refused, or the request expired): that is told
 * plainly, not as a configuration fault.
 */
export type AuthReturn =
  | { kind: "code"; code: string }
  | { kind: "refused" }      // error=… on the return: refused, cancelled on Google's page, or expired
  | { kind: "no_code" }      // the right address, but no code and no error
  | { kind: "wrong_place" }; // not this app's return address

function params(part: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of part.split("&")) {
    if (!pair) continue;
    const i = pair.indexOf("=");
    const k = i < 0 ? pair : pair.slice(0, i);
    const v = i < 0 ? "" : pair.slice(i + 1);
    try { out.set(decodeURIComponent(k), decodeURIComponent(v.replace(/\+/g, " "))); } catch { /* malformed: ignored */ }
  }
  return out;
}

export function readAuthReturn(url: string | null | undefined, expected: string): AuthReturn {
  if (typeof url !== "string" || !url.startsWith(expected)) return { kind: "wrong_place" };
  const rest = url.slice(expected.length);
  if (rest !== "" && !rest.startsWith("?") && !rest.startsWith("#") && !rest.startsWith("/?") && rest !== "/") return { kind: "wrong_place" };
  const [beforeHash, hash = ""] = rest.split("#", 2);
  const query = beforeHash.includes("?") ? beforeHash.slice(beforeHash.indexOf("?") + 1) : "";
  const q = params(query);
  const h = params(hash);
  if (q.has("error") || h.has("error") || q.has("error_code") || h.has("error_code")) return { kind: "refused" };
  const code = q.get("code");
  return code && /^[A-Za-z0-9._~-]{8,512}$/.test(code) ? { kind: "code", code } : { kind: "no_code" };
}

export const AUTH_RETURN_TEXT = {
  refused: "Google sign-in was cancelled or didn't finish. Try again, or use your email.",
  failed: "Could not finish Google sign-in. Use your email instead.",
  // the right address but no code: usually a setting on our side, which the player cannot fix; told in plain words,
  // and reported as a fixed diagnostic (lib/crash.ts reportAuthReturn), not shown as configuration advice
  unfinished: "Google sign-in couldn't be finished right now. Please use your email, or try again later.",
} as const;
