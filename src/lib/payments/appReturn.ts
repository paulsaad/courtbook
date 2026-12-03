/**
 * The app link the payment page hands back to (M12.4). Only the app's own schemes are accepted, from this deployment's
 * PAYMENT_APP_SCHEME (MatchSlot, #193: staging matchslot-staging, live matchslot; the CourtBook schemes stay accepted
 * until the old apps are retired, R6); anything else means no app link.
 * The link carries nothing: the app asks the server where the payment stands.
 */
export const APP_SCHEMES = ["matchslot", "matchslot-staging", "courtbook", "courtbook-staging"] as const;

export function appReturnLink(env: Record<string, string | undefined> = process.env): string | null {
  const s = env.PAYMENT_APP_SCHEME;
  return s && (APP_SCHEMES as readonly string[]).includes(s) ? `${s}://payment-return` : null;
}
