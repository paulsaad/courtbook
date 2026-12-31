import { appleCredential, type AppleCredential } from "./appleAuth";

/**
 * A1 (#187): connect Sign in with Apple to the account that is signed in, from Profile only.
 *
 * - Only from a signed-in session, and only with Apple's identity token and its nonce: never started or decided by an
 *   email, name, phone number or any other match (#187 rule 1; guarded by appleLink.test "L8").
 * - An Apple ID that already belongs to another account is refused by Supabase (manual linking never moves an
 *   identity). Nothing is merged and nothing is retried.
 * - One Apple ID per account: an account that already has one is refused before Apple's sheet opens.
 * - The account is captured before the sheet opens; if a different account is signed in when Apple answers (signed
 *   out, or switched on another screen), nothing is linked.
 * - Supabase "manual linking" must be on (staging and live, each with Paul's approval); while it is off, linking is
 *   "not available yet".
 *
 * On success Supabase returns the session with the new identity and notifies the session listeners (USER_UPDATED),
 * so account deletion sees the Apple identity at once and asks Apple to revoke it (lib/appleDeletion.ts).
 */
export type LinkUser = { id: string; identities?: { provider?: string }[] | null };
export type LinkDeps = {
  /** The server's view of the signed-in account (identities included). */
  currentUser: () => Promise<LinkUser | null>;
  /** The stored session's account and access token, or null. */
  session: () => Promise<{ userId: string; token: string } | null>;
  credential: () => Promise<AppleCredential>;
  /**
   * The link request itself, sent with `auth.token` — the initiating account's token — never with whatever session is
   * current when it leaves (review of #192, 3 Dec). `forUser` is that account, for anything done after the answer.
   */
  link: (c: { provider: "apple"; token: string; nonce: string }, auth: { token: string; forUser: string }) => Promise<{ error: { code?: string; message?: string } | null }>;
  /** #202: after a confirmed connection, hand Apple's one-time code to the server for `forUser` (fire and forget). */
  afterLink?: (forUser: string, code: string | null) => void;
};
/**
 * unconfirmed: the link may or may not have been made, and the server could not be asked (or another account is signed
 * in now): never "nothing was changed". The screen offers "Check again", which asks the server (recheckApple).
 */
export type LinkResult = { ok: true } | { ok: false; cancelled?: true; message?: string; unconfirmed?: true };

export const LINK_TEXT = {
  button: "Connect Sign in with Apple",
  hint: "Then you can sign in with Apple or your current way.",
  done: "Apple is connected. You can now sign in with Apple too.",
  already: "Apple is already connected to this account.",
  taken: "This Apple ID already has its own account. Sign in with Apple to use that account. Nothing was changed.",
  off: "Connecting Apple isn't available yet. Nothing was changed.",
  signedOut: "You were signed out before Apple answered. Nothing was changed.",
  failed: "Apple couldn't be connected. Nothing was changed. Try again.",
  unconfirmed: "We couldn't confirm whether Apple was connected. Check again in a moment.",
  checkAgain: "Check again",
} as const;

export function hasApple(user: LinkUser | null | undefined): boolean {
  return !!user?.identities?.some((i) => i.provider === "apple");
}

/**
 * Links Apple to `forUser`, the account whose Profile started it. Every step re-checks that account: before the sheet,
 * after it, and the request carries that account's own token, so it can only ever link that account.
 */
