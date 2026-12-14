# Map and logos, Beirut time, disaster recovery (WS14, WS16, WS18, Main, 14 Dec)

## WS14: map and club logos

**Ownership.** The interactive map is the app's (Aux: MapLibre + OpenFreeMap tiles; List/Map switch, sport filter, Near me, list fallback). The website has **no map** and none was added: that would need a product decision. This section checks the backend and website contracts the map relies on.

| Check | Contract | Result |
|---|---|---|
| Valid coordinates | `clubs_lat_check` 33–35 and `clubs_lng_check` 35–37: a box around Lebanon. Lebanon itself spans about 33.05–34.69 N, 35.10–36.62 E, so every valid point fits | enforced by the database |
| Missing coordinates | allowed (`null`); the app shows such a club in the list only; booking never needs the map | by design |
| Half a coordinate (lat without lng) | `clubs_map_point_pair` (lat and lng both null or both set) | **Nit:** the constraint is `NOT VALID`, so new and changed rows are checked but old rows were never validated. A read-only check on staging/live before go-live (`select count(*) from clubs where (lat is null) <> (lng is null)`) should return 0. Validating the constraint is a migration: not proposed for 0.9.0 |
| Duplicate locations | allowed (two clubs on one site are possible); the map shows two pins | accepted |
| Retired and hidden clubs | the map reads `clubs` (id, lat, lng), and the table policy is `club_readable_by_me(id, is_demo) and fixture_retired_at is null`. That is the same visibility as `club_discovery` (published, not retired; staff and admin see their own). Retired-club suite: 24 checks with controls (c9) | consistent |
| Club-logo authorization | logos are `club_media` kind `logo`, public read (`club-media: public read`); client writes refused by **restrictive** storage policies (insert, update, delete); uploads only through `/api/club-media` (server, rank-checked) | enforced |
| Missing or broken logos | website `ClubLogo`: initials on tint when there is no logo or the image fails. **Tonight:** club **photos** that fail to load also fall back (`ClubPhoto`, see WS3) | fixed for photos |
| Long club names | website: wrap or line-clamp, no overflow at 320–1920 px and 130–200 % text (WS3 audit, long Arabic and English names) | pass |
| Sport filters | `club_discovery(p_sport)` and `club_day_summary(p_sport)` are the same server filters for list and map | consistent |
| List vs map availability | both read the same server functions; the map adds no availability logic | consistent |

**Map data quality (Tripoli, Al Mina, Batroun, Byblos).**
- OpenFreeMap serves OpenStreetMap data.
- Main could not query OSM from this workspace: the network allowlist refused the Overpass request. Main therefore makes **no claim** about street detail here.
- The honest check is physical: during the A17 sitting, Paul zooms on each pilot club's pin and confirms the street and the entrance are recognisable.
- If a club's pin is wrong, the club's coordinates are corrected in its settings (data, not code).

**Tile service.**
- OpenFreeMap's public instance is free, with no API key and no request limit. Commercial use is allowed.
- **It has no SLA or support** (its own FAQ and terms: "as-is", no warranties).
- Attribution to OpenStreetMap is required on the map. Aux's map shows it.
- **Booking never depends on tiles:** the list stays the default path and works without them. This is Aux's list fallback, with tests `courtsMap` and `clubMap` on p12.

## WS16: Lebanon dates, times and business rules

**Already proven, reused (each with its controls):**
- clock matrix: 18 instants including the API path;
- `money_window_time.sh`: 60 instants around midnight, month and year ends;
- the DST fix for Beirut (last Sunday of March / October);
- `cancel_cause.sh`: cut-off snapshot;
- `hours_races.sh`;
- `overview_hours.sh`.

The server is the only authority: every booking, cancellation, cut-off and report decision uses `now()` and `Asia/Beirut` inside the database. A browser clock affects display only.

**New tonight:**

| Item | Result |
|---|---|
| Browser in another time zone (Tokyo, New York, UTC) showing a Beirut club | see the report (WS16 run) |
| Midnight in tests | `club090/test.sh` straddled Beirut midnight (Aux saw M7, M7c and M12e fail at 23:5x). Fixed: the day is fixed once; a run waits past midnight. Test defect only |
| Six-hour cut-off at exactly 6 h | at an at-desk club the cut-off changes only the wording. The player may cancel until the start, and nothing is paid, so nothing moves: WS5 B4. The refund boundary for paid bookings is proven in `races/booking_races.mjs` #13 (exactly 6 h: no refund; 1 s more: refund) |
| Start = now | the player cannot cancel (`booking_started`): WS5 B4 |

## WS18: local disaster-recovery rehearsal

`supabase/tests/ops/dr_faults_ws18.sh`: 13 of 13. It runs alongside the existing `restore_rehearsal_090.sh` (good path with an independent verification) and `club090/migration_interrupt.sh` (each of the 14 real files killed before COMMIT).

| Scenario | What happens | Recoverable? |
|---|---|---|
| Application database lost | restored from the encrypted backup: same counts, every booking row identical, same schema fingerprint, every policy and SECURITY DEFINER function present, no orphaned rows | **yes** |
| Interrupted migration | the transaction rolls back; the database is exactly as before; a re-run succeeds (`migration_interrupt.sh`) | **yes** |
| Corrupted backup | gpg's integrity check refuses it; nothing restored | use the previous day's backup |
| Missing backup | the procedure stops before touching anything | use the previous one |
| Wrong decryption key | gpg refuses; nothing restored | find the right key: **without it, no backup can be read** |
| Partial backup (plain SQL cut at a line) | **restores with no error at all.** Only the recorded checksum and the count comparison catch it. Both are already in `db-backup.yml` and are **mandatory** in the restore procedure | yes, if the checks are run |
| Missing storage objects | `club_media` rows survive; the **files** are not in a database backup. The website shows initials and the photo fallback | **no** from the DB backup: club photos re-uploaded by the club |
| App/database version mismatch | website and app at 0.9.0 against a 0135 database: stage-compat lists exactly what is missing (62 relations/functions) and **0 regressions**. The 0.8.0 apps against 0.9.0 work (Aux's compatibility runs) | by design: never restore a newer website onto an older database without the matching migrations |

**What a database restore does and does not bring back:**
- **Restored (in the dump):** tables, functions, policies, grants. That includes auth users and password hashes (the auth schema is in `supabase db dump --data-only`).
- **Not restored:**
  - storage files (club photos and logos);
  - Supabase project settings: auth providers, SMTP, redirect URLs;
  - Vercel environment variables;
  - Expo push credentials;
  - Sentry.

  Each is re-entered by Paul from his records. **Sessions:** users sign in again after a restore to a new project.

**Estimates (assumptions stated; local proof only, not a production promise).**
- **RPO** (data that can be lost):
  - **Live:** up to the last verified daily backup, so **≤ 24 h**. Supabase's own point-in-time recovery (on its paid plan) is the first line and can be much less.
  - **Staging:** the same, with one approval a day.
- **RTO** (time to working service on a **new** Supabase project), about **2–4 hours**:
  - create the project and settings: 30–60 min;
  - download and decrypt: 5 min;
  - restore: under 5 min at pilot size (1.7 MB compressed test database; the local restore took seconds);
  - verify (counts, fingerprint): 10 min;
  - point Vercel at the new project and redeploy: 15 min;
  - re-enter the auth, SMTP and push settings: 30–60 min;
  - check one booking end to end: 15 min.

  This assumes Paul has the B2 or GitHub backup, the decryption key and his settings notes at hand.
- Local recovery proves the **procedure and its checks**, not production recovery. The first real proof is the monthly restore on Paul's computer (B2 R9).
