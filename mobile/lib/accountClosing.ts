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
import { type SignOutAllAuth } from "../shared/signOutAll";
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
  "cancelled under the club's usual rules, and players in your games are told. " +
  // Paul A4 / Main M7.4 (27 Dec): lessons go at once on both routes and "Keep my account" doesn't bring them back
  "Your lessons are cancelled straight away (a coach's upcoming lessons; your places and lesson requests), and keeping " +
  "your account doesn't restore them. Your name, phone number, email sign-in, " +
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

/**
 * Main's correction 1 (27 Dec night): every deletion call is BOUND to the account it is for. `token` is that account's
 * own access token, from the one session read that also checked the account; the caller sends the request with it
 * (bearerRpc). A switch between the check and the call can therefore never send it as another account.
 */
type Rpc = (fn: string, args: Record<string, unknown>, token?: string) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
type Builder = PromiseLike<{ data: unknown; error: { message?: string } | null }> & { setHeader?: (k: string, v: string) => PromiseLike<{ data: unknown; error: { message?: string } | null }> };
/** The production Rpc: the request carries `token`; without a token, or a client that can't set it, nothing is sent
 *  (fail closed, as session.tsx rpcAs: an unbound builder is never awaited). */
export function bearerRpc(raw: (fn: string, args: Record<string, unknown>) => unknown): Rpc {
  return (fn, args, token) => {
    if (!token) return Promise.resolve({ data: null, error: { message: "account_token_unavailable" } });
    const call = raw(fn, args) as Builder;
    if (typeof call?.setHeader !== "function") return Promise.resolve({ data: null, error: { message: "account_token_unbound" } });
    return call.setHeader("Authorization", `Bearer ${token}`);
  };
}
/** One session read: whose session, and its token. */
export async function sessionSnapshot(auth: Pick<SignOutAllAuth, "getSession">): Promise<{ userId: string; token: string } | null> {
  try {
    const ses = (await auth.getSession()).data.session as { access_token?: string; user?: { id?: string } } | null;
    return ses?.user?.id && ses.access_token ? { userId: ses.user.id, token: ses.access_token } : null;
  } catch { return null; }
}
type SignOut = (opts: { scope: "global" | "local" }) => PromiseLike<{ error: unknown } | unknown>;
/** getUser: the follow-up read after a lost answer trusts a null state only while Auth confirms the asking account (Main M5c, M3). */
export type CloseAuth = SignOutAllAuth & { getUser?: () => PromiseLike<{ data: { user: { id: string } | null }; error: unknown }> };

/**
 * Main M3 (27 Dec, identity; = website dev/117 11d186a8 ownDeletion / authConfirms / closeOutcome). After a lost or failed
 * answer, what happened TO THE ACCOUNT THAT ASKED (`subject`, taken before the request). The read runs with whatever
 * session is current, so that session must be `subject`'s before AND after it; otherwise nothing about either account is
 * shown and nobody is signed out. A read that is neither null nor an object with a string status is malformed (unknown).
 */
export type OwnState = { status: string; closed?: boolean; requested_at?: string } | null;
export const sessionUser = async (auth: Pick<SignOutAllAuth, "getSession">): Promise<string | null> => {
  try { return ((await auth.getSession()).data.session as { user?: { id?: string } } | null)?.user?.id ?? null; } catch { return null; }
};
export async function ownDeletion(rpc: Rpc, auth: Pick<SignOutAllAuth, "getSession">, subject: string | null): Promise<{ ok: true; data: OwnState } | { ok: false }> {
  if (!subject) return { ok: false };
  const snap = await sessionSnapshot(auth);
  if (!snap || snap.userId !== subject) return { ok: false };
  try {
    const s = await rpc("my_account_deletion", {}, snap.token);   // bound to subject's own token
    if (s.error) return { ok: false };
    const d = s.data ?? null;
    if (d !== null && (typeof d !== "object" || typeof (d as { status?: unknown }).status !== "string")) return { ok: false };
    return { ok: true, data: d as OwnState };
  } catch { return { ok: false }; }
}
export async function authConfirms(auth: CloseAuth, subject: string): Promise<boolean> {
  if (!auth.getUser) return false;
  try { const u = await auth.getUser(); return !u.error && u.data.user?.id === subject; } catch { return false; }
}

