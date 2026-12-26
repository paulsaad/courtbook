/**
 * M2 (0086) wording, D5: simple, and never claiming the data IS deleted (processing may still be running, may be
 * retried later, or — held accounts — waits for a review). The app has its own copy (mobile/components/DeleteAccount.tsx);
 * keep the two in step.
 */
export const CONFIRM_TITLE = "Delete your MatchSlot account?";
export const CONFIRM_TEXT =
  "You'll be signed out straight away and can't undo this. Your upcoming bookings and the games you organise are " +
  "cancelled under the club's usual rules, and players in your games are told. Your name, phone number, email sign-in, " +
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
 * 26 Dec (Paul: deletion must stay possible when an e-mail code cannot be confirmed; the private-relay safeguard must
 * not become a barrier). An account whose address is an Apple Hide My Email address may not receive a code. Without a
 * recent sign-in it can still be deleted after a 24-hour wait: the account is locked at once (no bookings, games or
 * messages), deleted automatically after 24 hours (the existing request-and-wait path, 0079/0086, processed by the
 * deletion worker), and can be kept until then from any signed-in device. Wording for Paul's approval.
 */
export const RELAY_TEXT =
  "Your account uses Apple's Hide My Email address, so a sign-in code may not reach you. You can try a code, or ask " +
  "us to delete your account in 24 hours instead.";
export const GRACE_BUTTON = "Delete my account in 24 hours";
export function graceRequestText(requestedAt: string | null | undefined): string {
  const t = requestedAt ? new Date(requestedAt) : null;
  const when = t && !Number.isNaN(t.getTime())
    ? new Date(t.getTime() + 24 * 3_600_000).toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" })
    : null;
  return `You asked to delete your account. ${when ? `It will be deleted after ${when} (Beirut time)` : "It will be deleted within a day"} unless you keep it. Until then you can't make bookings, join games or send messages.`;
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
  return `You asked to delete your account in the app. ${when ? `It will be deleted after ${when} (Beirut time)` : "It will be deleted within a day"} unless you keep it. Until then you can't make bookings, join games or send messages.`;
}
