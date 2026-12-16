# Campaign C8 — map rendering evidence and remaining physical uncertainty (16 Dec)

**Simulators and emulators: not available here.** This workspace has no `/dev/kvm`, no Android SDK and no Xcode. The tile host (`tiles.openfreemap.org`) is also refused by this workspace's network, so no screenshot of a real map can be produced. Nothing below is device evidence.

**Proven here.**
1. **The cause and the fix (#501).** Map mode used to draw the map only when a club had coordinates. It now always draws it, on Lebanon by default.
2. **The map's native code is in the installed builds.**
   - `@maplibre/maplibre-react-native` 11.5.2 is a config plugin in `app.json`.
   - React Native autolinking lists it for Android (`android/build.gradle`) and iOS (`MapLibreReactNative.podspec`).
   - The release fingerprints, which hash native dependencies and config plugins, are unchanged (`8bc51445` / `76f56534`). So builds 4 and 5 contain the same native MapLibre that this JavaScript expects.
3. **The props match the installed library.** Every prop and callback the app passes is type-checked against MapLibre 11.5.2's own types (`tsc` clean).
4. **New tests: zero clubs on the map** (3 tests in `courtsMap.test.tsx`). All 3 fail on the pre-#501 code.
   - Tiles drawn: the health check runs on the tiles and the map stays. There is no false "couldn't load" because there is no marker.
   - Tiles never drawn: the list appears at 20 s with the note, the club stays listed, and "Try the map again" remounts the map.
   - Immediate native failure: the list appears at once.

**Remaining physical uncertainty (must be confirmed on the Galaxy A17 and iPhone 11).**
- Does MapLibre draw OpenFreeMap tiles on these phones and networks? If it does not, the app falls back to the list with "Try the map again" (proven above). It does not stay blank.
- Pinch, zoom and pan feel; marker legibility; the selected-club card over the map; safe areas.
- Location permission prompts (Android with location services off; iOS outside Lebanon) do not block the map. This is proven in Jest, not on the phones.
