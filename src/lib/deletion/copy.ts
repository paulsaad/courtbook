/**
 * M2 (0086) wording, D5: simple, and never claiming the data IS deleted (processing may still be running, may be
 * retried later, or — held accounts — waits for a review). The app has its own copy (mobile/components/DeleteAccount.tsx);
 * keep the two in step.
 */
export const CONFIRM_TITLE = "Delete your MatchSlot account?";
/** What deleting does (shared by the immediate deletion and the 24-hour request, so both warn the same way). */
export const CONFIRM_EFFECTS =
  "Your upcoming bookings and the games you organise are " +
  "cancelled under the club's usual rules, and players in your games are told. " +
  "Your lessons are cancelled straight away (a coach's upcoming lessons; your places and lesson requests), and keeping " +
  "your account doesn't restore them. Your name, phone number, email sign-in, " +
  "levels, favourite clubs, saved playing areas and chat messages are deleted. Records a club or the law needs, such as " +
  "past bookings and payments, are kept " +
  "without your name.";
// written out in full (not "… " + CONFIRM_EFFECTS): the app's word-for-word test reads this file's literals; a test here
// keeps it equal to the intro + CONFIRM_EFFECTS
export const CONFIRM_TEXT = "You'll be signed out straight away and can't undo this. " +
  "Your upcoming bookings and the games you organise are " +
  "cancelled under the club's usual rules, and players in your games are told. " +
  "Your lessons are cancelled straight away (a coach's upcoming lessons; your places and lesson requests), and keeping " +
  "your account doesn't restore them. Your name, phone number, email sign-in, " +
  "levels, favourite clubs, saved playing areas and chat messages are deleted. Records a club or the law needs, such as " +
  "past bookings and payments, are kept " +
  "without your name.";
export const CLOSED_TITLE = "Your account is closed.";
export const CLOSED_TEXT =
  "We're processing the deletion of your data. You've been signed out. Records a club or the law needs us to keep, " +
  "such as past bookings and payments, are kept without your name.";

/**
 * 0112 (approved wording, 3 Dec): shown whenever an account that used Sign in with Apple was closed and the
 * revocation of MatchSlot's access to that Apple ID is not confirmed (website, Android and iPhone alike).
 */
export const APPLE_STOP_USING =
  "To finish, remove MatchSlot from your Apple ID: Settings → [your name] → Sign in with Apple → MatchSlot → Stop Using.";

/** Review 23 Nov: closing needs a recent sign-in; a stale session gets an email code first (then the same confirmation). */
/** 0151: shown after closing when the person was the only owner of a club. */
export const HANDOVER_TEXT =
  "You were the only owner of a club on MatchSlot. The club is hidden and takes no new bookings until MatchSlot hands it over to another owner; existing bookings stay. MatchSlot will contact you, then your account is deleted.";
export const REAUTH_TEXT = "For your security, enter the sign-in code we've just emailed to";
/**
 * Overnight 26-27 Dec (Paul's M5: never claim success or failure when the outcome is unknown): the immediate close may
 * have committed before its answer was lost, and the account's state could not be read back as this account. Shared
 * word for word with the app (mobile/lib/accountClosing.ts).
 */
/** M3/M2 (27-28 Dec): another account is signed in now (another tab); nothing was sent for it. The app says "on this
 *  phone" (mobile/lib/accountClosing.ts ACCOUNT_CHANGED). */
export const ACCOUNT_CHANGED =
  "You're now signed in to a different account in this browser, so nothing was changed. Open this page again to see which account you're using.";
/** M2: the asking account's request went through, but another account is signed in by the time it answered; that other
 *  account is not signed out, and the first account's outcome is not shown to it. */
export const ACCOUNT_CHANGED_AFTER = "You're now signed in to a different account in this browser. That account was not changed.";
/** 28 Dec (Paul): the browser's session couldn't be read, so nobody was signed out and
 *  nothing of either account is shown. Same meaning as the app's PHONE_UNCONFIRMED (Aux 7a8da05a), browser wording. */
