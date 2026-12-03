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
  currentUser: () => Promise<LinkUser | null>;
  credential: () => Promise<AppleCredential>;
  link: (c: { provider: "apple"; token: string; nonce: string }) => Promise<{ error: { code?: string; message?: string } | null }>;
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

export async function connectApple(d: LinkDeps): Promise<LinkResult> {
  const before = await d.currentUser();
  if (!before) return { ok: false, message: LINK_TEXT.signedOut };
  if (hasApple(before)) return { ok: false, message: LINK_TEXT.already };

  const c = await d.credential();
  if (c.kind === "cancelled") return { ok: false, cancelled: true };
  if (c.kind !== "ok") return { ok: false, message: LINK_TEXT.failed };

  const now = await d.currentUser();
  if (!now || now.id !== before.id) return { ok: false, message: LINK_TEXT.signedOut };

  let error: { code?: string; message?: string } | null;
  try { ({ error } = await d.link({ provider: "apple", token: c.token, nonce: c.rawNonce })); }
  catch { error = { code: "no_answer" }; }
  if (!error) return { ok: true };
  if (error.code === "identity_already_exists") return { ok: false, message: LINK_TEXT.taken };
  if (error.code === "manual_linking_disabled") return { ok: false, message: LINK_TEXT.off };
  // Any other answer, or none, is uncertain: the link may have been made. The account's identities are read again from
  // the server; only they decide whether Apple is shown as connected (never the request's outcome alone).
  const after = await d.currentUser().catch(() => null);
  if (after && after.id === before.id) {
    return hasApple(after) ? { ok: true } : { ok: false, message: LINK_TEXT.failed };   // the server answered: authoritative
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

/** The real dependencies: the signed-in session and Apple's sheet without name or email (linking needs neither). */
export function liveLinkDeps(auth: {
  getUser: () => Promise<{ data: { user: LinkUser | null } }>;
  linkIdentity: (c: { provider: "apple"; token: string; nonce: string }) => Promise<{ error: { code?: string; message?: string } | null }>;
}): LinkDeps {
  return {
    currentUser: async () => (await auth.getUser()).data.user,
    credential: () => appleCredential(false),
    link: (c) => auth.linkIdentity(c),
  };
}
