import { APP_NAME } from "./brand";
import { CLOSE_FAILED, CLOSE_MESSAGES, CONFIRM_EFFECTS, PROCESSING_PAUSED, REAUTH_UNREACHABLE } from "./accountClosing";

/**
 * WS9 (Paul 23 Dec; Main's contract, dev/101-deletion-code 7ea0109c, #517 8012510297): account deletion confirmed with a
 * DEDICATED deletion code, not the general sign-in code. The server sends its own email ("Confirm your MatchSlot account
 * deletion"), binds the code to this account, session and purpose, expires it, counts wrong tries and accepts it once.
 *
 *   POST /api/account/deletion-code      (Bearer, no body)
 *     200 {sent} · 401 {reason: signed_out|no_session} · 409 already_closing · 422 no_email · 429 too_many
 *     502 send_failed (the code is voided) · 503 unavailable
 *   POST /api/account/close-with-code    (Bearer, {code})
 *     200 {closed, appleRevoked, handovers} · 200 {closed:true, already:true}
 *     422 {reason: code_wrong (+left) | code_expired | code_locked | code_used | no_code | bad_code}
 *     409 {reason: staff_role | admin_role | processing_unavailable} · 401 · 503
 *
 * Off unless EXPO_PUBLIC_DELETION_CODE=1 (then the routes are required at the build's origin: check-api-origin.mjs).
 * Off, or a server without the routes (404): the existing flow, unchanged (c6.1 and today's staging keep working).
 *
 * Safety rules kept here, not on screen:
 *  - every call is made with the session of the account that started, and only while it is still signed in (`live`);
 *  - a code is sent at most once per confirmation; nothing is retried by itself (the server counts every attempt);
 *  - "no answer" after the close was sent is UNKNOWN, never "not deleted": the caller re-reads the account's state;
 *  - the code is never stored, logged or put in a diagnostic.
 */
export const DELETION_CODE_ROUTES = { request: "/api/account/deletion-code", close: "/api/account/close-with-code" } as const;
/** Main's design v2: 10 minutes. The server decides; this only drives the countdown on screen. */
export const CODE_LIFETIME_S = 600;
/** The app waits this long before offering "Send a new code" (the server still answers 429 if too many). */
export const RESEND_AFTER_S = 60;
export const CODE_LENGTH = 6;

export const DELETION_CODE_TEXT = {
  sentTo: "We've emailed a deletion code to {0}.",
  sentToYou: "We've emailed you a deletion code.",
  sentHint: "Enter it below to permanently delete your account. The email's subject is “Confirm your MatchSlot account deletion”.",
  expiresIn: "The code expires in {0}.",
  expired: "This code has expired. Send a new one.",
  label: "Deletion code",
  confirm: "Delete my account permanently",
  resend: "Send a new code",
  resendIn: "You can ask for a new code in {0}.",
  resent: "A new code is on its way. Only the newest code works.",
  cancel: "Keep my account",
  warningTitle: "This can't be undone",
  warning: `Once you enter the code, your ${APP_NAME} account is deleted at once. You'll be signed out, and your bookings, games and messages are handled as described above.`,
  wrong: "That code isn't right. {0} tries left.",
  wrongOne: "That code isn't right. 1 try left.",
  wrongNoCount: "That code isn't right. Check the newest email and try again.",
  locked: "Too many wrong codes. Send a new code to try again.",
  used: "This code has already been used. Send a new one.",
  noCode: "There's no deletion code for this account right now. Send a new one.",
  badCode: "Enter the 6-digit code from the email.",
  tooMany: "Too many codes were asked for. Wait a few minutes, then send a new code.",
  tooManyWait: "Too many codes were asked for. You can ask for a new one in {0}.",
  sendFailed: "We couldn't send the email just now, so no code is waiting. Send a new code.",
  noEmail: `Your account has no email address, so we can't send a code. Contact ${APP_NAME} support.`,
  alreadyClosing: "This account is already being deleted.",
  unavailable: `Deleting your account from the app isn't available right now, and nothing was changed. Please try again later.`,
  signedOut: "You've been signed out, so nothing was changed. Sign in again to delete your account.",
  unknown: `We didn't get an answer, so we can't tell yet whether your account was deleted. We're checking now.`,
} as const;