export const SESSION_UNKNOWN = "We couldn't check which account is signed in here, so nobody was signed out and nothing else was changed. Open this page again.";
/** 28 Dec (Paul): the account was closed and this browser still held it, but signing it out here failed, so the
 *  closed page is not shown as if all were done. Same meaning as the app's CLOSED_KEPT_TEXT (Aux 7a8da05a). */
export const SIGNOUT_FAILED = "Your account is closed, but we couldn't finish signing you out here. Close this page, then open MatchSlot again.";
/** No session at all when the request would be sent: nothing was sent. = the app's NO_OWN_SESSION. */
export const NO_OWN_SESSION = "Please sign in again before deleting your account.";
export const CLOSE_UNKNOWN =
  "We couldn't confirm whether your account was closed. Check your connection, then open this page again. If it was closed, you'll be signed out and told so.";

/**
 * 26 Dec (Paul: deletion must stay possible when an e-mail code cannot be confirmed; the private-relay safeguard must
 * not become a barrier). An account whose address is an Apple Hide My Email address may not receive a code. Without a
 * recent sign-in it can still be deleted after a 24-hour wait: the account is locked at once (no bookings, games or
 * messages), deleted automatically after 24 hours (the existing request-and-wait path, 0079/0086, processed by the
 * deletion worker), and can be kept until then from any signed-in device. Wording for Paul's approval.
 */
export const RELAY_TEXT =
  "Your account uses Apple's Hide My Email address, so a sign-in code may not reach you. You can try a code, or ask " +
  "us to delete your account after 24 hours instead.";
export const GRACE_BUTTON = "Delete my account after 24 hours…";
/**
 * Paul, 26 Dec (approved in principle): before the request is confirmed, say plainly that the account is locked at once,
 * that deletion is scheduled after 24 hours (never "within 24 hours": the deletion worker may run later), and that the
 * request can be cancelled until it is processed; keep every warning of the immediate deletion (CONFIRM_EFFECTS).
 */
export const GRACE_CONFIRM_TITLE = "Delete your account after 24 hours?";
export const GRACE_CONFIRM_TEXT =
  "Your account is locked straight away: you can't make bookings, join games or send messages. Its deletion is " +
  "scheduled for 24 hours from now and can take longer to complete. Until it is processed, you can cancel the request " +
  "with \"Keep my account\". Once it is processed, it can't be undone. " + CONFIRM_EFFECTS;
export const GRACE_CONFIRM_BUTTON = "Lock my account and request deletion";
export function graceRequestText(requestedAt: string | null | undefined): string {
  const t = requestedAt ? new Date(requestedAt) : null;
  const when = t && !Number.isNaN(t.getTime())
    ? new Date(t.getTime() + 24 * 3_600_000).toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" })
    : null;
  return `You asked to delete your account. Its deletion is scheduled for ${when ? `after ${when} (Beirut time)` : "24 hours after your request"} and can take longer to complete. Until then your account is locked: you can't make bookings, join games or send messages. You can keep your account until the deletion is processed.`;
}

/**
 * A request made in an older app version (request-and-wait). That app promised it could be cancelled until processed;
 * it is processed automatically 24 hours after it was made.
 */
export function legacyRequestText(requestedAt: string | null | undefined): string {
  const t = requestedAt ? new Date(requestedAt) : null;
  const when = t && !Number.isNaN(t.getTime())
    ? new Date(t.getTime() + 24 * 3_600_000).toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" })
    : null;
  return `You asked to delete your account in the app. ${when ? `It will be deleted after ${when} (Beirut time)` : "It will be deleted after 24 hours"} unless you keep it. Until then you can't make bookings, join games or send messages.`;
}

/** /account-pending when the browser can't read the request's state (same meaning as the app's DeletionGate). */
export const PENDING_CHECKING = "Checking your account…";
export const PENDING_UNREAD = "We couldn't check your account. Check your connection and try again.";
/** /account-pending (draft 128, Paul D1): the page an account with a deletion request sees instead of the rest of the site. */
export const PENDING_TITLE = "Your account's deletion";
export const PENDING_TEXT =
  "While your account's deletion is pending or being processed, the rest of MatchSlot isn't available to this account. " +
  "Until the deletion is processed, you can still keep your account below.";
