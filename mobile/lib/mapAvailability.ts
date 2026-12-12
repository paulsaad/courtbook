import { Platform } from "react-native";

/**
 * 13 Dec (Paul's constraint): the map must cost nothing to run: no billing account, no payment card, no usage-based
 * charge, no API key. It is drawn by MapLibre Native (MIT, open source, no telemetry, no key) with vector tiles from
 * OpenFreeMap's public instance (free, no key, no registration, no request limit; no SLA). See lib/mapStyle.ts and
 * docs/native/MAP-FREE-090.md.
 *  - iOS and Android: the same MapLibre map. No key, so nothing differs between builds.
 *  - Web (previews only): a schematic drawing, never presented as a map of real streets (components/ClubMap.web.tsx).
 * When the tiles cannot be loaded (OpenFreeMap down or unreachable, offline), the screen shows the list instead.
 */
export type MapAvailability = { ok: true; provider: "maplibre" | "schematic" } | { ok: false; reason: string };
export function mapAvailability(os: string = Platform.OS): MapAvailability {
  // Map switched off in JavaScript (the update-only alternative if MAP-1–16 fail after p8's builds): MapLibre stays in the
  // build unused and is never mounted, so OpenFreeMap is never contacted; the list, the filters and Directions stay.
  if (os === "ios" || os === "android") return { ok: false, reason: "The map isn't available in this version. Every club is in the list." };
  if (os === "web") return { ok: true, provider: "schematic" };
  return { ok: false, reason: "The map isn't available on this device. Every club is in the list." };
}