export type Post = (path: string, token: string, body?: unknown) => Promise<{ status: number; body: unknown } | null>;
export type CodeDeps = {
  /** The session of the account signed in now, or null. */
  session: () => Promise<{ userId: string; token: string } | null>;
  post: Post;
  /** Tests: the clock. */
  now?: () => number;
};

/**
 * Main (#517 8026545771): the request answer will carry `expires_at` (ISO) and `retry_after_s`; until it does, the app
 * uses CODE_LIFETIME_S / RESEND_AFTER_S. Values outside sane bounds are ignored (a wrong clock never shows 0:00 at once
 * or a day-long wait): expiry 1–30 minutes ahead, wait 0–3600 s.
 */
export function timing(body: unknown, now: number): { expiresAt: number | null; retryAfterS: number | null } {
  const b = (body && typeof body === "object" ? body : {}) as { expires_at?: unknown; expires_in_s?: unknown; retry_after_s?: unknown };
  // Main's route (dev/101-deletion-code bb8b2a62) answers `expires_in_s` (relative, so the phone's clock can't skew it);
  // `expires_at` is still read if a later contract sends it. The same 1–30 minute bounds apply to both.
  const rel = b.expires_in_s;
  const at = typeof b.expires_at === "string" ? Date.parse(b.expires_at)
    : typeof rel === "number" && Number.isFinite(rel) ? now + rel * 1000 : NaN;
  const expiresAt = Number.isFinite(at) && at - now >= 60_000 && at - now <= 30 * 60_000 ? at : null;
  const w = b.retry_after_s;
  const retryAfterS = typeof w === "number" && Number.isFinite(w) && w >= 0 && w <= 3600 ? Math.ceil(w) : null;
  return { expiresAt, retryAfterS };
}

export type RequestOutcome =
  | { kind: "sent"; expiresAt: number | null; retryAfterS: number | null }
  | { kind: "not_supported" }                      // 404/405: a server without the routes → the existing flow
  | { kind: "relay" }                              // 409 relay_not_ready: Hide My Email address, sender not registered yet
  | { kind: "aborted" }                            // another account, or the step was left
  | { kind: "refused"; message: string; retry: boolean };

export type CloseOutcome =
  | { kind: "closed"; already: boolean; handovers: number; appleRevoked: boolean; appleLinked?: boolean }
  | { kind: "wrong"; message: string; left: number | null }
  | { kind: "need_new_code"; message: string }     // expired, locked, used, no code: only a new code helps
  | { kind: "refused"; message: string }            // nothing changed
  | { kind: "unknown"; message: string }            // sent, no readable answer: re-read the account's state
  | { kind: "aborted" };

const reasonOf = (b: unknown): string | null => {
  if (!b || typeof b !== "object") return null;
  const o = b as { reason?: unknown; error?: unknown };
  const r = typeof o.reason === "string" ? o.reason : typeof o.error === "string" ? o.error : null;
  return r && /^[a-z_]{1,40}$/.test(r) ? r : null;
};

async function authorize(d: CodeDeps, forUser: string, live: () => boolean) {
  if (!live()) return null;
  const s = await d.session().catch(() => null);
  if (!live() || !s || s.userId !== forUser) return null;
  return s;
}

