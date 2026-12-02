/**
 * Review 29 Nov: a fresh sign-in made to confirm a deletion (email code or password) must be the SAME account that was
 * signed in. Shared by the ordinary close (accountClosing.ts) and the Apple email-code fallback (DeleteAccount.tsx).
 * If it is another account, nothing may proceed: the original session is put back or, failing that, the other one is
 * ended on this phone, and the text says only what the phone's session store then confirms.
 */
export type AuthSession = { access_token: string; refresh_token: string; user?: { id: string } | null };
/** The phone's own session store (supabase.auth): read it, put a session back, end it on this phone. */
export type SessionStore = {
  getSession: () => PromiseLike<{ data: { session: AuthSession | null } }>;
  setSession: (s: { access_token: string; refresh_token: string }) => PromiseLike<{ error: unknown }>;
  signOut: (o: { scope: "local" }) => PromiseLike<unknown>;
};
export type CodeStore = SessionStore & {
  verifyOtp: (a: { email: string; token: string; type: "email" }) => PromiseLike<{ data?: { user?: { id: string } | null } | null; error: unknown }>;
};
export type OwnSession = AuthSession & { user: { id: string } };

export const NO_OWN_SESSION = "Please sign in again before deleting your account.";
export const CODE_DIDNT_WORK = "That code didn't work. Check it, or send a new one.";
export const OTHER_ACCOUNT_RESTORED =
  "That sign-in opened a different account, so nothing was closed. You are still signed in as before.";
export const OTHER_ACCOUNT_SIGNED_OUT =
  "That sign-in opened a different account, so nothing was closed. This phone is now signed out: sign in again to your own account.";
export const OTHER_ACCOUNT_UNCONFIRMED =
  "That sign-in opened a different account, so nothing was closed. This phone may still be signed in to that account: go to Profile, sign out, then sign in to your own account.";

/** The account signed in before a fresh sign-in, or null (then no fresh sign-in is attempted). */
export async function ownSession(a: SessionStore): Promise<OwnSession | null> {
  let s: AuthSession | null = null;
  try { s = (await a.getSession()).data.session; } catch { s = null; }
  return s && s.user?.id ? (s as OwnSession) : null;
}
async function signedInId(a: SessionStore): Promise<string | null | undefined> {
  try { return (await a.getSession()).data.session?.user?.id ?? null; } catch { return undefined; }   // undefined: unknown
}

/** After a fresh sign-in that returned `newId`: null when it is the same account, otherwise the confirmed outcome text. */
export async function wrongAccountText(a: SessionStore, before: OwnSession, newId: string | null | undefined): Promise<string | null> {
  if (newId && newId === before.user.id) return null;
  try { await a.setSession({ access_token: before.access_token, refresh_token: before.refresh_token }); } catch { /* checked below */ }
  if ((await signedInId(a)) === before.user.id) return OTHER_ACCOUNT_RESTORED;
  try { await a.signOut({ scope: "local" }); } catch { /* checked below */ }
  const now = await signedInId(a);
  if (now === before.user.id) return OTHER_ACCOUNT_RESTORED;
  if (now === null) return OTHER_ACCOUNT_SIGNED_OUT;
  return OTHER_ACCOUNT_UNCONFIRMED;
}

/** The emailed code as a fresh sign-in of the same account. Nothing else happens here; the caller decides what follows. */
export async function verifyCodeSameAccount(a: CodeStore, email: string, code: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const before = await ownSession(a);
  if (!before) return { ok: false, message: NO_OWN_SESSION };
  let res: Awaited<ReturnType<CodeStore["verifyOtp"]>>;
  try { res = await a.verifyOtp({ email, token: code.replace(/\D/g, ""), type: "email" }); } catch { return { ok: false, message: CODE_DIDNT_WORK }; }
  if (res.error) return { ok: false, message: CODE_DIDNT_WORK };
  const wrong = await wrongAccountText(a, before, res.data?.user?.id);
  return wrong ? { ok: false, message: wrong } : { ok: true };
}
