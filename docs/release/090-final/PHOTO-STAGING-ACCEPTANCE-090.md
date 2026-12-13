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

**Stop condition:** any case fails → set `photo_uploads_paused = 'on'` (the pause is immediate; current photos stay)
and report. **Result for Paul:** the table filled in, with screenshots; production is decided on it.
