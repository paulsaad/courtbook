import Constants from "expo-constants";
import { Platform } from "react-native";

/**
 * WS1/WS2: may this build draw the map?
 *  - iOS: Apple Maps (MapKit), no key: yes.
 *  - Android: Google Maps SDK: only when the build carries an API key (config/mapsKey.js). react-native-maps crashes
 *    without one, so without it the Courts tab offers the list only and says why.
 *  - Web (previews only): a schematic drawing, never presented as a map of real streets (components/ClubMap.web.tsx).
 */
export type MapAvailability = { ok: true; provider: "apple" | "google" | "schematic" } | { ok: false; reason: string };
export function mapAvailability(os: string = Platform.OS, cfg: unknown = Constants.expoConfig): MapAvailability {
  if (os === "ios") return { ok: true, provider: "apple" };
  if (os === "web") return { ok: true, provider: "schematic" };
  if (os === "android") {
    // Expo removes android.config (where the key is) from the runtime configuration; app.config.ts sets extra.androidMap
    // exactly when it put a key into the native manifest. An OTA update cannot switch this on for a binary without a
    // key: the key changes the native fingerprint, so the update workflow's fingerprint gate refuses such an update.
    const flag = (cfg as { extra?: { androidMap?: unknown } } | null)?.extra?.androidMap;
    return flag === true ? { ok: true, provider: "google" } : { ok: false, reason: "The map isn't available in this version of the app yet. Every club is in the list." };
  }
  return { ok: false, reason: "The map isn't available on this device. Every club is in the list." };
}