const isClosed = (data: unknown) => !!(data && typeof data === "object" && (data as { closed?: unknown }).closed === true);

/**
 * The session as read now. "unknown": the read threw, answered with an error, or held a session with no account id —
 * it says nothing about whose session is stored, so it never authorizes clearing one (28 Dec, Paul).
 */
export type SeenSession = { kind: "none" } | { kind: "user"; id: string; token: string | null } | { kind: "unknown" };
export async function readSession(auth: Pick<SignOutAllAuth, "getSession">): Promise<SeenSession> {
  try {
    const r = await auth.getSession();
    if (!r || r.error) return { kind: "unknown" };
    const ses = r.data?.session as { access_token?: unknown; user?: { id?: unknown } } | null | undefined;
    if (ses == null) return { kind: "none" };
    const id = ses.user?.id;
    if (typeof id !== "string" || !id) return { kind: "unknown" };
    return { kind: "user", id, token: typeof ses.access_token === "string" && ses.access_token ? ses.access_token : null };
  } catch { return { kind: "unknown" }; }
}

/**
 * What this phone shows after `subject`'s account was closed:
 *   done      — subject's sign-in is gone from this phone (or there was none) and no other account is signed in;
 *   elsewhere — another account is signed in; nothing of it was touched (and nothing of subject's outcome is shown);
 *   kept      — the phone still holds subject's sign-in (the local sign-out failed); subject is the one looking;
 *   unknown   — whose session is on this phone can't be read; no local sign-out was made.
 */
export type SignOutOutcome = "done" | "elsewhere" | "kept" | "unknown";

/**
 * Paul A2 (27 Dec night), corrected 28 Dec (Paul + Main, #517): the sign-out after a close acts only on the account that
 * was closed (`subject`), from a three-way read (readSession: user / none / unknown — a failed read is never "none").
 *  - revoke on the server only when the read is subject's, and only with subject's own access token (global);
 *  - the local sign-out only when the read made directly before it is subject's. With no session there is nothing to
 *    sign out, so it is not called (Paul, 28 Dec). An unknown read on either side → no local sign-out, "unknown";
 *  - the outcome is read again afterwards and reported as it is (a failed local sign-out is "kept", never "done").
 * Residual, accepted by Main (#517): the client library's local sign-out clears whatever session is stored when it runs
 * and can't be told whose; so the last read is made directly before the call, and a switch in the moment between them
 * can't be excluded. The closed account is locked out by the database (close_my_account) either way, and a cold start
 * ends its session once the server says closed (session.tsx signOutIfClosed, bound read + stillCurrent).
 */
export async function signOutAccount(auth: CloseAuth, subject: string | null): Promise<SignOutOutcome> {
  if (!subject) return "unknown";
  const first = await readSession(auth);
  if (first.kind === "unknown") return "unknown";
  if (first.kind === "none") return "done";
  if (first.id !== subject) return "elsewhere";
  if (first.token) { try { await auth.admin.signOut(first.token, "global"); } catch { /* the database lock-out still applies */ } }
  // the last read, directly before the local sign-out (no await in between but the call itself)
  const last = await readSession(auth);
  if (last.kind === "unknown") return "unknown";
  if (last.kind === "none") return "done";
  if (last.id !== subject) return "elsewhere";
  try { await auth.signOut({ scope: "local" }); } catch { /* reported below from what the phone holds now */ }
  const after = await readSession(auth);
  if (after.kind === "unknown") return "unknown";
  if (after.kind === "none") return "done";
  return after.id === subject ? "kept" : "elsewhere";
}
async function signOutEverywhere(auth: CloseAuth, subject: string | null) { return signOutAccount(auth, subject); }
const outcomeFields = (w: SignOutOutcome) =>
  w === "elsewhere" ? { elsewhere: true as const } : w === "kept" || w === "unknown" ? { phone: w } : {};

