# Profile photos — native API contract

> **0111 (photo pre-approval, draft):** an upload is PENDING until a photo moderator approves that exact version. See the "Pre-approval" section at the end; everything else below stands.

Stable from #189; changes need a note on #191/#194 first.

Everything a client may do with photos. The database decides who may see what; the server is the only writer.

## Upload or replace — `POST /api/player-photo`
- **Auth:** `Authorization: Bearer <Supabase access token>` (app), or the website's session cookie with a same-origin
  request. A request carrying an Authorization header is judged by the token only and never by a cookie.
- **Body:** `multipart/form-data`, one field `file`. Any other field is ignored: the photo is always the caller's.
- **Accepted:** JPEG, PNG or WebP, judged by the bytes (name and declared type are ignored), at most **4 MB** and
  **40 million pixels**. The whole request may be at most 4 MB + 64 KB; it is measured while it is read, before any
  parsing (a larger declared length is refused unread). Vercel's own function body ceiling is 4.5 MB. The app should send a JPEG with the longer side ≤ 1024 px.
- **Stored:** a new 256 × 256 WebP ≤ 64 KB, EXIF and location removed; an animation keeps its first frame.
- **Limit:** 10 attempts per account per hour, counted before decoding.

| Status | Body | Meaning | App text |
|---|---|---|---|
| 200 | `{ "version": n }` | stored; `n` is new and higher than any earlier version | — |
| 400 | `{ error }` | no `file` field, malformed or non-multipart body, or an interrupted upload | "Choose a photo to upload." |
| 401 | `{ error }` | no or malformed header, or Supabase Auth refuses the token (bad signature, expired, unknown user, or a session Auth no longer accepts) | session ended: sign in again |
| 403 | `{ error }` | account closed or suspended (website only: cross-site request) | the error text as sent |
| 413 | `{ error }` | the file over 4 MB, the request over 4 MB + 64 KB, or too many pixels | "That photo is too large. Please pick a smaller one." |
| 415 | `{ error }` | not a JPEG, PNG or WebP image | "That file is not a photo we can read. Try a JPEG, PNG or WebP." |
| 429 | `{ error }` | more than 10 attempts in the hour | the error text as sent |
| 500 | `{ error }` | server or database problem | try again; keep the old photo |
| 503 | `{ error }` | 0111: new photos paused while moderation is unavailable | the error text as sent; keep the current photo |

**What "refused token" does and does not guarantee.** The server asks Supabase Auth about every token (it does not trust
the token's own claims). A malformed, forged or expired token is always refused. A token whose session was signed out
is refused only if Supabase Auth checks that session when asked; an access token can otherwise stay usable until it
expires (one hour by default). We do not claim instant revocation; staging test S-REVOKE (sign out everywhere, then
reuse the old token) records the actual behaviour. Account state is checked separately on every upload: a closed or
suspended account is refused whatever its token.

## Remove — `DELETE /api/player-photo` (same auth), or the database function `remove_player_photo()`
200 `{ "removed": true }` whether or not a photo existed. Always the caller's own photo.

## Read
- `match_photo_versions(p_match)`: `[{ profile_id, version }]` for the players of that game whose photo the caller may
  see now. No row means show initials.
- `player_photo(p_subject)`: `[{ image (bytea, WebP), version }]` or no row. "No photo" and "not allowed" are the same.
- `my_photo_version()`: the caller's own version or null.
- Website route `GET /api/player-photo/<id>?v=<version>` (cookie or Bearer): `image/webp`, `Cache-Control: private,
  no-cache`, `ETag "v<version>"`, 304 on a matching `If-None-Match`; 404 (never cached) for no photo, not allowed,
  signed out or a malformed id.
- **Cache:** key by `profile_id + version`. A new, removed or hidden photo has a new or no version, so it is never served
  from a stale entry. Re-read versions whenever the game screen is shown.

## Who sees a photo (decided per request, as the caller)
The owner; the organiser and accepted players of a game shared with the owner that is not cancelled, until 30 days
after it ended; never across a block (either direction); never while the owner is suspended or closing; never a
pending requester; admins only as listed photo moderators, through reports.

## Report a photo
`report_content('player', <profile_id>, 'inappropriate', '<note starting "Profile photo">')`. Every player report keeps
a copy of the reported player's photo for the photo moderators (0101). Website: "Profile photo: <note>"; app: "Profile
photo. <note>". Both start with "Profile photo".

## Deletion
Closing an account hides the photo at once; the data step deletes it (an upload that overlapped the closure included).
Moderation copies kept with a report follow the report's retention (180 days after closing; kept while open or on legal
hold; 30 days after a hold is released) and are **not** deleted with the account. That is the one intended exception.

