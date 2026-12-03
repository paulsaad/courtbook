import { Platform } from "react-native";
import { supabase } from "./supabase";
import { installedVariant } from "./appIdentity";
import { DELETION_SERVER } from "./appleDeletionNative";

/**
 * 0112 / #202 (draft, OFF): after a successful Sign in with Apple or "Connect Apple", the app gives the server Apple's
 * fresh one-time authorization code (POST /api/account/apple-token { authorizationCode }), so the server can keep the
 * Apple refresh token, encrypted, and revoke it when the account is deleted from ANY platform. The server stores it only
 * if the verified Apple ID is already linked to the bearer's own account (Main's contract, #202).
 *
 * Rules (review 3 Dec, round 6):
 * - Account-bound: sent only while the stored session is the account that just signed in or connected (`forUser`),
 *   with that account's own token; another account (or none) → nothing is sent.
 * - Never blocks authentication: called after the sign-in or connection has succeeded, never awaited by it; every
 *   failure (no answer, 4xx/5xx, a thrown error) is swallowed and changes nothing on screen.
 * - The code is never logged, stored, put in a URL or kept: it lives only in this call. Crash reports keep only the
 *   method, the URL template and the status (lib/crash.ts), never bodies.
 * - Off unless EXPO_PUBLIC_APPLE_TOKEN_CAPTURE=1 on an installed iOS app; the server answers 503 until it is configured.
 */
export type CaptureDeps = {
  on: boolean;
  server: string | null;
  session: () => Promise<{ userId: string; token: string } | null>;
  post: (url: string, token: string, body: { authorizationCode: string }) => Promise<unknown>;
};

export async function captureAppleToken(d: CaptureDeps, forUser: string, code: string | null | undefined): Promise<"sent" | "skipped"> {
  try {
    if (!d.on || !d.server || !code) return "skipped";
    const s = await d.session().catch(() => null);
    if (!s || s.userId !== forUser || !s.token) return "skipped";
    await d.post(`${d.server}/api/account/apple-token`, s.token, { authorizationCode: code }).catch(() => undefined);
    return "sent";
  } catch {
    return "skipped";
  }
}

export function liveCaptureDeps(): CaptureDeps {
  return {
    on: process.env.EXPO_PUBLIC_APPLE_TOKEN_CAPTURE === "1" && Platform.OS === "ios" && !!installedVariant,
    server: installedVariant ? DELETION_SERVER[installedVariant] : null,
    session: async () => {
      const s = (await supabase.auth.getSession()).data.session;
      return s?.user?.id && s.access_token ? { userId: s.user.id, token: s.access_token } : null;
    },
    post: async (url, token, body) => {
      // the answer is not read: whatever it is, nothing changes for the person
      await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    },
  };
}

/** Fire and forget, for the screens: never awaited by a sign-in, never throws. */
export function captureAfterApple(forUser: string, code: string | null | undefined, deps: () => CaptureDeps = liveCaptureDeps): void {
  try { void captureAppleToken(deps(), forUser, code).catch(() => undefined); } catch { /* nothing */ }
}
