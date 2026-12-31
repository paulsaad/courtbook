import type { Variant } from "./variant";
import { APP_NAME } from "./brand";

/**
 * E7 (store review): signing in with an email and a password.
 *
 * Why it exists: the live app signs in with an emailed code, Google or Apple. A store reviewer can receive none of
 * these for an account we prepare, and both stores require reusable credentials that always work (Apple 2.1(a),
 * Google Play "App access"). CourtBook gives a password only to the reviewer account; accounts made by code, Google or
 * Apple have none, so this form does nothing for them.
 *
 * Security (review 29 Nov; docs/m5/reviewer-access.md "Password sign-in and the live Auth settings"): this adds no
 * way to create an account (the app never calls signUp) and no server path. Supabase's own API already lets anyone
 * with the public key sign up with a password, or set one on their own signed-in account, whatever the app does; with
 * "Confirm email" on, a sign-up must still prove the address with the emailed code. Every account, however it signs
 * in, is the same player account to the database: the 18+ confirmation, community rules, roles and access rules apply
 * unchanged.
 *
 * Visibility comes from the installed app (its native bundle ID), never from a setting:
 * - CourtBook Staging: always shown, as before ("Staging test account"; automated tests use it).
 * - CourtBook (live): always shown, as a plainly labelled link on the sign-in screen for everyone. Never behind a
 *   gesture or a switch: Apple 2.5.19 forbids hidden or undocumented features, Google requires the reviewer's
 *   credentials to work at all times, and a build-time switch could be lost by a later over-the-air update (updates
 *   take their settings from the EAS environment, not from the build profile). The review notes describe it.
 *
 * The form only signs in. It never creates an account and never sends email.
 */
export type PasswordSignInMode = "staging" | "store" | "off";

export function passwordSignInMode(variant: Variant | null): PasswordSignInMode {
  if (variant === "staging") return "staging";
  if (variant === "production") return "store";
  return "off";   // not a native build of either app
}

export const PASSWORD_LINK = "Sign in with a password";
export const PASSWORD_HELP =
  `For accounts that ${APP_NAME} has given a password, such as app reviewers. Players sign in with an email code, Google or Apple.`;

/** The button is enabled only for something that can be an email address and a non-empty password. */
export function passwordReady(email: string, password: string): boolean {
  const e = email.trim();
  return e.length >= 3 && e.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(e) && password.length > 0 && password.length <= 1024;
}

type AuthError = { message?: string; status?: number; code?: string } | null | undefined;

/**
 * What the live form says when sign-in fails. Never Supabase's own text, and never whether the address exists (one
 * message for a wrong address and a wrong password). Staging keeps the raw message for testers.
 */
export function passwordErrorText(error: AuthError, mode: PasswordSignInMode): string {
  if (mode === "staging") return "Test sign-in failed: " + (error?.message ?? "unknown error");
  const code = error?.code ?? "";
  const msg = (error?.message ?? "").toLowerCase();
  if (error?.status === 429 || code === "over_request_rate_limit" || msg.includes("rate limit") || msg.includes("too many")) {
    return "Too many attempts. Wait a few minutes, then try again.";
  }
  if (code === "invalid_credentials" || msg.includes("invalid login credentials") || error?.status === 400) {
    return "That email and password don't match.";
  }
  return "We couldn't sign you in. Check your connection and try again.";
}