/** Paul A2: the signed-in account is no longer the one the screen was acting for; nothing was sent or changed. */
export const ACCOUNT_CHANGED =
  "You're now signed in to a different account on this phone, so nothing was changed. Open this page again to see which account you're using.";
/** Paul A2 / Main correction 2: by the end another account was signed in on this phone. Nothing of the earlier
 *  account's outcome is shown to it (= website ACCOUNT_CHANGED_AFTER, "browser" → "phone"). */
export const CLOSED_ELSEWHERE =
  "You're now signed in to a different account on this phone. That account was not changed.";

/** 28 Dec: the account was closed but this phone still holds its sign-in (the removal failed); it is the one looking. */
export const CLOSED_KEPT_TEXT =
  "We're processing the deletion of your data. This phone couldn't be signed out, so close the app and open it again. Records a club or the law needs us to keep, such as past bookings and payments, are kept without your name.";
/** 28 Dec: neutral titles — when another account (or an unknown one) is signed in, "Your account is closed." is not
 *  said to it. */
export const OTHER_ACCOUNT_TITLE = "A different account is signed in";
export const SESSION_UNKNOWN_TITLE = "Check this phone";
/** Main 28 Dec (#517): the shared text, word for word (= website dev/117b 8022667e SESSION_UNKNOWN). */
export const SESSION_UNKNOWN =
  "We couldn't check which account is signed in here, so nobody was signed out and nothing else was changed. Open this page again.";
/**
 * The message after a close, from what this phone shows now (signOutAccount). Account-specific notes (`notes`: the
 * hand-over, Apple's revocation) are shown only to the closed account itself (done / kept).
 */
export function closedAlert(phone: SignOutOutcome, notes: (string | null | undefined)[] = []): { title: string; body: string } {
  if (phone === "elsewhere") return { title: OTHER_ACCOUNT_TITLE, body: CLOSED_ELSEWHERE };
  if (phone === "unknown") return { title: SESSION_UNKNOWN_TITLE, body: SESSION_UNKNOWN };
  return { title: CLOSED_TITLE, body: [phone === "kept" ? CLOSED_KEPT_TEXT : CLOSED_TEXT, ...notes].filter(Boolean).join("\n\n") };
}
export const phoneOf = (r: { elsewhere?: true; phone?: "kept" | "unknown" }): SignOutOutcome =>
  r.elsewhere ? "elsewhere" : r.phone ?? "done";

export type CloseResult = { ok: true; handovers?: number; elsewhere?: true; phone?: "kept" | "unknown" } | { ok: false; message: string; unknown?: true; changed?: true } | { ok: false; reauth: true };
/** A7 (26 Dec): the close's answer and the follow-up read both failed, so the outcome is unknown. */
export const CLOSE_UNKNOWN =
  "We couldn't confirm whether your account was closed. Check your connection, then open this page again. If it was closed, you'll be signed out and told so.";   // = src/lib/deletion/copy.ts (dev/117 01925b5c)
/** 16 Dec (decision 5, draft 0152): shown after the account of a club's only owner is closed and handed over. 16 Dec night
 * (Main's 0151, Paul's deletion boundary check): the club is hidden at once while the hand-over is pending. */
export const HANDOVER_TEXT = "You were the only owner of a club on MatchSlot. The club is hidden and takes no new bookings until MatchSlot hands it over to another owner; existing bookings stay. MatchSlot will contact you, then your account is deleted.";   // = src/lib/deletion/copy.ts (#511 2be2abb1)

