/**
 * MatchSlot (Paul, 2 Dec): the product's name, as players see it. Every player-visible mention of the app's name comes
 * from here, so a later change is one edit. Internal names stay as they are (the repository, the EAS slug `courtbook`,
 * Sentry projects, storage keys such as `courtbook.pending-reservation.v1.`, test accounts on courtbook.test).
 *
 * Texts that must match the website word for word (shared/*.ts, lib/accountClosing.ts ↔ src/lib/deletion/copy.ts)
 * change together with the website's rebrand (B1), not here.
 */
export const APP_NAME = "MatchSlot";
export const STAGING_APP_NAME = "MatchSlot Staging";
export const TAGLINE = "FIND • BOOK • PLAY";
/** Support address (D5: forwarded to Paul's inbox). Replaces the old CourtBook Gmail address; forwards to matchslot.contact@gmail.com (Paul, 17 Dec). */
export const SUPPORT_EMAIL = "support@matchslot.app";
// The public website, https://matchslot.app, is WEBSITE_URL in lib/legal.ts: scripts/check-legal-pages.mjs reads it there.
