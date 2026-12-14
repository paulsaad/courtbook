# Single profile photo: staging acceptance (0.9.0 scope, uploads off until authorized) — Main, 13 Dec

Paul (13 Dec): the single player photo is in 0.9.0; uploads stay disabled; production activation is decided **from the
results below**, not automatically after the pilot's first week. Nothing here is run or switched on by this document.

## While uploads are off (0.9.0 as shipped)
- Website: Profile shows the initials and **"Profile photos are not available yet."**; no upload button
  (`NEXT_PUBLIC_PHOTO_UPLOADS` unset). App: the same words (asked of Aux on #462).
- Everyone is shown as initials; an existing photo (none exist today) could still be removed.

## Authorization steps before staging acceptance (each separate; Paul)
1. Google Cloud (read-only check first): token minting narrowed to the production screening deployment; Vision quotas at
   the pilot rate; stay on the free trial (the money ceiling). `PROFILE-PHOTO-ACTIVATION-090.md` §3 steps 2–4.
2. Staging database: `photo_uploads_paused = 'off'` (one setting, through the staging workflow).
3. Staging website: `NEXT_PUBLIC_PHOTO_UPLOADS=on` on `courtbook-staging` only, then a staging deployment.
4. Staging app: Aux's flag for the staging build only.

## Acceptance (staging; two phones and the website; synthetic test images only, no real faces needed)
| # | Case | Pass |
|---|---|---|
| P1 | First upload: rules shown once, agree, a neutral photo | published within the screening time; initials replaced on website and app |
| P2 | Replace with another photo | the newer photo everywhere; the old one gone (refresh on both phones) |
| P3 | Remove | initials everywhere; a late upload started before the removal does not bring it back |
| P4 | Wrong files: a renamed text file, an SVG, a 6 MB image, a huge-pixel image | refused with a plain message; nothing changes |
| P5 | A flagged image (SafeSearch test image) | refused with the neutral message; nothing published, nothing reported |
| P6 | Visibility: a stranger, a co-player, a blocked player | the co-player sees it; the stranger and the blocked player see initials |
| P7 | Report a photo from a game | admins notified; moderator hide removes it everywhere |
| P8 | Account suspended / closing | publication refused; closure removes the photo and the stored file |
| P9 | Screening down (the credential removed for the test) | 503 "unchanged"; the current photo stays |
| P10 | Daily cap reached (cap set to 1 for the test) | "busy", the provider is not called |
| P11 | Missing or failed image load | initials, no broken image |
| P12 | Two phones, same account | both show the same version after a refresh |
| P13 | Two uploads at the same moment from two phones, same account (WS13, 14 Dec) | exactly one becomes the photo; the other is "replaced" or refused; no second pending row left behind (`my_pending_photo` empty after both finish) |
| P14 | Another account tries to replace or remove this player's photo (API call with its own session) | refused; the photo is unchanged (the functions act only on the caller's own row) |
| P15 | Screening slower than the route's limit (provider delayed for the test) | the upload ends as "try again later"; nothing published; a retry works |
| P16 | Upload limit per account (repeat uploads quickly) | after the limit, a plain "too many attempts" message; earlier photo unchanged |
| P17 | A photo with GPS and camera data (EXIF) | the published WebP carries none of it (download it from the website and inspect: no EXIF block) |

**Stop condition:** any case fails → set `photo_uploads_paused = 'on'` (the pause is immediate; current photos stay)
and report. **Result for Paul:** the table filled in, with screenshots; production is decided on it.


## Why the extra cases (WS13 review, 14 Dec)

The code already holds every safeguard; the extra cases prove each one on staging, with real screening.

| Area | Safeguard (in the code) | Proven locally by | Staging case |
|---|---|---|---|
| Ownership | the functions act only on the caller's own row; no storage bucket (the image is a database row, ≤ 64 KB WebP) | photo suites (`test_photos.py`, `photo/`) | P14 |
| File type / misleading MIME / malformed | format read from the bytes (JPEG, PNG, WebP only), `failOn: "error"` | `api/player-photo/playerPhoto.test.ts` | P4 |
| Size and resource exhaustion | body capped before parsing (`readCapped`, under Vercel's 4.5 MB); `limitInputPixels` 40 MP; output ≤ 64 KB | route tests | P4 |
| Metadata | re-encoding carries no metadata (EXIF and GPS removed); orientation applied first | `api/player-photo/playerPhoto.test.ts` | P17 |
| Screening failure or timeout | nothing is published unless screening approves; the current photo stays | route tests | P9, P15 |
| Rate and daily caps | per-account limit and daily screening cap, checked before the provider is called | `0117` tests | P10, P16 |
| Concurrent replacement | one pending ticket per account | photo suites | P13 |
| Account closure | photo and pending row removed | `0117` closure tests | P8 |
| No credential in a bundle | keyless (Workload Identity Federation from the Vercel OIDC token); the client bundle scanned 14 Dec: no key, private key or secret | WS13 bundle scan | — |

## Production activation checklist (after staging P1–P17 pass; each line is Paul's step)

1. Staging table filled in, with screenshots, all **pass**.
2. Production screening configured exactly like staging (keyless workload identity; no key file anywhere).
3. Production daily cap set (start low: 200/day) and the per-account limit unchanged.
4. Admin moderation page checked on production with the admin account (`/admin/photos`: empty queue).
5. Website `NEXT_PUBLIC_PHOTO_UPLOADS=on` and app `EXPO_PUBLIC_PHOTO_UPLOADS` approved in `release/requirements.json` (Aux); **then** `photo_uploads_paused = 'off'` last.
6. First real upload by Paul's own account; check P1 and P11 on both phones.
7. **Rollback at any time:** `photo_uploads_paused = 'on'` (immediate; current photos stay), then the two switches off.
