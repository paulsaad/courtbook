import { isAllowedPaymentPage, normaliseHosts } from "./paymentPage";
import { BUNDLE_ID, variantFromAppId, type Variant } from "./variant";
import { NOT_CONFIRMED_NOTE } from "@shared/checkoutTerms";
import { APP_NAME } from "./brand";
import { API_ORIGIN } from "./apiOrigins";

/**
 * Paying the CourtBook booking fee in the app (M12.4, Model 2: the court is paid at the club, only the fee online).
 *
 * The app never talks to a payment provider and holds no provider or service credential. It asks the CourtBook
 * server — /api/native/pay/start and /api/native/pay/status — with the player's own Supabase access token in the
 * Authorization header (never in a URL), opens the payment page the server approved, and afterwards asks the server
 * where the payment stands. Coming back from the page proves nothing; only the server's status does.
 *
 * This file is pure (no React, no device modules) so every rule in it is unit-tested.
 */

// ------------------------------------------------------------------ switch and server (fail closed)

/**
 * The only server each installed app may send a payment request to, by its installed identifier (native, fixed at
 * build time; an over-the-air update cannot change it). Staging apps talk only to a staging website, live apps only to
 * a live one; nothing here is read from configuration, so a mistaken variable can switch the feature off but can never
 * point an app at the other environment's server.
 *
 * MatchSlot (review 3 Dec, round 5; origin 4 Dec): both MatchSlot apps use lib/apiOrigins.ts — live
 * https://matchslot.app, staging https://staging.matchslot.app (served without Vercel's login page). The CourtBook
 * live test install keeps its own server during the transition (until R6); the CourtBook staging install uses the
 * same staging origin, since its old Vercel alias stays protected. A MatchSlot identifier is accepted
 * only where this build's variant rules know it (lib/variant.ts), so before the rebrand those apps stay off.
 * Every build with payments on probes its server first (scripts/check-api-origin.mjs, payment routes).
 */
const STAGING_WEBSITE = API_ORIGIN.staging;
export const PAYMENT_SERVER_BY_APP: Readonly<Record<string, { variant: Variant; server: string }>> = {
  "app.matchslot.mobile": { variant: "production", server: API_ORIGIN.production },
  "app.matchslot.mobile.staging": { variant: "staging", server: STAGING_WEBSITE },
  "app.courtbook.mobile": { variant: "production", server: "https://courtbook-three.vercel.app" },
  "app.courtbook.mobile.staging": { variant: "staging", server: STAGING_WEBSITE },
};
/** The server for this build's own identifiers (BUNDLE_ID), per variant. */
export const PAYMENT_SERVER: Record<Variant, string> = {
  production: PAYMENT_SERVER_BY_APP[BUNDLE_ID.production].server,
  staging: PAYMENT_SERVER_BY_APP[BUNDLE_ID.staging].server,
};

export type PaymentConfig =
  | { enabled: true; server: string; variant: Variant | null }
  | { enabled: false; reason: "off" | "unknown-app" | "bad-dev-server" };

/**
 * On only when the build says EXPO_PUBLIC_FEE_PAYMENTS=1 (exactly). Distributed builds do not set it, so the feature
 * is off by default. In a native build the server is the fixed one for that app (above). Outside a native build (unit
 * tests, the browser layout check) only a local development server may be given.
 */
export function paymentConfig(appId: string | null | undefined, flag: string | undefined, devServer: string | undefined): PaymentConfig {
  if (flag !== "1") return { enabled: false, reason: "off" };
  if (appId) {
    const variant = variantFromAppId(appId);
    const entry = PAYMENT_SERVER_BY_APP[appId];
    if (!variant || !entry || entry.variant !== variant) return { enabled: false, reason: "unknown-app" };
    return { enabled: true, server: entry.server, variant };
  }
  if (!devServer) return { enabled: false, reason: "bad-dev-server" };
  let u: URL;
  try { u = new URL(devServer); } catch { return { enabled: false, reason: "bad-dev-server" }; }
  const local = (u.hostname === "localhost" || u.hostname === "127.0.0.1") && u.protocol === "http:";
  if (!local || u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) return { enabled: false, reason: "bad-dev-server" };
  return { enabled: true, server: u.origin, variant: null };
}

