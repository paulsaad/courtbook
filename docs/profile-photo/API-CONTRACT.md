# Profile photo API contract after #222 (for Aux's redesigned native photo screen)

Uploads stay **disabled** until Paul authorizes them. This contract applies once migration **0117** and the route ship
(database first; see `SCREENING-BUILD-STATUS.md`, deployment order). While uploads are paused, every upload answers
`uploads_paused`, from the old route and the new one alike.

## Calls

| Step | Call | Answer |
|---|---|---|
| Has the player accepted the rules? | `rpc("photo_rules_accepted")` | `true` / `false` |
| Accept the rules (once; the time is kept) | `rpc("accept_photo_rules")` | timestamp |
| Current photo | `rpc("my_photo")` (unchanged) | `state`: `approved` or `none` (no `pending` or `declined` any more), `approved_version` |
| Upload or replace | `POST /api/player-photo`, multipart `file`, Bearer token (unchanged) | see below |
| Remove | `DELETE /api/player-photo` (unchanged) | `{ removed: true }` |
| Show a photo | `GET /api/player-photo/<id>?v=<version>` (unchanged) | image |

## Upload answers
Every refusal is `{ error, code }`. Show `error` as it is: it never names the rule a photo broke. Branch on `code`,
never on the text.

| HTTP | `code` | Meaning | App behaviour |
|---|---|---|---|
| 200 | — | `{ version, state: "approved" }`: screened and published | show the new photo at once (`v=version`) |
| 503 | `uploads_paused` | **intentionally paused** by MatchSlot (today's state) | keep the current photo; no retry button; say uploads are paused |
| 503 | `screening_unavailable` | **temporary** screening failure (provider down, timeout, unreadable answer, no key) | keep the current photo; offer "Try again later" |
| 503 | `screening_capacity` | **daily capacity** reached | keep the current photo; "try again tomorrow" |
| 422 | `photo_rejected` | the photo **did not pass** screening | keep the current photo; offer to choose another |
| 409 | `superseded` | the photo was **removed or hidden while this one was checked**; nothing published | show no photo (re-read `my_photo`) |
| 403 | `rules_not_accepted` | the rules were not accepted | show the rules; after "I agree" (`accept_photo_rules`), retry |
| 429 | `too_many_uploads` | 10 attempts an hour | keep the current photo |
| 403 | `account_closed` / `suspended` | account state | as today |
| 413 / 415 / 400 | — (unchanged) | size or format | as today |

**Rules acceptance is a separate call, not part of the upload.** Before the first upload, call `rpc("photo_rules_accepted")`. If it answers `false`:
1. show the rules;
2. on "I agree", call `rpc("accept_photo_rules")`;
3. then upload.

The server checks again, at the claim and at publication, so a client cannot skip the rules.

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
