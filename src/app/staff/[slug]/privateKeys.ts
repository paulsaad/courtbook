/** Paul's P2 (12 Dec): the private search cookie's names, lifetime and binding (shared by the action and the pages). */
export type Area = "customers" | "bookings";
export const PRIVATE_MAX_AGE = 30 * 60;
/** One name per club (and the club's own /staff/<slug> path): a sign-out clears every club's cookies through the same
 *  cookie store as the session cookies (a name can be set only once per response). */
export const cookieName = (slug: string, area: Area, k: "q" | "c") => `ms_${slug.replace(/-/g, "_")}_${area}_${k}`;
export const privateCookiesOf = (slug: string) => [cookieName(slug, "customers", "q"), cookieName(slug, "customers", "c"), cookieName(slug, "bookings", "q")];

/** Review of #441 (12 Dec): a value is valid only for the session, the account, the club and the role that stored it.
 *  Signing out, signing in as someone else (a new session), or a change or loss of the role at this club makes every
 *  stored search unreadable (it is ignored, and cleared at sign-out where the browser sends it). */
export type Binding = { u: string; s: string; k: string; r: string };
export const seal = (b: Binding, v: string) => Buffer.from(JSON.stringify({ u: b.u, s: b.s, k: b.k, r: b.r, v }), "utf8").toString("base64url");
export function unseal(raw: string | undefined, b: Binding): string | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    return o && o.u === b.u && o.s === b.s && o.k === b.k && o.r === b.r && typeof o.v === "string" ? o.v : null;
  } catch { return null; }
}
/** The signed-in session's id (the access token's session_id claim). The account itself was verified by getUser. */
type AuthLike = { auth: { getSession: () => Promise<{ data: { session: { access_token: string } | null } }> } };
export async function sessionIdOf(supabase: AuthLike): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token?.split(".")[1];
  if (!t) return "";
  try { return String(JSON.parse(Buffer.from(t, "base64url").toString("utf8")).session_id ?? ""); } catch { return ""; }
}