/** The club modes the app can reserve. Anything else (simulated Model 1, a mode added later, unknown) → website. */
export function reservableInApp(mode: string | null | undefined, paymentsOn: boolean): boolean {
  return mode === "at_desk" || (mode === "fee_online" && paymentsOn);
}

// ------------------------------------------------------------------ what the server says

export const PAYMENT_STATES = ["confirmed", "awaiting_payment", "payment_open", "checking", "hold_expired", "refund_due", "cancelled"] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];
export type PaymentStatus = {
  state: PaymentState;
  bookingStatus: string;
  paymentStatus: string;
  holdExpiresAt: string | null;
  attempt: { status: string; outcome: string | null; attemptNo: number } | null;
  attemptsLeft: number;
  refundsDue: number;
  /** 0109 (M1): true only when every attempt is known to have taken nothing. Missing or false: never "no fee was taken". */
  noFeeTaken: boolean;
};

/** What a start request came back with. `unknown`: no usable answer (offline, timeout, unreadable) — the outcome is
 *  not known, the request key is kept, nothing is retried on its own. */
export type StartAnswer =
  | { kind: "redirect"; url: string }
  | { kind: "finished"; outcome: string | null }        // the attempt ended in success (e.g. the simulated provider)
  | { kind: "ended"; state: string }                    // the attempt this key named failed or expired
  | { kind: "refused"; error: string; final: boolean }  // a named answer from the server
  | { kind: "auth" }                                    // the session was rejected: sign in again
  | { kind: "unknown" }
  /** WS1: the server answered with a page address that is not an authorised provider page: NOT opened. The attempt may
   *  exist at the provider (the server asked it to start one), so it stays unresolved: key kept, Check payment asks. */
  | { kind: "unsafe-page" }
  | { kind: "account-changed" };                        // another account (or none) is signed in now: nothing was sent

export type StatusAnswer =
  | { kind: "status"; status: PaymentStatus }
  | { kind: "refused"; error: string }
  | { kind: "auth" }
  | { kind: "unknown" }
  | { kind: "account-changed" };   // another account (or none) is signed in now: nothing was asked

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The provider page hosts this build may open (WS1): EXPO_PUBLIC_PAYMENT_PAGE_HOSTS, comma-separated exact host names,
 * read as a static dotted property so Expo inlines it. Unset (every distributed build today) → none: no page is opened.
 */
export const PAYMENT_PAGE_HOSTS: readonly string[] = normaliseHosts(process.env.EXPO_PUBLIC_PAYMENT_PAGE_HOSTS);
export function safePaymentPage(url: unknown, hosts: readonly string[] = PAYMENT_PAGE_HOSTS): url is string {
  return isAllowedPaymentPage(url, hosts);
}

export function readStart(httpStatus: number, body: unknown, hosts: readonly string[] = PAYMENT_PAGE_HOSTS): StartAnswer {
  if (httpStatus === 401) return { kind: "auth" };
  if (!isObj(body)) return { kind: "unknown" };
  if ("redirect" in body) return safePaymentPage(body.redirect, hosts) ? { kind: "redirect", url: body.redirect as string } : { kind: "unsafe-page" };
  if (typeof body.attempt === "string" && "outcome" in body) return { kind: "finished", outcome: typeof body.outcome === "string" ? body.outcome : null };
  if (typeof body.attempt === "string" && typeof body.state === "string") return { kind: "ended", state: body.state };
  if (typeof body.error === "string" && /^[a-z_]{1,40}$/.test(body.error)) return { kind: "refused", error: body.error, final: body.final === true };
  return { kind: "unknown" };
}

