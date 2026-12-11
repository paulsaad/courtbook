/**
 * WS2 (0.9.0 overnight campaign): the Android map (Google Maps SDK through react-native-maps) needs an API key in the
 * native manifest. iOS uses Apple Maps (MapKit) and needs no key.
 *
 * The key is NEVER in the repository. It comes from the EAS environment variable MATCHSLOT_GOOGLE_MAPS_ANDROID_KEY,
 * created by Paul in Google Cloud (restricted to the Maps SDK for Android, to app.matchslot.mobile and
 * app.matchslot.mobile.staging, and to their signing certificates). No key exists yet; creating one is not authorized.
 *
 * Without a key the build still succeeds and the app shows the list only (lib/mapAvailability.ts): react-native-maps
 * would CRASH on Android without one, so the map is never rendered then. A value that is present but is not a Google
 * API key stops a distributed build (a pasted secret of another kind must not end up inside the app).
 */
const KEY_RE = /^AIza[0-9A-Za-z_-]{35}$/;
class MapsKeyError extends Error {}
function resolveAndroidMapsKey(env) {
  const v = (env.MATCHSLOT_GOOGLE_MAPS_ANDROID_KEY ?? "").trim();
  if (!v) return null;
  if (!KEY_RE.test(v)) {
    if (env.EAS_BUILD === "true" || env.EAS_BUILD === "1") throw new MapsKeyError("MATCHSLOT_GOOGLE_MAPS_ANDROID_KEY is set but is not a Google Maps API key (expected AIza… 39 characters). Build refused.");
    return null;
  }
  return v;
}
module.exports = { resolveAndroidMapsKey, MapsKeyError, KEY_RE };
