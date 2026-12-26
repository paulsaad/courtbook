/**
 * M2 (0086): closing your own account from the app. One confirmation, no undo (D1); never says the data IS deleted (D5).
 *
 * The app does not call the website: close_my_account runs with the person's own session (the database decides who
 * may, and refuses staff and admins with nothing changed). From its commit every write by this account is refused.
 * Then the app asks the Auth server to end every session (shared/signOutAll.ts: confirmed, never assumed) and signs
 * this phone out whatever the answer. If the server does not confirm, other devices can still renew until the server
 * bans the sign-in (retry route, every 15 minutes, or the admin page); the database refuses their writes from the
 * close. Already-issued access tokens work until they expire in every case. Banning the sign-in, removing the data
 * and deleting the sign-in happen on the server, not here.
 *
 * The wording is the website's (src/lib/deletion/copy.ts); a test keeps the two identical.
 */
import { DISPLAY_LOCALE, tr } from "./i18n";
import { revokeAllSessions, type SignOutAllAuth } from "../shared/signOutAll";
import {
  NO_OWN_SESSION, ownSession, verifyCodeSameAccount, wrongAccountText, type CodeStore, type SessionStore,
} from "./sameAccount";
// the texts the screens and tests use, from the one shared rule (review 29 Nov)
export { NO_OWN_SESSION, OTHER_ACCOUNT_RESTORED, OTHER_ACCOUNT_SIGNED_OUT, OTHER_ACCOUNT_UNCONFIRMED } from "./sameAccount";
import { passwordErrorText } from "./passwordSignIn";
import { APP_NAME } from "./brand";

export const CONFIRM_TITLE = `Delete your ${APP_NAME} account?`;
/** What deleting does: shared by the immediate deletion and the 24-hour request, so both warn the same way (website copy.ts). */
export const CONFIRM_EFFECTS =
  "Your upcoming bookings and the games you organise are " +
  "cancelled under the club's usual rules, and players in your games are told. Your name, phone number, email sign-in, " +
  "levels, favourite clubs, saved playing areas and chat messages are deleted. Records a club or the law needs, such as " +
  "past bookings and payments, are kept " +
  "without your name.";
export const CONFIRM_TEXT = "You'll be signed out straight away and can't undo this. " + CONFIRM_EFFECTS;
export const CLOSED_TITLE = "Your account is closed.";
export const CLOSED_TEXT =
  "We're processing the deletion of your data. You've been signed out. Records a club or the law needs us to keep, " +
  "such as past bookings and payments, are kept without your name.";