export function readStatus(httpStatus: number, body: unknown): StatusAnswer {
  if (httpStatus === 401) return { kind: "auth" };
  if (!isObj(body)) return { kind: "unknown" };
  if (httpStatus === 200) {
    const s = body as Partial<PaymentStatus>;
    if (typeof s.state !== "string" || !(PAYMENT_STATES as readonly string[]).includes(s.state)) return { kind: "unknown" };   // never guessed
    return { kind: "status", status: {
      state: s.state as PaymentState,
      bookingStatus: String(s.bookingStatus ?? ""),
      paymentStatus: String(s.paymentStatus ?? ""),
      holdExpiresAt: typeof s.holdExpiresAt === "string" ? s.holdExpiresAt : null,
      attempt: isObj(s.attempt) ? { status: String(s.attempt.status), outcome: typeof s.attempt.outcome === "string" ? s.attempt.outcome : null, attemptNo: Number(s.attempt.attemptNo) || 0 } : null,
      attemptsLeft: Math.max(0, Math.min(3, Number(s.attemptsLeft) || 0)),
      refundsDue: Math.max(0, Number(s.refundsDue) || 0),
      noFeeTaken: s.noFeeTaken === true,
    } };
  }
  // the server could not read the payment's records right now: says nothing about the payment (review of PR #37)
  if (body.error === "payment_status_unavailable") return { kind: "unknown" };
  if (typeof body.error === "string" && /^[a-z_]{1,40}$/.test(body.error)) return { kind: "refused", error: body.error };
  return { kind: "unknown" };
}

// ------------------------------------------------------------------ the request key (one per unresolved tap)

/**
 * Keep the request key after a start answer? The same key always names the same attempt, so it is kept while that
 * attempt may still be unresolved (a page, an unknown outcome, "in progress"), and dropped once it has ended — the
 * next tap then gets a new key and, if tries remain, a new attempt.
 */
export function keepKeyAfterStart(a: StartAnswer): boolean {
  switch (a.kind) {
    case "redirect": return true;
    case "unknown": return true;
    case "unsafe-page": return true;   // the attempt may exist at the provider: never treated as over
    case "auth": return true;
    case "refused": return !a.final;
    case "finished": return false;
    case "ended": return false;
    case "account-changed": return true;   // nothing was sent: the key still names the unsent attempt
  }
}

/** After a status answer: the key is dropped only when the server says no attempt is unresolved. */
export function keepKeyAfterStatus(s: PaymentStatus): boolean {
  return s.state === "payment_open" || s.state === "checking";
}

// ------------------------------------------------------------------ what the payment screen shows

export const FEE_TERMS = `The ${APP_NAME} booking fee is not refunded if you cancel. It is refunded if the club cancels or your booking cannot be confirmed.`;
export const TEST_MODE_NOTE = "Test mode: this is a demo club. No real money is taken.";

export type Primary = "pay" | "continue" | "check" | "view-booking" | "none";
export type PayView = {
  title: string;
  message: string | null;
  primary: Primary;
  primaryLabel: string;
  /** "Check payment" next to the primary action. */
  canCheck: boolean;
  /** Release the hold. Never while an attempt may still take money. */
  canAbandon: boolean;
  countdown: boolean;
  tone: "neutral" | "good" | "warn" | "bad";
};

/** An answer the app does not know: never "nothing was charged" (review 3 Dec, round 4). */
export const UNEXPECTED_REFUSAL = "The payment couldn't be started. Tap Check payment to see where your payment stands. If you were charged, the fee is recorded as owed to you and MatchSlot refunds it.";
/**
 * While a payment's outcome is unknown. No promise that a second charge is impossible: the system detects and
 * refunds duplicate charges (reconciliation), so the player is told not to pay again and what happens if they were.
 */
export const CHECKING_MESSAGE = "We don't know yet whether this payment went through. Don't pay again. Check again in a moment. If you were charged more than once, the extra payment is recorded as owed to you and MatchSlot refunds it.";

const RETRY_FINAL: Record<string, string> = {
  hold_expired: "Your 10-minute hold has ended, so this booking can no longer be paid. The court is free for others again. You can reserve it again if it is still free.",
  attempts_exhausted: "Three payment attempts were used for this hold. Release it and reserve again to try once more.",
  not_payable: "This booking can't be paid any more.",
  wrong_payment_mode: "This club no longer takes the fee in the app. Open the booking for details.",
  payments_not_configured: "Payments are not available in the app right now. Nothing was charged.",
  // review 3 Dec (round 4): "nothing was charged" only where the server's evidence says nothing reached a provider
  gateway_error: "The payment provider couldn't start the payment, so no payment page was opened. Tap Check payment to see where your payment stands, or try again.",
  not_found: "This payment isn't one of yours.",
  bad_request: "The payment couldn't be started. Tap Check payment to see where your payment stands.",
};

