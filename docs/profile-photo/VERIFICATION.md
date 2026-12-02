# Profile photos — verification matrix (MatchSlot launch requirement, 2 Dec)

The photo is optional for each player and mandatory for the release. This page maps every point Paul required to the
check that proves it, and says where each check runs. "CI" means it runs on every pull request; "device" means
Paul's phone checklist (R3); "app" means Aux's B3 app batch (after #186).

Suites:
- **DB** `supabase/tests/photo/player_photos.sh` — 113 checks on a scratch database. Now **in CI** (this batch).
  `CONTROL=1` weakens the visibility rule to "any signed-in player": 17 privacy checks then fail (run 2 Dec), so the
  privacy checks really test the rule.
- **RB** `supabase/tests/photo/player_photos_rollback.sh` — 17 checks of the 0101 rollback. Now **in CI**.
- **WEB** `src/app/api/player-photo/playerPhoto.test.ts` — the server's processing and both routes (website cookie and,
  new here, app Bearer). In CI (unit tests).
- **SAF** `src/lib/gameSafety.test.ts` — the website's photo report. In CI.

| Requirement | Proven by | Where |
|---|---|---|
| **Image validation** | Non-image refused (415), and still counted toward the limit; over 4 MB refused before decoding (413); a small file decoding to too many pixels (decompression bomb) refused without decoding, and the limit is not set too low; the table itself refuses non-WebP bytes, over 64 KB (exactly 65,536 bytes accepted, 65,537 not), and sizes outside 32–256 px | WEB; DB P13, P13b, P13d, P13e |
| **Metadata removal** | A JPEG with camera make, owner and GPS position comes out as WebP with no EXIF, and the owner text is absent from the bytes; the same test on the app's Bearer path | WEB "re-encodes…", "an upload is stored for the TOKEN's player…" |
| **Compression** | Every stored photo is a 256 × 256 WebP ≤ 64 KB, including a worst-case noise image; the website shrinks to ≤ 1024 px before upload (sizes tested); the app shrinks the same way (app) | WEB; app |
| **Storage permissions** | One row per player, in the database (no storage bucket). Exact table rights: none for anon, players or the server key; RLS on with no policy; every function SECURITY DEFINER with a fixed search path; only the server writes; players read and remove only through functions; the upload log and the evidence copies are unreadable directly; the version sequence is unusable by any client | DB P2–P2d, P15–P15d, U3, U3b, M3d, M17, M17b |
| **Privacy (who sees it)** | Self; co-players in a non-cancelled game (organiser or accepted) until 30 days after it ended, exact boundary; not a pending requester; not a stranger; not an admin as such; never across a block (both directions); hidden while suspended or closing; the participant list gives versions only for visible photos; "no photo" and "not allowed" are the same uncached 404; served `private, no-cache` with an ETag, so a block or a closure takes effect at the next view | DB P3–P10b, V1–V9; WEB GET tests (cookie and Bearer); control run |
| **Moderation** | A player report (any reason) and an "inappropriate"/"abuse" message or game report keep a copy of the photo; other reasons keep none; a photo moderator (listed admin only) hides it with a reason, logged; reads are logged; the log is append-only; retention 180 days after closing, kept while open or on legal hold, 30 days after release; a moderator cannot act on a report about themselves. **New:** "Report photo" on the game page files a player report ("inappropriate", note starting "Profile photo"), which keeps the copy | DB M1–M17b, R1–R7, H1–H10f; SAF; app (same action) |
| **Replacement** | A replacement gets a higher version; a version is never reused after a removal or a hide; a cached old version is not served (ETag `v<version>`, 304 only on a match); after a hide the player can upload again | DB P13c, P13f, M9; WEB 304 tests |
| **Removal** | The owner removes it (as themselves, never with the server key); a closed account cannot remove as itself | DB P11, P12e, P12f; WEB DELETE (cookie and Bearer) |
| **Account-deletion cleanup** | Closing hides it from everyone at once; the data step deletes the row, including an upload that raced the closure; the upload log goes too; evidence copies stay only with their report and follow its retention; a legal hold keeps it hidden | DB P12–P12i, U4, M8; device: delete an account, a co-player no longer sees the photo |
| **Upload limit** | 10 attempts an hour per player, counted before any decoding, per account, exact under 30 concurrent claims | DB U1–U6; WEB 429 tests (cookie and Bearer) |
| **App access (new)** | The app's token is the only identity on an app request: expired, revoked, forged, malformed, empty or non-Bearer is 401/404 and **never falls back to a cookie**; a malformed header is refused without asking Auth; same limits, refusals and re-encoding; removal and viewing run as the token's player. Negative control: with a cookie fallback the 401 tests fail | WEB "app requests (Authorization: Bearer)" |

## Still to verify when the app batch exists (app + device)
- Picker cancelled: nothing sent. Upload failure: message shown, the old photo kept.
- Avatars only in the game players list, join requests and game chat (a guard test lists the screens).
- Initials when there is no visible photo; the photo disappears after a block, a removal or a hide at the next view.
- "Report photo" in the app files the same report as the website.
- Device: upload from the gallery; a co-player sees it; a stranger does not; block; report → the moderator sees the
  copy; delete the account → gone for the co-player.
