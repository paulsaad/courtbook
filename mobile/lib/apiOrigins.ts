import type { Variant } from "./variant";

/**
 * The website origin every native API client of an installed MatchSlot app talks to, per variant: account deletion
 * with Apple (lib/appleDeletionNative.ts), profile photos (lib/playerPhoto.ts), Apple token capture
 * (lib/appleTokenCapture.ts) and booking-fee payments (lib/feePayment.ts). One place, fixed at build time, never read
 * from configuration, so an app can never be pointed at the other environment's server.
 *
 * Staging (4 Dec): https://staging.matchslot.app serves the API without Vercel's login page (a domain-specific
 * Deployment Protection Exception); the older Vercel staging address stays protected
 * and answers 302, so no app uses it any more. Every build probes the routes of the features it turns on at this origin
 * first (scripts/check-api-origin.mjs reads this file).
 */
export const API_ORIGIN: Readonly<Record<Variant, string>> = {
  production: "https://matchslot.app",
  staging: "https://staging.matchslot.app",
};