export const CLOSE_MESSAGES: Record<string, string> = {
  // 0151 (N-1, website DeleteAccount.tsx): staff can delete their accounts; staff_role now only answers a club role
  // that changed while the account was being closed. Nothing was changed, so try again.
  staff_role: "Your club role changed while we were closing your account, so nothing was changed. Please try again.",
  admin_role: `Admin accounts can't be deleted here. Contact ${APP_NAME} support.`,
};
export const CLOSE_FAILED = "That didn't work, and nothing was changed. Please try again.";
/** Review 23 Nov: the app closes only while automatic processing runs (the website processes on the spot). */
export const PROCESSING_PAUSED = `Deleting your account from the app is paused for a moment, and nothing was changed. Please try again later, or delete it on the ${APP_NAME} website: Profile → Delete my account.`;
/** Review 23 Nov: closing needs a recent sign-in; a stale session gets an email code first, then the same confirmation. */
export const REAUTH_TEXT = "For your security, enter the sign-in code we've just emailed to";
/** Same wording as the website (src/lib/deletion/copy.ts legacyRequestText). */
export function legacyRequestText(requestedAt: string | null | undefined): string {
  const t = requestedAt ? new Date(requestedAt) : null;
  const when = t && !Number.isNaN(t.getTime())
    ? new Date(t.getTime() + 24 * 3_600_000).toLocaleString(DISPLAY_LOCALE, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" })
    : null;
  return `You asked to delete your account in the app. ${tr(when ? `It will be deleted after ${when} (Beirut time)` : "It will be deleted after 24 hours")} unless you keep it. Until then you can't make bookings, join games or send messages.`;
}

/**
 * Same wording as the website (dev/117 0ece1718 graceRequestText): the 24-hour request made from the relay choice.
 * Never "within 24 hours": the deletion is scheduled and can take longer to complete.
 */
export function graceRequestText(requestedAt: string | null | undefined): string {
  const t = requestedAt ? new Date(requestedAt) : null;
  const when = t && !Number.isNaN(t.getTime())
    ? new Date(t.getTime() + 24 * 3_600_000).toLocaleString(DISPLAY_LOCALE, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" })
    : null;
  return `You asked to delete your account. Its deletion is scheduled for ${when ? `after ${when} (Beirut time)` : "24 hours after your request"} and can take longer to complete. Until then your account is locked: you can't make bookings, join games or send messages. You can keep your account until the deletion is processed.`;
}

type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
type SignOut = (opts: { scope: "global" | "local" }) => PromiseLike<{ error: unknown } | unknown>;
/** getUser: the follow-up read after a lost answer trusts a null state only while Auth still confirms this account (Main M5c). */
type CloseAuth = SignOutAllAuth & { getUser?: () => PromiseLike<{ data: { user: { id: string } | null }; error: unknown }> };

const isClosed = (data: unknown) => !!(data && typeof data === "object" && (data as { closed?: unknown }).closed === true);

// follow-up 27 Nov: auth.signOut({ scope: "global" }) reported success on a 401/403/404 without revoking anything.
// Now the revocation is confirmed by the server (revokeAllSessions); this phone is signed out in every case.
async function signOutEverywhere(auth: CloseAuth) {
  const r = await revokeAllSessions(auth);
  if (r === "failed") {
    try { await auth.signOut({ scope: "local" }); } catch { /* the database lock-out still applies */ }
  }
}

export type CloseResult = { ok: true; handovers?: number } | { ok: false; message: string; unknown?: true } | { ok: false; reauth: true };
/** A7 (26 Dec): the close's answer and the follow-up read both failed, so the outcome is unknown. */
export const CLOSE_UNKNOWN =
  "We couldn't confirm whether your account was closed. Check your connection, then open this page again. If it was closed, you'll be signed out and told so.";   // = src/lib/deletion/copy.ts (dev/117 01925b5c)
/** 16 Dec (decision 5, draft 0152): shown after the account of a club's only owner is closed and handed over. 16 Dec night
 * (Main's 0151, Paul's deletion boundary check): the club is hidden at once while the hand-over is pending. */
export const HANDOVER_TEXT = "You were the only owner of a club on MatchSlot. The club is hidden and takes no new bookings until MatchSlot hands it over to another owner; existing bookings stay. MatchSlot will contact you, then your account is deleted.";   // = src/lib/deletion/copy.ts (#511 2be2abb1)

export async function closeMyAccount(rpc: Rpc, auth: CloseAuth): Promise<CloseResult> {
  let error: { message?: string } | null = null;
  let data: unknown = null;
  try { ({ data, error } = await rpc("close_my_account", { p_via: "app" })); } catch { error = { message: "network" }; }
  // club staff (0152): close_my_account itself ends the club roles, or holds a sole owner's account while MatchSlot hands
  // the club over; its answer says how many clubs wait. staff_role = the club role changed during the close (0151 N-1).
  const handovers = Number((data as { handovers?: unknown } | null)?.handovers ?? 0) || 0;
  if (error) {
    if (error.message === "reauth_required") return { ok: false, reauth: true };   // nothing written; ask for a code
    if (error.message === "processing_unavailable") return { ok: false, message: PROCESSING_PAUSED };
    const refused = CLOSE_MESSAGES[error.message ?? ""];
    if (refused) return { ok: false, message: refused };
    // the close may have committed before the answer was lost: read the account's state. Same three outcomes as the
    // website (dev/117 01925b5c closeOutcome, Main M5 26-27 Dec):
    //   closed      → carry on; 'held' = a sole owner's club waits for MatchSlot's hand-over, so say so (M5b);
    //   not closed  → only when Auth still confirms this account: my_account_deletion answers null both for "no request"
    //                 and for a signed-out caller, and a committed close revokes the sessions (M5c);
    //   otherwise   → we can't tell (never "nothing was changed" without a read that shows it).
    try {
      const s = await rpc("my_account_deletion", {});
      if (!s.error) {
        if (isClosed(s.data)) {
          await signOutEverywhere(auth);
          return (s.data as { status?: unknown }).status === "held" ? { ok: true, handovers: 1 } : { ok: true };
        }
        const u = auth.getUser ? await auth.getUser() : null;
        if (u && !u.error && u.data.user) return { ok: false, message: CLOSE_FAILED };
      }
    } catch { /* offline */ }
    return { ok: false, message: CLOSE_UNKNOWN, unknown: true };
  }
  await signOutEverywhere(auth);
  return handovers > 0 ? { ok: true, handovers } : { ok: true };
}

type Otp = {
  getUser: () => PromiseLike<{ data: { user: { email?: string | null } | null } }>;
  signInWithOtp: (a: { email: string; options: { shouldCreateUser: boolean } }) => PromiseLike<{ error: unknown }>;
  verifyOtp: (a: { email: string; token: string; type: "email" }) => PromiseLike<{ data?: { user?: { id: string } | null } | null; error: unknown }>;
};
/** Emails a sign-in code to the account's own address (never creates an account). Returns the address, or a message. */
export const REAUTH_UNREACHABLE = `We couldn't reach ${APP_NAME} just now. Check your connection and try again.`;
export async function sendReauthCode(otp: Otp): Promise<{ email: string } | { message: string; email?: string }> {
  // review 30 Nov: getUser can reject (network); then no address is known and nothing is sent, the person retries
  let email: string | null | undefined;
  try { email = (await otp.getUser()).data.user?.email; } catch { return { message: REAUTH_UNREACHABLE }; }
  if (!email) return { message: `We couldn't send you a sign-in code. Contact ${APP_NAME} support to delete your account.` };
  let error: unknown = null;
  try { ({ error } = await otp.signInWithOtp({ email, options: { shouldCreateUser: false } })); } catch { error = true; }
  // E7: the address comes back even when sending failed (or was rate-limited), so the screen can still offer the
  // password confirmation; the database's 10-minute rule is unchanged either way
  return error ? { message: "We couldn't send the code just now. Please try again in a minute.", email } : { email };
}
type PasswordAuth = SessionStore & {
  signInWithPassword: (a: { email: string; password: string }) =>
    PromiseLike<{ data?: { user?: { id: string } | null } | null; error: { message?: string; status?: number; code?: string } | null }>;
};
type CodeAuth = Otp & CodeStore;

/**
 * E7: the store-reviewer account signs in with a password and cannot read the emailed code. Confirming with the password
 * is a fresh sign-in of the same account (the address is the account's own, from getUser), which the database's own
 * 10-minute rule accepts exactly as it accepts the code. The server never grants recency. Accounts without a password
 * get the ordinary "don't match" text and nothing changes. The fresh sign-in must be the same account (wrongAccountText).
 */
export async function passwordAndClose(pw: PasswordAuth, rpc: Rpc, auth: CloseAuth, email: string, password: string): Promise<CloseResult> {
  const before = await ownSession(pw);
  if (!before) return { ok: false, message: NO_OWN_SESSION };
  let res: Awaited<ReturnType<PasswordAuth["signInWithPassword"]>>;
  try { res = await pw.signInWithPassword({ email, password }); } catch { res = { error: { message: "network" } }; }
  if (res.error) return { ok: false, message: passwordErrorText(res.error, "store") };
  const wrong = await wrongAccountText(pw, before, res.data?.user?.id);
  if (wrong) return { ok: false, message: wrong };
  return closeMyAccount(rpc, auth);
}

/** A fresh sign-in from the emailed code, then the same close; the same-account check as for the password (29 Nov). */
export async function verifyAndClose(otp: CodeAuth, rpc: Rpc, auth: CloseAuth, email: string, code: string): Promise<CloseResult> {
  const v = await verifyCodeSameAccount(otp, email, code);
  if (!v.ok) return v;
  return closeMyAccount(rpc, auth);
}

/** The SIGNED-IN account's closing status, asked with that account's own token (`rpc` is bound to it by the caller). */
export async function accountStatus(rpc: Rpc): Promise<"closed" | "open" | "unknown"> {
  try {
    const { data, error } = await rpc("my_account_deletion", {});
    if (error) return "unknown";
    return isClosed(data) ? "closed" : "open";
  } catch { return "unknown"; }
}

/**
 * At sign-in and cold start: a session for an account that is already closed (another device closed it, or this
 * phone's close answer was lost) is ended, and that account's phone records are removed (`forget`). Only once the server
 * SAYS closed: an open (or unreadable) account keeps its unresolved reservation and payment records.
 *
 * Final release gate 5 (8 Dec evening): the answer can arrive after the person switched to another account. `rpc` must be
 * bound to the checked account's own token (lib/session.tsx), so the answer is about THAT account; `stillCurrent` says
 * whether it is still the signed-in one. If it is not, nobody is signed out (the local sign-out would end the OTHER
 * account's session) and only the checked account's records are removed.
 */
export async function signOutIfClosed(rpc: Rpc, signOut: SignOut, forget?: () => Promise<unknown>, stillCurrent: () => boolean = () => true): Promise<boolean> {
  if ((await accountStatus(rpc)) !== "closed") return false;
  if (stillCurrent()) await signOut({ scope: "local" });
  if (forget) { try { await forget(); } catch { /* best effort: only that account's key can read it */ } }
  return stillCurrent();
}
