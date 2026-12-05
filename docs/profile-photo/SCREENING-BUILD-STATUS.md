# Automatic photo screening (#222): what is built, what is not (5 Dec)

**State: draft, not wired, not configured. Photo uploads stay paused.** No call to Google is possible: nothing imports
the screening module (a test enforces this), and there is no key anywhere. The design is
`docs/profile-photo/AUTOMATIC-SCREENING-PROPOSAL.md` (PR #222).

## Built on this branch (provider-independent, all tested without any network call)

| Part | File | What it guarantees | Tests |
|---|---|---|---|
| Decision rule | `src/lib/playerPhoto/screening.ts` `screenDecision` | **Fail closed**: pass only on HTTP 200, parseable JSON, no top-level or per-image `error`, exactly one response, a `safeSearchAnnotation`, and `adult`, `violence`, `racy` each one of the five known values and below threshold (adult ≥ POSSIBLE, violence ≥ LIKELY, racy = VERY_LIKELY refuse). A refusal never names the category | every value per category; each field missing, `UNKNOWN`, unknown string, wrong case, number, null; empty, malformed, null, array and string bodies; zero or two responses; 12 HTTP statuses |
| The call | `screenPhoto` | No key or a short key → `not_configured`, nothing sent. One POST, one image, one feature (`SAFE_SEARCH_DETECTION`), inline bytes only; key in the `x-goog-api-key` header, never the URL; redirects refused; 5-second timeout with the request aborted; never throws, never retries; the outcome carries no image, key or provider text | request shape asserted; timeout, network error, unreadable body, 4xx/5xx |
| Screening copy | `screeningCopy` | The same EXIF orientation and centre square crop as the stored 256 px photo, at most 640 px, never enlarged, re-encoded JPEG (no metadata), in memory only | 6 sizes and an EXIF-rotated image compared with `processPhoto`'s output corner by corner |
| Static guards | `screening.test.ts` | No face, label, text, logo, web or object detection anywhere in `src/`; `vision.googleapis.com` appears in `screening.ts` only; nothing imports the module yet | |
| Daily cost cap | `supabase/drafts/photo_screening_cap.sql` (not a migration) | `take_photo_screening_unit(cap)`: one atomic `INSERT … ON CONFLICT … WHERE used < cap`; service role only; refuses a signed-in caller; cap must be 1–5000 (a wrong value cannot remove it); one row per UTC day with a count, nothing about people | `supabase/tests/photo/screening_cap.sh`: 20 checks, including **60 parallel callers at cap 25 → exactly 25**, with a negative control (read-then-write lets 60 through) |

Mutation check (local): nine deliberate faults in `screening.ts` (threshold off by one, per-image error ignored, 4xx
accepted, unknown value accepted, orientation dropped, wrong crop side, short key accepted, two responses accepted)
each fail at least one test; a harmless change does not.

## Not built yet (each needs the design approved first)

1. **The migration** (number after 0114): the claim ticket with the removal epoch, `publish_player_photo` (server only,
   per-player lock, refusals repeated at publication, `superseded` after any removal), retiring `set_player_photo` and
   `approve_player_photo` (raise `retired`, grants revoked), `profiles.photo_rules_accepted_at`, and the cap above.
   Tests per proposal §10 (concurrent replacements, removal while screening, rules re-checked).
2. **Route wiring** in `POST /api/player-photo`, in this order: claim (refusals, per-account limit, **then the daily
   cap**) → `processPhoto` → `screeningCopy` → `screenPhoto` → `publish_player_photo` only on `pass`. Responses:
   flagged 422 "We couldn't use this photo. Please choose another one."; unreadable, unavailable or not configured 503
   "We couldn't check this photo. Please try again later."; cap reached 503 "Photo uploads are busy today. Please try
   again tomorrow." Nothing is stored on any refusal, and the current photo is untouched.
3. **Monitoring**: fixed-text Sentry messages `photo: screening unavailable` / `photo: screening unreadable` (the
   outcome's `why` code as a tag, no image, no user), and `report: photo reported` (§5.3).
4. **App (Aux)**: immediate result, rules agreement before the first upload, the pending UI removed.
5. **Configuration (Paul, each approved)**: Google Cloud project with only the Vision API, a key restricted to it,
   quotas read and lowered (proposal §5.4), the leaked-key exposure computed from the real quotas and accepted, then
   `PHOTO_SCREENING_KEY` on staging only.
6. **Calibration** at 640 and 256 px on the permitted set, then device acceptance.

## Cost, as built
- Our route: 1 request = 1 image × 1 feature = 1 billable unit; no retry.
- Enforced ceiling with the cap at 500 a day: 15,500 units a month, minus 1,000 free = **$21.75 a month at most**
  ($1.50 per 1,000), whatever the traffic.
- A leaked key is not bound by our cap: only Google's own quotas bound it (proposal §5.4, still to read on the console).
