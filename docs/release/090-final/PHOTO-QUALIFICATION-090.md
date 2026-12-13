# Single player profile photo: qualification and recommendation (WS8; Main, 13 Dec)

**Nothing enabled.** Uploads stay paused (`photo_uploads_paused = 'on'`); no Google Cloud change. One photo per player
(no gallery), on the existing architecture (0101, 0111 retired by 0117, 0117; `src/app/api/player-photo/*`,
`src/lib/playerPhoto/*`). Full status and activation steps: `docs/release/PROFILE-PHOTO-ACTIVATION-090.md` (#459).

**Change in club/090-c9:** #360 merged (`1213761f`): screening authenticates to Google only through Workload Identity
Federation; the API-key fallback is gone (fails closed). Unit tests 193/193 on the photo routes and libraries.

| Requirement | How | Evidence (local, 13 Dec) |
|---|---|---|
| Storage authorization | photos stored as bytes in the database (`player_photos`), served only by `/api/player-photo/[id]`, which asks the database **as the viewer**; no public bucket | route tests "serves … asking the database as the viewer", "not visible: uncached 404"; player_photos.sh |
| Ownership | the upload is always the caller's (token's player for the app, never the cookie's or a form field) | route tests "a form field naming another player is ignored", "stored for the TOKEN's player" |
| Unauthorized upload / replacement | signed-in only; cross-site refused before anything; removal runs as the player, never the service key | route tests (Origin, signed out, removal) |
| File type and size | decoded by sharp, judged by bytes not name; SVG refused before rendering; 4 MB body cap (413 before parsing); pixel limit | 10 route tests |
| Malformed uploads | malformed multipart → 400, nothing counted; renamed non-image → 415 | route tests |
| Replacement and deletion | last commit wins with a strictly higher version; removal bumps the epoch so a late upload cannot restore a removed or hidden photo | photo_races.sh 66/66, photo_preapproval.sh 122/122 |
| Moderation and abuse | automatic SafeSearch screening, fail closed (timeout, 5xx, no credential → nothing published); reports with evidence copies; admin hide; daily cap | route tests (screening), screening_cap.sh 20/20; CI screening_publish |
| Suspension and closure | publication refused while closing; photo and file removed by the deletion step | player_photos.sh; route tests |
| Initials fallback / failed load | initials avatar on website and app; a missing or failing image falls back | `Avatar.tsx`; Aux's avatar tests |
| Protected storage access | moderator copies only to photo moderators, never cached; every refusal the same uncached 404 | route tests |

DB suites run here: player_photos.sh 113 checks, no failure; player_photos_rollback.sh 17; photo_races.sh 66/66;
photo_preapproval.sh 122/122; screening_cap.sh 20/20. screening_publish.sh needs the core test database
(`courtbook_test` from run.sh); it runs in CI's database-regression, green on #464 `b1e7ddf9`.

**Known limits (accepted earlier, not regressions):** no hate-symbol detection (reports + admin hide); no face detection
by design; a cost cut-off is not armed (free trial is the ceiling).

**Recommendation.** The code is safe enough for the pilot. Ship it in 0.9.0 **with uploads paused**. Turn uploads on for
**staging** during device acceptance once Paul does the three console steps (narrow token minting to production, lower
the Vision quotas, stay on the free trial); turn them on for **production** after the pilot's first week. Each step is a
separate authorization.
