/**
 * System deep links before Expo Router sees them (20 Dec, REVIEW-094 D5).
 *
 * Google sign-in returns to `<scheme>://auth-callback?code=…`. That return belongs to the sign-in screen's own
 * browser session (expo-web-browser reads it and the code is exchanged there, lib/authReturn.ts), but Expo Router also
 * receives every incoming URL and would navigate to "/auth-callback", a route that does not exist: an "Unmatched route"
 * screen, and the sign-in screen's finish() (router.back()) would then only pop that stray screen. So the auth return is
 * never a navigation: while the app runs it is dropped; on a cold start (the app was closed during sign-in, the code can
 * no longer be exchanged) the app opens at Home. Every other link is unchanged.
 */
const AUTH_RETURN = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/?auth-callback(?:[/?#]|$)/i;

export function isAuthReturn(path: string): boolean {
  return AUTH_RETURN.test(path.trim());
}

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  try {
    if (isAuthReturn(path)) return initial ? "/" : null;
  } catch {
    /* never block a link because of this check */
  }
  return path;
}