## Pre-approval (0111, draft #198 — revised after review of f73c463; proposed to Aux on #194, frozen once he confirms)
- `POST` → `200 { "version": n, "state": "pending" }`. Nobody but the owner and photo moderators can see a pending
  photo. A server before 0111 answers without `state` (public at once): treat a missing `state` as approved.
- **Owner's state:** `my_photo()` → one row `{ state, approved_version, pending_version, declined_version, declined_at }`:

  | `state` | meaning | show |
  |---|---|---|
  | `pending` | `pending_version` is waiting; `approved_version` (or none) is what others see | the pending image, marked waiting |
  | `declined` | `declined_version` was refused and nothing newer is waiting | the approved photo or initials, with the declined text |
  | `approved` | others in shared games see `approved_version` | the approved photo |
  | `none` | no photo | initials |

  `declined_version`/`declined_at` are null unless `state = 'declined'`. A refusal is cleared by the next upload, an
  approval or a removal. **No row** = the account is suspended or closing: show initials, no controls needed.
  `my_photo_version()` still returns the approved version (compatibility).
- **Owner's pending image:** `GET /api/player-photo/pending` (cookie or Bearer, as the upload) → `image/webp`,
  `Cache-Control: private, no-store`, header `X-Photo-Version`; 404 when none, signed out, or suspended/closing. Or the
  database function `my_pending_photo()` → `{ image, version, uploaded_at }`, caller's own only.
- **Others:** `player_photo`, `match_photo_versions` and `GET /api/player-photo/<id>` return **approved** photos only
  (unchanged calls). During a replacement they keep returning the previous approved photo.
- Removal clears approved, pending and any refusal. Closure hides everything; the data step deletes everything.
- **Owner notices** `photo_approved` / `photo_declined`: fixed sentences, no image, no reason, no moderator.
- **Texts** (shared with the website, `PHOTO_TEXT` in `src/app/profile/ProfilePhoto.tsx`):
  - under the photo: "Optional. New photos are checked by our team first. Only you and the players in your games can see your photo."
  - pending: "Waiting for approval. Other players see your current photo, or your initials, until then."
  - declined: "Your new photo wasn't approved. You can choose another one."
- **Moderators (website only):** `photo_review_queue()`, `photo_review_image(profile, version)`,
  `approve_player_photo(profile, version)`, `decline_player_photo(profile, version, reason)`. Errors:
  `forbidden` (not a moderator, or own photo), `version_required` (null player or version), `stale_version` (not the
  pending version: replaced, removed, decided, or never issued), `account_closed` (suspended or closing),
  `reason_required`. Reason codes: `not_a_portrait`, `inappropriate`, `poor_quality`, `other` (the picture only; no
  identity judgement). Decisions are logged in `photo_decisions` (docs/profile-photo/MODERATION.md).
- **Uploads paused** (forward recovery, docs/profile-photo/RECOVERY.md): `POST` → **503** `{ error }` "New photos are
  paused for now. Your current photo hasn't changed. Please try again later." Show the text as sent; keep the current
  state (approved, pending or none) as it was.