/** One message for an answer to "Pay" that did not open a page. */
export const UNSAFE_PAGE = "The payment page we were given isn't one we trust, so it wasn't opened. A payment may still have been started. Tap Check payment, and don't pay again until it says what happened.";
export function startProblem(a: StartAnswer, online: boolean): string | null {
  if (a.kind === "unsafe-page") return UNSAFE_PAGE;
  if (a.kind === "unknown") return online
    ? `We couldn't reach ${APP_NAME} to confirm the payment started. Nothing will be tried again on its own. Tap Check payment.`
    : "You're offline. Nothing was sent. Reconnect, then tap Check payment.";
  if (a.kind === "auth") return "Your sign-in expired. Sign in again; your hold and any payment are kept.";
  if (a.kind === "refused") {
    if (a.error === "payment_uncertain") return "The payment provider didn't answer in time. You may or may not have been charged. Tap Check payment. Don't pay again.";
    if (a.error === "payment_in_progress") return "A payment for this booking is already in progress. Tap Check payment.";
    // proposal 0132: another payment of this player is still processing or awaits the provider's answer
    if (a.error === "other_payment_unresolved") return "A payment for another booking is still being checked, so nothing was started. Check that payment first, to avoid paying twice.";
    // an unexpected refusal is not evidence that nothing was charged: the server's status is
    return RETRY_FINAL[a.error] ?? UNEXPECTED_REFUSAL;
  }
  // 0109 (M1 review S3): an expired attempt may be CourtBook's own timeout (unknown_timeout): never "nothing was charged"
  if (a.kind === "ended") return a.state === "failed" ? "That payment didn't go through. Nothing was charged." : "That payment page expired. If you were charged, the fee is recorded as owed to you and MatchSlot refunds it.";
  return null;
}

/**
 * The screen for a known server state. `holdLeftMs` is from the device clock and is display only: the server decides
 * whether the hold is still live.
 */
// 0109 (M1, Paul 26 Nov): "No fee was taken" only when the provider said so (or nothing was sent to it)
export const HOLD_ENDED_NO_FEE = "Your 10-minute hold ended before a payment arrived. No fee was taken. You can reserve again if the court is still free.";
// P0 (7 Dec, ChatGPT on #351): the HOLD ended (the court is released), but the PAYMENT is not resolved: CourtBook's own
// timeout closed the attempt before the provider said whether money was taken. These are two different facts and the
// screen says both. No refund is promised as automatic: money that shows up is recorded as owed back and MatchSlot
// refunds it through the provider. No new payment can start until the provider answers (server: other_payment_unresolved).
export const HOLD_ENDED_UNCERTAIN = "Your 10-minute hold ended and the court was released. We're still waiting for the payment provider to tell us whether your payment went through. Don't pay for this booking again. If money was taken, it is recorded as owed to you and MatchSlot refunds it; you'll see it here.";
/** WS1 (7 Dec): the hold still waits, but an earlier attempt's outcome is unknown: no second attempt is offered. */
export const EARLIER_ATTEMPT_UNKNOWN = "We haven't heard back from the payment provider about your earlier attempt yet. Don't pay again: tap Check payment in a moment. If that payment went through, your booking is confirmed or the fee is recorded as owed to you.";
/** §2 (7 Dec): the refund has been recorded (the provider paid it back and an admin recorded it). */
export const FEE_REFUNDED = "The booking fee you paid has been refunded.";
/** §2 (7 Dec): money owed back on a booking that was cancelled (by the club, or released while a payment was open). */
export const REFUND_DUE_CANCELLED = "This booking was cancelled. The booking fee you paid is due back to you; it shows as refunded once the refund has been completed.";
/** The shared wording (shared/checkoutTerms.ts): the website and the app say it the same way. */
export { NOT_CONFIRMED_NOTE };