export async function connectApple(d: LinkDeps, forUser: string): Promise<LinkResult> {
  const before = await d.currentUser();
  if (!before || before.id !== forUser) return { ok: false, message: LINK_TEXT.signedOut };
  if (hasApple(before)) return { ok: false, message: LINK_TEXT.already };

  const c = await d.credential();
  if (c.kind === "cancelled") return { ok: false, cancelled: true };
  if (c.kind !== "ok") return { ok: false, message: LINK_TEXT.failed };

  const now = await d.currentUser();
  if (!now || now.id !== forUser) return { ok: false, message: LINK_TEXT.signedOut };
  const auth = await d.session().catch(() => null);
  if (!auth || auth.userId !== forUser) return { ok: false, message: LINK_TEXT.signedOut };   // nothing was sent

  let error: { code?: string; message?: string } | null;
  try { ({ error } = await d.link({ provider: "apple", token: c.token, nonce: c.rawNonce }, { token: auth.token, forUser })); }
  catch { error = { code: "no_answer" }; }
  const connected = (): LinkResult => { try { d.afterLink?.(forUser, c.code); } catch { /* never blocks */ } return { ok: true }; };
  if (!error) return connected();
  if (error.code === "identity_already_exists") return { ok: false, message: LINK_TEXT.taken };
  if (error.code === "manual_linking_disabled") return { ok: false, message: LINK_TEXT.off };
  // Any other answer, or none, is uncertain: the link may have been made. The account's identities are read again from
  // the server; only they decide whether Apple is shown as connected (never the request's outcome alone).
  const after = await d.currentUser().catch(() => null);
  if (after && after.id === forUser) {
    return hasApple(after) ? connected() : { ok: false, message: LINK_TEXT.failed };   // the server answered: authoritative
  }
  // The server could not be asked, or another account is signed in now: whether the link was made is not known.
  return { ok: false, message: LINK_TEXT.unconfirmed, unconfirmed: true };
}

/** "Check again" after an unconfirmed link: the server's answer for the same account, or still unknown. */
export async function recheckApple(d: Pick<LinkDeps, "currentUser">, accountId: string): Promise<"connected" | "not_connected" | "unknown"> {
  const u = await d.currentUser().catch(() => null);
  if (!u || u.id !== accountId) return "unknown";
  return hasApple(u) ? "connected" : "not_connected";
}

/** GoTrue's error code from an error body ({ error_code } on current servers, { code } on some). */
function errorCode(body: unknown): string | undefined {
  const b = (body ?? {}) as { error_code?: unknown; code?: unknown };
  if (typeof b.error_code === "string") return b.error_code;
  if (typeof b.code === "string") return b.code;
  return undefined;
}

/**
 * The real dependencies: the signed-in session and Apple's sheet without name or email (linking needs neither).
 *
 * The link is the same request supabase-js's linkIdentity makes (POST /auth/v1/token?grant_type=id_token with
 * link_identity), but sent with the initiating account's token, which linkIdentity cannot take: it always uses the
 * session current when the request leaves. Its answer (a new session for that account) is not stored; instead, if the
 * same account is still signed in, its own session is refreshed so its user (identities included) is current, and
 * account deletion sees Apple at once. No refresh is made for any other account.
 */
export function liveLinkDeps(
  auth: {
    getUser: () => Promise<{ data: { user: LinkUser | null } }>;
    getSession: () => Promise<{ data: { session: { access_token: string; user: { id: string } } | null } }>;
    refreshSession: () => Promise<unknown>;
  },
  server: { origin: string; anonKey: string; fetch?: typeof fetch },
): LinkDeps {
  const f = server.fetch ?? fetch;
  return {
    currentUser: async () => (await auth.getUser()).data.user,
    session: async () => {
      const s = (await auth.getSession()).data.session;
      return s ? { userId: s.user.id, token: s.access_token } : null;
    },
    credential: () => appleCredential(false),
    link: async (c, a) => {
      const res = await f(`${server.origin}/auth/v1/token?grant_type=id_token`, {
        method: "POST",
        // the same request and headers supabase-js sends (API version 2024-01-01: errors carry a string `code`)
        headers: { "Content-Type": "application/json", apikey: server.anonKey, Authorization: `Bearer ${a.token}`, "X-Supabase-Api-Version": "2024-01-01" },
        body: JSON.stringify({ provider: c.provider, id_token: c.token, nonce: c.nonce, link_identity: true }),
      });
      if (res.ok) {
        const still = (await auth.getSession().catch(() => null))?.data.session?.user.id;
        if (still === a.forUser) await auth.refreshSession().catch(() => {});
        return { error: null };
      }
      const body = await res.json().catch(() => null);
      return { error: { code: errorCode(body) ?? `http_${res.status}` } };
    },
  };
}