/** subject: the account the screen is closing; when not given, the session's account is read before the request. */
export async function closeMyAccount(rpc: Rpc, auth: CloseAuth, subject?: string | null): Promise<CloseResult> {
  const asking = subject !== undefined ? subject : await sessionUser(auth);
  // Paul A2: never dispatch for an account that is no longer the signed-in one (the RPC runs as the session's user)
  // Paul A2 + Main correction 1: one session read decides whose request this is AND gives the token it is sent with
  const snap = await sessionSnapshot(auth);
  if (!asking || !snap || snap.userId !== asking) return { ok: false, message: snap === null ? NO_OWN_SESSION : ACCOUNT_CHANGED, changed: true };
  let error: { message?: string } | null = null;
  let data: unknown = null;
  try { ({ data, error } = await rpc("close_my_account", { p_via: "app" }, snap.token)); } catch { error = { message: "network" }; }
  if (error) {
    if (error.message === "reauth_required") return { ok: false, reauth: true };   // nothing written; ask for a code
    if (error.message === "processing_unavailable") return { ok: false, message: PROCESSING_PAUSED };
    const refused = CLOSE_MESSAGES[error.message ?? ""];
    if (refused) return { ok: false, message: refused };
    // the close may have committed before the answer was lost (Main M5 + M3):
    //   closed     (read as the asking account) → carry on; 'held' = a sole owner's club waits for a hand-over;
    //   not closed → only when Auth confirms that same account (null also answers a signed-out caller);
    //   otherwise  → unknown: no sign-out, nothing about either account.
    const r = await ownDeletion(rpc, auth, asking);
    if (r.ok && r.data?.closed === true) {
      const where = await signOutEverywhere(auth, asking);
      return { ok: true, ...(r.data.status === "held" ? { handovers: 1 } : {}), ...outcomeFields(where) };
    }
    if (r.ok && asking && (await authConfirms(auth, asking))) return { ok: false, message: CLOSE_FAILED };
    return { ok: false, message: CLOSE_UNKNOWN, unknown: true };
  }
  // club staff (0152): close_my_account itself ends the club roles, or holds a sole owner's account while MatchSlot hands
  // the club over; its answer says how many clubs wait.
  let handovers = 0;
  const h = data !== null && typeof data === "object" ? (data as { handovers?: unknown }).handovers : undefined;
  if (typeof h === "number" && Number.isFinite(h)) {
    handovers = h;
  } else {
    // M3.6: a success without a usable answer: the close committed. Read (bound) only to learn a hand-over; if the read
    // can't tell, it is still closed.
    const r = await ownDeletion(rpc, auth, asking);
    if (r.ok && r.data?.status === "held") handovers = 1;
  }
  const where = await signOutEverywhere(auth, asking);
  return { ok: true, ...(handovers > 0 ? { handovers } : {}), ...outcomeFields(where) };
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
export async function passwordAndClose(pw: PasswordAuth, rpc: Rpc, auth: CloseAuth, email: string, password: string, subject?: string | null): Promise<CloseResult> {
  const before = await ownSession(pw);
  if (!before) return { ok: false, message: NO_OWN_SESSION };
  let res: Awaited<ReturnType<PasswordAuth["signInWithPassword"]>>;
  try { res = await pw.signInWithPassword({ email, password }); } catch { res = { error: { message: "network" } }; }
  if (res.error) return { ok: false, message: passwordErrorText(res.error, "store") };
  const wrong = await wrongAccountText(pw, before, res.data?.user?.id);
  if (wrong) return { ok: false, message: wrong };
  return closeMyAccount(rpc, auth, subject !== undefined ? subject : res.data?.user?.id ?? null);
}

/** A fresh sign-in from the emailed code, then the same close; the same-account check as for the password (29 Nov). */
export async function verifyAndClose(otp: CodeAuth, rpc: Rpc, auth: CloseAuth, email: string, code: string, subject?: string | null): Promise<CloseResult> {
  const v = await verifyCodeSameAccount(otp, email, code);
  if (!v.ok) return v;
  return closeMyAccount(rpc, auth, subject);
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
