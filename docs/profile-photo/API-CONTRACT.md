# Profile photo API contract after #222 (for Aux's redesigned native photo screen)

Uploads stay **disabled** until Paul authorizes them. This contract applies once the screening migration and the route
change ship together.

## Calls

| Step | Call | Answer |
|---|---|---|
| Has the player accepted the rules? | `rpc("photo_rules_accepted")` | `true` / `false` |
| Accept the rules (once; the time is kept) | `rpc("accept_photo_rules")` | timestamp |
| Current photo | `rpc("my_photo")` (unchanged) | `state`: `approved` or `none` (no `pending` or `declined` any more), `approved_version` |
| Upload or replace | `POST /api/player-photo`, multipart `file`, Bearer token (unchanged) | see below |
| Remove | `DELETE /api/player-photo` (unchanged) | `{ removed: true }` |
| Show a photo | `GET /api/player-photo/<id>?v=<version>` (unchanged) | image |

## Upload answers (show the `error` text as it is; it never names the rule a photo broke)

| HTTP | `error` / body | App behaviour |
|---|---|---|
| 200 | `{ version, state: "approved" }` | show the new photo at once (`v=version`) |
| 403 | `Please accept the photo rules first.` | show the rules, then retry after "I agree" |
| 422 | `We couldn't use this photo. Please choose another one.` | keep the current photo; offer to choose another |
| 503 | `We couldn't check this photo. Please try again later. Your current photo hasn't changed.` | keep the current photo; retry later (screening unavailable: fail closed) |
| 503 | `Photo uploads are busy today. Please try again tomorrow. Your current photo hasn't changed.` | daily cap reached |
| 503 | `New photos are paused for now. …` | uploads paused (unchanged) |
| 409 | `Your photo was removed while this one was being checked. Please upload it again.` | the player (or an admin) removed the photo during the check; show no photo |
| 429 | limit text (unchanged) | 10 attempts an hour |
| 413 / 415 / 400 | unchanged | |
| 403 | closed or suspended account (unchanged) | |

## Rules text (identical on web and app; `PHOTO_RULES` in `src/app/profile/ProfilePhoto.tsx`)
- **Title:** Photo rules
- **Allowed:** "Your profile photo can be almost anything: you, your sport, your team's logo, a pet, a landscape, a car or a cartoon. Normal sportswear and swimwear are fine."
- **Not allowed:** "Not allowed: nudity or sexually explicit material, graphic violence, hateful content or symbols, and political propaganda or political party symbols."
- **About checks:** "Photos are checked automatically, but the check can't catch everything. Other players can report a photo, and we remove photos that break these rules."
- **Buttons:** "I agree" / "Not now".
- Under the photo: "Optional. New photos are checked automatically. Only you and the players in your games can see your photo." (`PHOTO_TEXT.about`)

Wording is pending Paul's and counsel's review.

## Removed with #222
- the waiting state (`/api/player-photo/pending`; `pending_version` is always null);
- the "not approved" message (`declined_version` is always null);
- the `photo_approved` and `photo_declined` notices: no new ones; old ones still open Profile.
- New admin notice kind: `photo_reported` (admins only; opens Reports on the website).
