// WS9 (13 Dec): the Courts messages that appear while the screen is open are announced (Text role "alert" →
// lib/announce.ts): the map offline, the map failed, club locations not loaded.
import { readFileSync } from "node:fs";
import { join } from "node:path";
const src = readFileSync(join(__dirname, "../app/(tabs)/courts.tsx"), "utf8");
it.each([
  ['testID="map-offline"', /<Text variant="secondary" accessibilityRole="alert"[^>]*testID="map-offline">/],
  ["failureWords(mapFailed)", /<Text variant="secondary" accessibilityRole="alert"[^>]*>\{failureWords\(mapFailed\)\}/],
  ["club locations", /<Text variant="secondary" accessibilityRole="alert"[^>]*>Couldn't load club locations/],
])("%s is announced", (_n, re) => { expect(src).toMatch(re); });
