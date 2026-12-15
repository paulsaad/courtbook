/**
 * Profile photo UPLOADS for 0.9.0 (Paul, 13 Dec): in scope but OFF until staging qualification and his explicit
 * activation. OFF unless the bundle is built (or updated) with EXPO_PUBLIC_PHOTO_UPLOADS=1, which the build and update
 * guards refuse while release/requirements.json does not approve "photos" (config/buildGuard.js, scripts/ota-guard.mjs).
 *
 * OFF means: no Add or Change photo control and no picker; where the control would be, the sheet says
 * "Profile photos are not available yet." (the website's words). Avatars still show initials, or a player's already
 * approved photo, and removing one's own photo stays possible (privacy). Turning uploads ON is a release decision,
 * never a runtime toggle.
 */
export const PHOTOS_UNAVAILABLE = "Profile photos are not available yet.";
export function photoUploadsOn(): boolean {
  return process.env.EXPO_PUBLIC_PHOTO_UPLOADS === "1";
}
