import { Platform } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import { supabase } from "./supabase";

/**
 * Sign in with Apple, natively, then hand Apple's identity token to Supabase.
 *
 * The nonce protects against a replayed token: Apple receives the SHA-256 of a fresh random value
 * and signs it into the token; Supabase receives the raw value and checks that it hashes to what
 * Apple signed. A token captured from another sign-in cannot be reused here.
 *
 * Apple gives the person's name only on their very first sign-in to this app, and never inside the
 * token, so it is written to the profile at that moment if the profile has no name yet.
 *
 * Accounts are never matched by name, phone or any other detail here (#187 rule 1): an Apple ID reaches an existing
 * account only through Supabase (the same Apple ID, or the same verified email) or through "Connect Apple" from a
 * signed-in session (lib/appleLink.ts). Apple's private relay addresses (privaterelay.appleid.com, private.icloud.com)
 * are ordinary addresses to the app: nothing filters or rewrites them.
 */
export type AppleResult =
  | { ok: true; newAccount: boolean; userId: string; name: string | null; code: string | null }
  | { ok: false; cancelled: boolean; message?: string };

export async function appleAvailable(): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  return AppleAuthentication.isAvailableAsync();
}

export type AppleCredential =
  | { kind: "ok"; token: string; rawNonce: string; name: string | null; code: string | null }
  | { kind: "cancelled" }
  | { kind: "unavailable" }
  | { kind: "no_token" };

/** Apple's sheet with a fresh nonce: the hashed nonce goes to Apple, the raw one is kept for Supabase. */
export async function appleCredential(withScopes: boolean): Promise<AppleCredential> {
  const rawNonce = Crypto.randomUUID() + Crypto.randomUUID();
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: withScopes
        ? [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL]
        : [],
      nonce: hashedNonce,
    });
  } catch (e) {
    return (e as { code?: string }).code === "ERR_REQUEST_CANCELED" ? { kind: "cancelled" } : { kind: "unavailable" };
  }
  if (!credential.identityToken) return { kind: "no_token" };
  const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(" ").trim();
  // Apple's one-time authorization code (minutes; single use): only for lib/appleTokenCapture.ts, never stored or logged
  return { kind: "ok", token: credential.identityToken, rawNonce, name: name || null, code: credential.authorizationCode ?? null };
}

/** A sign-in that created this account a moment ago, with Apple as its only way in (A2). */
export function isNewAppleAccount(
  user: { created_at?: string; identities?: { provider?: string }[] | null },
  now: number = Date.now(),
): boolean {
  const created = user.created_at ? Date.parse(user.created_at) : NaN;
  const ids = user.identities ?? [];
  return Number.isFinite(created) && now - created < 60_000 && ids.length === 1 && ids[0]?.provider === "apple";
}

export async function signInWithApple(): Promise<AppleResult> {
  const c = await appleCredential(true);
  if (c.kind === "cancelled") return { ok: false, cancelled: true };
  if (c.kind === "unavailable") return { ok: false, cancelled: false, message: "Apple sign-in is not available right now. Use your email instead." };
  if (c.kind === "no_token") return { ok: false, cancelled: false, message: "Apple did not return a sign-in token. Try again." };

  const { data, error } = await supabase.auth.signInWithIdToken({ provider: "apple", token: c.token, nonce: c.rawNonce });
  if (error || !data.user) {
    return { ok: false, cancelled: false, message: "Could not finish Apple sign-in. Use your email instead." };
  }
  const newAccount = isNewAppleAccount(data.user);
  // A new account writes nothing until the person has read the notice and chosen to continue (A2): the screen calls
  // saveAppleName then. An existing account gets the name now, if Apple sent one and the profile has none.
  if (!newAccount && c.name) await saveAppleName(data.user.id, c.name);
  return { ok: true, newAccount, userId: data.user.id, name: c.name, code: c.code };
}

/** Best effort, and only when the profile is still unnamed: never overwrite a name the person set. */
export async function saveAppleName(userId: string, name: string | null): Promise<void> {
  if (!name) return;
  await supabase.from("profiles").update({ name }).eq("id", userId).is("name", null);
}

/** A2: shown once, when an Apple sign-in has just created a new account. */
export const NEW_APPLE_ACCOUNT = {
  title: "New account created",
  body:
    "A new account was created for this Apple ID. If you already have an account with your email or Google, sign out, " +
    "sign in that way, then connect Apple in Profile.",
  signOut: "Sign out",
  continue: "Continue",
};
