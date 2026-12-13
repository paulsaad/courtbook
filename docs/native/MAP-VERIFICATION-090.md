# Club map: architecture and verification for the pilot build (Aux, 13 Dec night)

The detailed record is `MAP-FREE-090.md`. This page verifies each point Paul listed against the qualified code
`8ed86be5`. No change to the map architecture is proposed: no material defect was found.

## 1. Architecture

| Layer | What |
|---|---|
| Screen | Courts tab, List / Map switch; the choice is remembered (only "map" or "list", never a position) |
| Map library | `@maplibre/maplibre-react-native` 11.5.2 (MIT), MapLibre Native on Android and iOS, new architecture, Expo config plugin |
| Tiles, style, fonts | OpenFreeMap public instance, style "Liberty", host `tiles.openfreemap.org` only (`lib/mapStyle.ts`, `MAP_HOSTS`) |
| Club positions | MatchSlot's own coordinates (`clubs.lat/lng`), one read per list; never geocoded |
| Booking | Not from the map: "See times and book" opens the existing club page, and the server checks every price and time |
| Health | `lib/mapHealth.ts`: a map counts as working only when streets are actually drawn; on failure, the List is shown with a note |

**Why OpenFreeMap, not the earlier native provider plan.**
- The 11–12 Dec plan (#436/#443) used `react-native-maps`: Apple MapKit on iOS, Google Maps on Android.
- Google Maps on Android needs an API key and a **Google Cloud billing account with a payment card**.
- Paul's 13 Dec condition was zero operating cost: no billing account, no card, no usage charges, no paid tiles.
- MapLibre with OpenFreeMap meets it: no key, no account, no card, the same library on both platforms, and the map works on Android without Paul doing anything.
- The Google/Apple branches are preserved, untouched.

## 2. Verification

| Point | Finding | Evidence |
|---|---|---|
| Licensing | MapLibre RN: MIT. OpenFreeMap: free, commercial use "Yes", no registration, keys or cookies (openfreemap.org, checked 13 Dec). Data: OpenStreetMap, ODbL | `MAP-FREE-090.md` §2 |
| Required attribution | OpenFreeMap requires the OpenStreetMap and OpenMapTiles credit (the OpenFreeMap part is optional). The app always shows "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap" **under** the map, each credit opens its page, and MapLibre's (i) stays | test "credits always visible under the map"; device MAP-10 |
| External dependency | One host, `tiles.openfreemap.org`, with no SLA (donation-funded). A test refuses any other host (S8), lookalikes, credentials in the address, the OSM tile servers, Nominatim and paid map APIs | `mapStylePinned` S1–S9, `clubMap` zero-cost guards |
| Failure | Tiles never drawn → the List after 20 s with "couldn't load" (H1, H8); provider stops after working → "stopped" and the List (H3, H3c, H9, H10); "Try the map again" mounts a fresh map (H3d) | `courtsMap` H1–H13 |
| Offline | The map is not mounted offline; the List shows with a note, and the map comes back online (H5, H6) | `courtsMap` "offline" |
| Missing coordinates | Clubs without a point are listed under the map (8, then "Show all N"); a club with no point and no free times stays discoverable | 2 tests |
| Clubs at the same place | Drawn as one marker labelled with the count (a club listed twice is drawn once) | `clubMap` "two clubs at exactly the same point" |
| Sport filters | The filter drives the map; a late answer for the previous sport never draws markers; **no club for a sport: no map, the words "No clubs match these choices", and the List agrees** (added 13 Dec) | 3 tests |
| Selection and back to the list | Marker → card → club page; a chosen club does not carry to the List or back to the Map (added 13 Dec) | 2 tests |
| Club logo fallback | In p11 (with Direction A): the map card shows the cover with the logo, or the logo, or the club's initials (`ClubThumb`). The fallback without visuals keeps the cover or the court-line placeholder | `clubLogo.test.tsx` |
| Optional location | Asked only when the person taps Near me; approximate only (`ACCESS_FINE_LOCATION` blocked; iOS reduced accuracy by default); refusing leaves an area chooser. The approved permission text is pinned | test "permission text is exactly the approved wording" |
| Privacy | Panning and zooming send nothing to MatchSlot. The "you are here" dot is drawn by the app, never sent. Tiles stop at zoom 14 (about 2 km in Lebanon), so the provider never learns a finer area. Requests carry no credentials | S2, S9, "panning and zooming send nothing" |
| Native release configuration | Plugin in `app.json`; no key in any environment; the module changes the native fingerprint, which the 0.9.0 build needs anyway; `check-native-config.sh` PASS. Only a Gradle build confirms the final merged manifest | p11 qualification |

## 3. Residual risks (accepted for the pilot, unchanged)

- No SLA from OpenFreeMap. Every failure falls back to the List; booking never depends on the map.
- OpenStreetMap street detail around the pilot clubs is not proven (device MAP-9). Club markers use MatchSlot's coordinates, so a missing street never misplaces a club.
- Two health edge cases after first readiness (`MAP-FREE-090.md` §4c): device rows MAP-15 and MAP-16 make them visible.
- Agreed remedy if any of these fails on the phones: remove the Map choice. The List and the club page's Directions link remain.