export function payView(s: PaymentStatus | null, opts: { holdLeftMs: number | null; online: boolean; busy: boolean }): PayView {
  const base = { message: null, canCheck: true, canAbandon: false, countdown: false, tone: "neutral" as const };
  if (!s) return { ...base, title: "Checking your booking…", primary: "none", primaryLabel: "", canCheck: opts.online };
  switch (s.state) {
    case "awaiting_payment": {
      // WS1 (7 Dec): an earlier attempt of THIS payment ended without the provider saying nothing was taken (CourtBook's
      // own timeout) while the hold still waits: it may still be paid. Never offer a second attempt then — two charges
      // could follow (the late one owed back). Check payment asks the server again.
      if (s.attempt && (s.attempt.status === "expired" || s.attempt.status === "failed") && !s.noFeeTaken) {
        return { ...base, title: "Checking your earlier payment", message: EARLIER_ATTEMPT_UNKNOWN,
          primary: "check", primaryLabel: "Check payment", canCheck: false, countdown: true, tone: "warn" };
      }
      // Overnight 7→8 Dec (recovery.journey R7, Main's status read): under concurrency the website can combine a booking
      // read before a success was recorded with attempts read after it, and answer "awaiting payment" while the latest
      // attempt SUCCEEDED. Contradictory: never Pay from it; Check reads again (the next answer is consistent).
      if (s.attempt && s.attempt.status === "succeeded") {
        return { ...base, title: "Checking your payment", message: CHECKING_MESSAGE,
          primary: "check", primaryLabel: "Check payment", canCheck: false, tone: "warn" };
      }
      const out = s.attemptsLeft <= 0;
      const late = opts.holdLeftMs !== null && opts.holdLeftMs <= 0;
      return {
        ...base, title: "Pay the booking fee to confirm",
        message: out ? RETRY_FINAL.attempts_exhausted : late ? "Your hold has run out. Tap Check payment to see whether it can still be confirmed." : s.attempt ? `${s.attemptsLeft} of 3 payment attempts left.` : null,
        primary: out || late ? "check" : "pay", primaryLabel: out || late ? "Check payment" : "Pay booking fee",
        canCheck: !out && !late, canAbandon: true, countdown: true, tone: out ? "warn" : "neutral",
      };
    }
    case "payment_open":
      return { ...base, title: "Payment in progress", message: "Finish paying on the payment page, or check whether it has gone through. Don't start a second payment.",
        primary: "continue", primaryLabel: "Continue payment", countdown: true, tone: "warn" };
    case "checking":
      // Main's 0132 (#357): an attempt CourtBook timed out before the provider answered reads "checking" whether or not
      // the hold has ended. When the server says the booking is no longer held (or its hold time has passed), the player
      // is told the court was released AND that the payment is still unknown; Check stays (the server asks the provider).
      if ((s.bookingStatus && s.bookingStatus !== "pending" && s.bookingStatus !== "confirmed") || (opts.holdLeftMs !== null && opts.holdLeftMs <= 0)) {
        return { ...base, title: "Hold ended, payment not confirmed yet", message: HOLD_ENDED_UNCERTAIN,
          primary: "check", primaryLabel: "Check payment", canCheck: false, tone: "bad" };
      }
      return { ...base, title: "Checking your payment", message: CHECKING_MESSAGE,
        primary: "check", primaryLabel: "Check payment", canCheck: false, tone: "warn" };
    case "confirmed":
      return { ...base, title: "Court booked", message: "Your booking fee is paid. Pay the court price at the club.", primary: "view-booking", primaryLabel: "See booking", canCheck: false, tone: "good" };
    case "hold_expired":
      // §2 (7 Dec, P-14 on the local database): a fee that was refunded is said to be refunded, not "if you were charged…"
      if (s.paymentStatus === "refunded") return { ...base, title: "Hold ended, fee refunded", message: FEE_REFUNDED,
        primary: "none", primaryLabel: "", canCheck: false, tone: "bad" };
      return { ...base, title: s.noFeeTaken ? "Hold ended" : "Hold ended, payment not confirmed yet", message: s.noFeeTaken ? HOLD_ENDED_NO_FEE : HOLD_ENDED_UNCERTAIN,
        primary: "none", primaryLabel: "", canCheck: false, tone: "bad" };
    case "refund_due":
      // §2 (P-13): a cancelled booking (the club cancelled it, or the hold was released while paying) is not a late payment
      if (s.bookingStatus === "cancelled") return { ...base, title: "Booking cancelled, refund due", message: REFUND_DUE_CANCELLED,
        primary: "view-booking", primaryLabel: "See booking", canCheck: false, tone: "bad" };
      return { ...base, title: "Booking not confirmed, refund due",
        message: "Your payment arrived after the booking could no longer be confirmed. The booking fee is due back to you; it shows as refunded once the refund has been completed.", primary: "none", primaryLabel: "", canCheck: false, tone: "bad" };
    case "cancelled":
      return { ...base, title: "Booking cancelled", message: s.paymentStatus === "refunded" ? FEE_REFUNDED : null,
        primary: "view-booking", primaryLabel: "See booking", canCheck: false, tone: "bad" };
  }
}

