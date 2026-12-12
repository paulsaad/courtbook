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

## 5. Not verified here (device rows)

| Row | Phone | Check |
|---|---|---|
| MAP-9 | both | Lebanon detail: streets and labels around 3 pilot clubs (Tripoli, Batroun, Jbeil). Record "usable" or "too sparse" |
| MAP-10 | both | Credits line visible under the map; (i) opens the attribution |
| MAP-11 | A17 | Cold start of Courts → Map on mobile data: first tiles in under 5 s, or the list after 15 s |

MAP-1 to MAP-8 still apply. MAP-6 (A17 without a key) no longer exists: there is no key.

## 6. Recommendation

The free map meets every cost condition. The open questions are availability (no SLA) and Lebanese street detail;
neither can corrupt a booking, because the list stays one tap away and every failure falls back to it.

**Recommendation:** keep the free map in the 0.9.0 candidate (p5), behind the device rows above. If MAP-9 finds the
pilot areas too sparse, or OpenFreeMap is unreliable during acceptance, remove the Map choice (the list and the club
page's Directions link remain) without touching anything else.
