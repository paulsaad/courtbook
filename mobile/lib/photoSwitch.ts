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

/**
 * 18 Dec (WS2): "Take a photo" only where the BINARY may use the camera. The installed 0.9.0 builds may not: Android
 * blocks CAMERA and the iOS binary has no camera usage text (expo-image-picker cameraPermission false), and on iOS opening
 * the camera without that text ends the app. app.json is a native fingerprint input, and an update is published only to
 * builds with the same fingerprint (mobile-update gate), so the app.json bundled with this code is the one the running
 * binary was built from: its picker settings say whether the camera is there.
 */
type PluginEntry = string | [string, Record<string, unknown>?];
// eslint-disable-next-line @typescript-eslint/no-require-imports
export function cameraInBinary(appJson: { expo?: { plugins?: PluginEntry[]; android?: { blockedPermissions?: string[] } } } = require("../app.json")): boolean {
  const picker = appJson.expo?.plugins?.find((p): p is [string, Record<string, unknown>] => Array.isArray(p) && p[0] === "expo-image-picker");
  const text = picker?.[1]?.cameraPermission;
  const blocked = appJson.expo?.android?.blockedPermissions?.includes("android.permission.CAMERA") ?? false;
  return typeof text === "string" && text.trim().length > 0 && !blocked;
}
