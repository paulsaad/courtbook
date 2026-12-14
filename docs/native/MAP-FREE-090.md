# MatchSlot 0.9.0: the free interactive map (MapLibre + OpenFreeMap), Aux, 13 Dec

**Paul's constraint (13 Dec):** the map must have zero additional operating costs:
- no billing account;
- no payment card;
- no exposure to usage-based charges.

It must also not use paid geocoding, Places, Directions or commercial tile subscriptions, add no hosting expenditure, and
not use the public OpenStreetMap tile servers as a production backend.

**Branch:** `app/090-map-free`, built on #443 `b33983ed`, which is built on #436 `6ce0e5fc`.

**Preserved separately and untouched:** the Google/Apple implementation (#436 `6ce0e5fc`, #443 `b33983ed`).

## 1. What changed

| | Google/Apple (#436/#443) | Free (this branch) |
|---|---|---|
| Native library | react-native-maps 1.29.11 | **@maplibre/maplibre-react-native 11.5.2** (MIT) |
| iOS map | Apple MapKit | MapLibre Native |
| Android map | Google Maps SDK, **key + Cloud billing account required** | MapLibre Native, **no key** |
| Tiles | Apple / Google | **OpenFreeMap public instance**, style "Liberty" (`tiles.openfreemap.org`) |
| Cost | $0 for map loads, but a billing account (card) is required on Android | **$0, no account, no card, no key, no registration** |
| Android before Paul acts | list only (no key) | **map on both platforms** |
| Workflow key handling | `maps-key.sh` in the update fingerprint gates (p4) | **removed**: there is no key |

**Kept unchanged:**
- the compact Map-mode filters (#443);
- grey markers and the legend;
- the preview card under the map;
- booking through the existing club page;
- server-authoritative availability ("checked again when you book");
- clubs without a map point listed under the map;
- the offline fallback;
- the approved permission text.

## 2. Terms, attribution, coverage (checked 13 Dec)

- **OpenFreeMap:**
  - It is free to use, with no limits on map views or requests, and has no registration, user database, API keys or
    cookies (github.com/hyperknot/openfreemap).
  - Its site answers "Yes" to commercial use. It states there is no SLA or personalized support at present; the
    public instance is funded by donations, with Cloudflare sponsoring bandwidth.
  - Its terms of service (26 Feb 2025) describe a completely free service provided as-is, with no warranties.
  - **Consequence:** the map has no availability guarantee. The app treats it as optional: any load failure or
    15-second stall shows the list.
- **Not the OSM tile servers.** The app never contacts `tile.openstreetmap.org`. OSMF states its tiles are not free
  and not intended for commercial use. A test forbids that host, Nominatim and every paid map API host in the app
  source.
- **Attribution.**
  - OSMF's 2021 guideline allows the credit in any corner of the map, or adjacent to it.
  - The adopted guidelines rejected hidden "i"-button attribution; the community reading is that it must be visible
    without interacting.
  - The app therefore **always shows "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap" directly under the
    map**, and keeps MapLibre's (i) button.
  - OpenFreeMap's own attribution says MapLibre adds it automatically; displaying the OpenFreeMap part is optional.
- **Lebanon coverage: risk, not proven.**
  - The tiles are OpenStreetMap's planet (TileJSON bounds: the whole world; build 2026-11-22; zoom 0–14, overzoomed
    beyond that).
  - OSM's Lebanon pages are dated: Beirut's page says main roads are mostly mapped but the city is far from complete;
    the Lebanon project lists Tripoli as needing local mappers.
  - Later work exists: Apple created MapRoulette road-quality challenges for Lebanon in 2022, and HOT volunteers
    mapped about 200,000 buildings in South Lebanon and Nabatieh.
  - **Street detail around the pilot clubs must be judged on a phone (device row MAP-9).** The club markers come from
    MatchSlot's own coordinates, not from OSM, so a gap in OSM streets does not misplace a club.
  - Labels: the Liberty style shows `name_en`, then the local name, which suits Lebanon's Arabic/Latin naming.

## 3. Compatibility

| Item | Finding |
|---|---|
| Version | 11.5.2 (npm `latest`); peer dependencies Expo ≥ 54, React Native ≥ 0.80, React ≥ 19.1. The app is Expo SDK 58, RN 0.88.1: **compatible** |
| Architecture | v11 supports only the new architecture (the app's) |
| Expo | Config plugin `@maplibre/maplibre-react-native` in `app.json`; not usable in Expo Go (the app uses EAS builds) |
| Android / iOS | One API on both (MapLibre Native Android / iOS) |
| Telemetry | MapLibre Native removed Mapbox's end-user tracking |
| Permissions | The library's Android manifest declares `ACCESS_FINE_LOCATION`; the app already blocks it (`blockedPermissions`), so the merged manifest keeps **approximate location only**. `check-native-config.sh`: PASS. The final merged manifest is confirmed only by a Gradle build (not run) |
| Fingerprint | New native module, so a new binary is needed (0.9.0 needs one anyway). No key, so staging and production differ only as before |

## 4. Behaviour (tests: `courtsMap` 32, `clubMap` 21 with the zero-cost guards, `mapScale` 5)

- **Markers and clustering:** the app's own screen-grid clustering, unchanged (2,000 clubs → at most 199 markers at
  city zoom). Markers are MapLibre view markers.
- **Zoom, recentre and Near me:** the camera moves with `fitBounds`. The app's region ↔ bounds conversion is tested.
- **Location privacy:**
  - no MapLibre user-location layer; a test forbids `UserLocation` and `useCurrentPosition` in the map;
  - the dot is the app's rounded point;
  - the tile server sees the area shown and the IP, and nothing else (no key, no cookie).
- **Readiness:**
  - `onDidFinishLoadingMap` = loaded;
  - `onDidFailLoadingMap` = list at once;
  - nothing within 15 s = list;
  - offline = list with a note; the map returns when the phone is online.
- **Zero cost:**
  - tests forbid react-native-maps, expo-maps and the Mapbox SDK in dependencies;
  - no `googleMaps` or key in the configuration;
  - no Google or Mapbox API, MapTiler, OSM tile or Nominatim host in the source;
  - the style host is exactly `tiles.openfreemap.org`.
- **Directions:** the club page's "Directions" button opens a free external Google Maps directions link
  (`shared/places.ts`), unchanged. It is not an API call.

Full jest on this branch: 3581/3581.

## 4b. Map health (13 Dec, review of p5): a loaded style is not a visible map

`lib/mapHealth.ts` (pure) and `ClubMap.tsx`:
- **Ready** only when MapLibre reports features drawn from tiles in five small sample boxes
  (`queryRenderedFeatures`; markers are app views and never count). Samples are taken when the style has loaded,
  whenever the map reports itself fully rendered, and every 2 s while loading.
- **The timeout covers the whole load**, style and first visible tiles: **20 s** (was 15 s, and stopped at style load).
  The style can arrive while every tile fails; that now ends in the List with "The map couldn't load…".
- **After ready**, two consecutive empty screens 2 s apart, on an area at least ~2 km tall, count as "stopped". The List then shows
  "The map stopped loading…" with "Try the map again". A close-up of an empty place, or a failing query, is not
  judged. MapLibre's own failure event after ready also counts as stopped.
- **Offline**: the map is not mounted, and the list has a note. Back online: mounted afresh, with a fresh check. A failure
  that happened while the link was bad clears by itself once the phone is back online.
- **12 Dec review of p6.**
  - *Useful streets*: readiness needs a road or a place name (OpenMapTiles `class`: motorway…path, city…neighbourhood) in the sample boxes, not any feature: water or land alone is not ready. It is keyed on the tile schema, not on the style's layer ids. A schema change would leave the map not ready, so the list shows (fail closed).
  - *Not dependent on render events*: a check runs 2 s after every map move, and every 30 s while the map is shown (backstop).
  - *Bounded*: five 96 px boxes per check, at most one re-check pending; a quiet map costs at most about 2 checks a minute.
  - After ready, a sea-only view is not a failure: any drawn feature counts there, because a failed tile draws nothing at all.
  - Tests H8–H12. Each improvement removed in turn makes exactly its test fail (H8, H9, H10).
- **Unmount** cancels every pending sample and timer. Nothing is reported late.
- Tests: `courtsMap` H1–H7 (style then no tiles; slow tiles at 18 s; stop after success; single empty screen refilled;
  failure event after ready; close-up and query errors; reconnect recovery; offline→online remount; unmount). Negative
  control: when style load is treated as ready (the old behaviour), H1, H1b, H5 and one more fail.
- **Credits** are links: OSM → openstreetmap.org/copyright, OpenMapTiles, OpenFreeMap. They open in the in-app browser
  and are always visible under the map (`mapIndependence.test.tsx`).
- **Directions** on the club page imports nothing from the map and is a plain Google Maps directions address
  (no key, no API): it works with the map removed or failing (`mapIndependence.test.tsx`).

## 4b2. Main's privacy review of p7 (12 Dec): findings and answers

1. **Hosts not pinned → fixed in p8** (`lib/mapStylePinned.ts`).
   - The app reads the style and each tiled source's TileJSON itself (two reads for Liberty).
   - It requires every address to be **https on `tiles.openfreemap.org`**: style, glyphs, sprite, TileJSON, the tile addresses, and any other address anywhere in the style except attribution text.
   - MapLibre gets the checked style object with the tile addresses written in, so no TileJSON lookup is left to the native side.
   - Any other host, plain http, an odd shape, or a read over 10 s means the List (load note). Read once per app session; a failure is not kept.
   - Tests S1–S9 and H13. Control: an unchecked style drawn at once makes 2 tests fail.
   - Bundling a reviewed copy of the style, Main's first option, was not possible here: the host is not reachable from this workspace. Run-time pinning gives the same guarantee without a stored copy going stale.
2. **What the provider learns.** The phone's IP and the area on screen.
   - The tiles stop at **zoom 14** (TileJSON `maxzoom` 14; test S9). Zooming further re-uses zoom-14 tiles, so the finest area the provider can see is one zoom-14 tile, about 2 km across in Lebanon, never a building.
   - Near me uses approximate location only (ACCESS_FINE_LOCATION blocked).
3. **Request headers.** The style and TileJSON reads use plain `fetch` with `credentials: "omit"` and no Authorization header (test S2). The app installs no global fetch wrapper, and Supabase uses its own client. The tile, font and sprite requests are made by MapLibre Native's own HTTP stack; the app configures no interceptor, custom header or shared client for it (app.json plugins and config checked). Device confirmation of headers needs a proxy on the phone; not part of Paul's rows.
4. **Apple privacy manifest.** To be confirmed on the first real iOS build: the MapLibre framework inside the built app carries its `PrivacyInfo.xcprivacy`. This is a step in `BUILD-PROCEDURE-090.md` (unzip the .ipa and look inside `Frameworks/`).

Legal questions L-MAP1–3 stay with Paul and legal (Main's comment on #449).

## 4c. Remaining risk, accepted for the pilot (12 Dec review of p7; no further map revision)

1. **After first readiness, any drawn feature resets the failure count.** That includes water and land, and tiles
   already cached for a neighbouring area. If the map service fails while some of the five sample boxes still show cached
   features, the map can show blank patches without switching to the list. The person still has the List one tap away,
   and the free times shown come from the server.
2. **A failed feature query is inconclusive.** It counts neither for nor against.
   - Before readiness this is safe: the 20 s limit then shows the list (MAP-11).
   - After readiness, a map whose queries fail on a phone would never be judged "stopped". Only the device rows can show whether this happens.
3. Neither is fixed here, by decision: a further revision is not justified before the device results. Rows MAP-13
   (extended), MAP-15 and MAP-16 make both visible on the phones. If either shows a map left blank without the list
   note, the remedy is the agreed one: remove the map from 0.9.0 (List and Directions stay).

## 5. Not verified here (device rows)

| Row | Phone | Check |
|---|---|---|
| MAP-9 | both | Lebanon detail: streets and labels around 3 pilot clubs (Tripoli, Batroun, Jbeil). Record "usable" or "too sparse" |
| MAP-10 | both | Credits line visible under the map; each credit opens its page (OSM: copyright and licence); (i) opens the attribution |
| MAP-11 | both | Cold start of Courts → Map on mobile data: first tiles in under 5 s, or the list after 20 s. Never a blank map left on screen |
| MAP-12 | iPhone | Slow link: Settings → Developer → Network Link Conditioner → "Very Bad Network" → Courts → Map. Streets within 20 s, or the List with "The map couldn't load…". Never a blank map |
| MAP-13 | iPhone | Provider failure after success: map showing streets → Network Link Conditioner "100% Loss" → pan far away (another region) → within about 5 s the List with "The map stopped loading…" (or the offline note, if the phone itself reports no connection). Conditioner off → "Try the map again" (or wait, if it showed the offline note) → streets again |
| MAP-14 | both | Map failed or off: open any club → Directions opens Google Maps with a route |
| MAP-15 | iPhone | Risk 1: streets showing over Tripoli → Network Link Conditioner "100% Loss" → pan slowly so half the screen stays on the area already seen | Record: either the list with "The map stopped loading…", or a map with blank patches and **no** note. The second is the accepted risk; note how long it lasts and whether the List button works |
| MAP-16 | both | Risk 2: use the map normally for 5 minutes (zoom in to street level, out to all of Lebanon, pan to the coast and to the mountains) | Never a map that stays blank or grey with no note for more than about 30 s. If it happens, record the place and zoom: it is the query-failure case |

MAP-1 to MAP-8 still apply. MAP-6 (A17 without a key) no longer exists: there is no key.

## 6. Recommendation

The free map meets every cost condition. The open questions are availability (no SLA) and Lebanese street detail;
neither can corrupt a booking, because the list stays one tap away and every failure falls back to it.

**Recommendation:** keep the free map in the 0.9.0 candidate (p5), behind the device rows above. If MAP-9 finds the
pilot areas too sparse, or OpenFreeMap is unreliable during acceptance, remove the Map choice (the list and the club
page's Directions link remain) without touching anything else.