/** 0109 (M2): what release_hold answered. Before 0109 it answered nothing (void): treated as released, as before. */
export function releaseOutcome(data: unknown): "released" | "already_confirmed" | "already_closed" {
  return data === "already_confirmed" || data === "already_closed" ? data : "released";
}
export const RELEASE_TOO_LATE = { title: "Your payment went through", body: "Your payment went through: court booked. The hold was not released." } as const;

/** Where a just-made reservation goes: a pending hold never shows "Court booked". */
/** WS3: the booking screen's notice for a recovered booking whose details did not match the reservation tapped. */
export const UNVERIFIED_RECOVERY = "We found this booking after the connection dropped, but its details don't match what you chose, so nothing can be paid from here. Check the court, time and price below. If it isn't what you wanted, an unpaid hold ends by itself when its time runs out, and a confirmed booking can be cancelled as usual. To continue with it, open it from Bookings.";
export function afterReserve(status: string): "booking-new" | "pay" | "booking" | "booking-unverified" {
  // WS3 (overnight 7→8 Dec): a booking recovered by its token whose details could not be matched to the reservation
  // the player made: shown with the server's own details and a notice, never with a Pay action from here
  if (status === "unverified") return "booking-unverified";
  if (status === "confirmed") return "booking-new";
  if (status === "pending") return "pay";
  return "booking";
}

// ------------------------------------------------------------------ the booking screen's fee line (Model 2)

export type FeeLine = { value: string; note: string };
/**
 * The booking fee on a fee_online booking, from the payment row the player can read. Unknown is never "Paid".
 * Failed or expired (review of bfdb39d, as the website's bookingFeeLine): "Not charged" ONLY when the server's status
 * says noFeeTaken (shared rule: every attempt refused or expired by the provider, or never sent, and nothing owed back).
 * The payment row alone cannot tell a provider's refusal from CourtBook's own timeout, so without that evidence (the
 * booking screen has no status answer) the outcome is uncertain: "Not confirmed", with the refund note. Never "Not paid".
 */
export function feeLine(paymentStatus: string | null | undefined, fee: number, noFeeTaken = false): FeeLine {
  const amount = `$${fee.toFixed(2)}`;
  switch (paymentStatus) {
    case "paid": return { value: `${amount} paid`, note: "Paid online" };
    case "pending": return { value: `${amount} not confirmed yet`, note: "Awaiting payment" };
    case "refund_due": return { value: `${amount} refund due`, note: "Refund due" };
    case "refunded": return { value: `${amount} refunded`, note: "Refunded" };
    case "expired": case "failed":
      return noFeeTaken === true ? { value: "Not charged", note: "No fee was taken" } : { value: "Not confirmed", note: NOT_CONFIRMED_NOTE };
    default: return { value: "See details", note: "Fee status unavailable" };
  }
}

/** What cancelling a fee_online booking means for the fee (D1). Wording only; cancel_booking decides. */
export function feeCancelNote(paymentStatus: string | null | undefined, fee: number): string {
  if (fee <= 0) return "There was no booking fee.";
  if (paymentStatus === "paid") return `The $${fee.toFixed(2)} booking fee is not refunded when you cancel. It is refunded if the club cancels.`;
  return FEE_TERMS;
}