/** Ask the server for a deletion code, as `forUser` only. */
export async function requestDeletionCode(d: CodeDeps, forUser: string, live: () => boolean = () => true): Promise<RequestOutcome> {
  const s = await authorize(d, forUser, live);
  if (!s) return live() ? { kind: "refused", message: DELETION_CODE_TEXT.signedOut, retry: false } : { kind: "aborted" };
  const r = await d.post(DELETION_CODE_ROUTES.request, s.token).catch(() => null);
  if (!live()) return { kind: "aborted" };
  if (!r) return { kind: "refused", message: REAUTH_UNREACHABLE, retry: true };   // nothing to undo: a code may or may not be on its way; a new one replaces it
  const reason = reasonOf(r.body);
  if (r.status === 200) return { kind: "sent", ...timing(r.body, d.now?.() ?? Date.now()) };
  if (r.status === 404 || r.status === 405) return { kind: "not_supported" };
  if (r.status === 401) return { kind: "refused", message: DELETION_CODE_TEXT.signedOut, retry: false };
  // Main dev/117 5bad5d77 (26 Dec): an address at Apple's private relay while our sender is not yet registered with Apple
  // gets no code (it would never arrive). The person chooses: try a sign-in code, or the 24-hour request
  // (request_account_deletion, 0086), which never needs a recent sign-in, so the safeguard never blocks deletion
  if (r.status === 409 && reason === "relay_not_ready") return { kind: "relay" };
  if (r.status === 409) return { kind: "refused", message: DELETION_CODE_TEXT.alreadyClosing, retry: false };
  if (r.status === 422) return { kind: "refused", message: DELETION_CODE_TEXT.noEmail, retry: false };
  if (r.status === 429) {
    const wait = timing(r.body, 0).retryAfterS;
    return { kind: "refused", message: wait ? DELETION_CODE_TEXT.tooManyWait.replace("{0}", mmss(wait)) : DELETION_CODE_TEXT.tooMany, retry: true };
  }
  if (r.status === 502) return { kind: "refused", message: DELETION_CODE_TEXT.sendFailed, retry: true };
  if (r.status === 503) return { kind: "refused", message: DELETION_CODE_TEXT.unavailable, retry: true };
  void reason;
  return { kind: "refused", message: CLOSE_FAILED, retry: true };
}

