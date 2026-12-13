# Club logos and the map: reconciliation (WS9; Main, 13 Dec)

**Correction:** on 13 Dec I listed "an Android Maps key" as Paul's to-do and said the app shows no club logos. Both were
out of date. Aux's P11 (#462) uses **MapLibre with OpenFreeMap** (no key, no Google billing) and shows club logos on the
Courts list, map cards, club page and staff club picker, with an initials fallback. No key or billing account is needed.

## Logos: website vs app
| Place | App (P11) | Website today | Action |
|---|---|---|---|
| Courts list / discovery | logo | none | add in the A+ website work (functional commit, existing `club_media` read) |
| Club page | logo | none | same |
| Staff club picker | logo | none | same |
| Staff upload page | — | yes | unchanged |
Fallback on both: monogram/initials. No duplicate implementation: the website reads the same public `club_media` logo.

## Map (app only; the website has List + a Directions link)
| Limitation | State |
|---|---|
| Lebanese street detail | OpenStreetMap detail is uneven in North Lebanon; phone row MAP-9 decides |
| Tile-service availability | OpenFreeMap has no SLA; any failure (style, tiles, after success, offline) falls back to the List with a message (Aux H1–H7) |
| Attribution | "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap", always visible, each a link; MapLibre (i) kept |
| Privacy | approximate location only, optional; fine location blocked; OpenFreeMap's notice referenced on the privacy page (L-MAP1 open for legal) |
| Offline | List shown; a fresh map mounts on reconnect |
| Missing club coordinates | club stays in the List, omitted from the map; Directions hidden without a point |
| List fallback | always available; filters shared |

**Booking never depends on the map:** booking, availability and Directions import nothing from the map
(`mapIndependence.test.tsx`); availability is re-checked by the server at booking. No new provider is proposed.