/** Digits only, at most CODE_LENGTH (pasted "123 456" or "123-456" work). */
export function cleanCode(typed: string): string {
  return typed.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

/** Close the account with the code, as `forUser` only. Sent once; never retried here. */
export async function closeWithCode(d: CodeDeps, forUser: string, typed: string, live: () => boolean = () => true): Promise<CloseOutcome> {
  const code = cleanCode(typed);
  if (code.length !== CODE_LENGTH) return { kind: "wrong", message: DELETION_CODE_TEXT.badCode, left: null };
  const s = await authorize(d, forUser, live);
  if (!s) return live() ? { kind: "refused", message: DELETION_CODE_TEXT.signedOut } : { kind: "aborted" };
  const r = await d.post(DELETION_CODE_ROUTES.close, s.token, { code }).catch(() => null);
  if (!r) return { kind: "unknown", message: DELETION_CODE_TEXT.unknown };   // even if the step was left: the outcome matters
  const b = (r.body ?? {}) as { closed?: unknown; already?: unknown; handovers?: unknown; appleRevoked?: unknown; appleLinked?: unknown; left?: unknown };
  const reason = reasonOf(r.body);
  if (r.status === 200) {
    if (b.closed === true) return { kind: "closed", already: b.already === true, handovers: typeof b.handovers === "number" ? b.handovers : 0, appleRevoked: b.appleRevoked === true,
      ...(typeof b.appleLinked === "boolean" ? { appleLinked: b.appleLinked } : {}) };
    return { kind: "unknown", message: DELETION_CODE_TEXT.unknown };
  }
  if (r.status === 422) {
    switch (reason) {
      case "code_wrong": {
        const left = typeof b.left === "number" && Number.isInteger(b.left) && b.left >= 0 ? b.left : null;
        if (left === 0) return { kind: "need_new_code", message: DELETION_CODE_TEXT.locked };
        return { kind: "wrong", left, message: left == null ? DELETION_CODE_TEXT.wrongNoCount : left === 1 ? DELETION_CODE_TEXT.wrongOne : DELETION_CODE_TEXT.wrong.replace("{0}", String(left)) };
      }
      case "code_expired": return { kind: "need_new_code", message: DELETION_CODE_TEXT.expired };
      case "code_locked": return { kind: "need_new_code", message: DELETION_CODE_TEXT.locked };
      case "code_used": return { kind: "need_new_code", message: DELETION_CODE_TEXT.used };
      case "no_code": return { kind: "need_new_code", message: DELETION_CODE_TEXT.noCode };
      case "bad_code": return { kind: "wrong", message: DELETION_CODE_TEXT.badCode, left: null };
      default: return { kind: "refused", message: CLOSE_FAILED };
    }
  }
  if (r.status === 409) {
    if (reason === "processing_unavailable") return { kind: "refused", message: PROCESSING_PAUSED };
    if (reason && CLOSE_MESSAGES[reason]) return { kind: "refused", message: CLOSE_MESSAGES[reason] };
    return { kind: "refused", message: CLOSE_FAILED };
  }
  if (r.status === 401) return { kind: "refused", message: DELETION_CODE_TEXT.signedOut };
  if (r.status === 503) return { kind: "refused", message: DELETION_CODE_TEXT.unavailable };
  if (r.status >= 500) return { kind: "unknown", message: DELETION_CODE_TEXT.unknown };   // a server error after sending: not proven unchanged
  return { kind: "refused", message: CLOSE_FAILED };
}

/** "9:59", "0:05". */
export function mmss(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Is the dedicated code flow on in this build? */
export function deletionCodeOn(flag: string | undefined = process.env.EXPO_PUBLIC_DELETION_CODE): boolean {
  return flag === "1";
}

/** = src/lib/deletion/copy.ts (Main dev/117 5bad5d77; for Paul's approval, D4). */
export const RELAY_TEXT = "Your account uses Apple's Hide My Email address, so a sign-in code may not reach you. You can try a code, or ask us to delete your account after 24 hours instead.";
/** Main and Paul, 30 Dec: on the pending-deletion screen the 24-hour request is already running, so the relay step offers
 *  only the code (and Go back); it never offers a second 24-hour request. */
export const RELAY_TEXT_PENDING = "Your account uses Apple's Hide My Email address, so a verification code may not reach you. You can try requesting a code to delete your account now. Otherwise, your account remains scheduled for deletion after the 24-hour waiting period. To cancel the scheduled deletion, go back and select Keep my account before deletion begins.";
export const GRACE_BUTTON = "Delete my account after 24 hours…";
/**
 * Paul, 26 Dec (Main's dev/117 0ece1718, word for word): before the 24-hour request is sent, say that the account is
 * locked at once, that deletion is scheduled after 24 hours and can take longer (never "within" or "in 24 hours"), that
 * the request can be cancelled until processed, and every warning of the immediate deletion (CONFIRM_EFFECTS).
 */
export const GRACE_CONFIRM_TITLE = "Delete your account after 24 hours?";
export const GRACE_CONFIRM_LEAD = "Your account is locked straight away: you can't make bookings, join games or send messages. Its deletion is scheduled for 24 hours from now and can take longer to complete. Until it is processed, you can cancel the request with \"Keep my account\". Once it is processed, it can't be undone.";
export const GRACE_CONFIRM_TEXT = GRACE_CONFIRM_LEAD + " " + CONFIRM_EFFECTS;   // the website's GRACE_CONFIRM_TEXT, whole
/** The 24-hour request's answer was lost and the state can't be read: neither "requested" nor "nothing changed". */
export const GRACE_UNKNOWN = "We couldn't confirm your request. Check your connection, then open this page again to see whether your account is locked.";
/** = the website's GRACE_MESSAGES (Main b9668a9f): request_account_deletion still refuses club staff and admins. */
export const GRACE_STAFF = "Club team members can't use the 24-hour request, so nothing was requested. Send yourself a sign-in code instead, or contact MatchSlot support.";
export const GRACE_MESSAGES: Record<string, string> = { staff_role: GRACE_STAFF, admin_role: CLOSE_MESSAGES.admin_role };
export const GRACE_CONFIRM_BUTTON = "Lock my account and request deletion";
export const TRY_CODE_BUTTON = "Send a sign-in code";
