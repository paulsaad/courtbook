# Automatic photo screening (#222): what is built, what is not (5 Dec; migration 0117)

> **18 Dec — keyless only. Do not create an API key or a service-account key.** Screening authenticates only through
> Workload Identity Federation (Vercel OIDC → Google STS → one service account). The website reads exactly four non-secret
> settings (`GCP_PROJECT_NUMBER`, `GCP_WORKLOAD_IDENTITY_POOL_ID`, `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID`,
> `GCP_SERVICE_ACCOUNT_EMAIL`) and no key of any kind (`src/lib/playerPhoto/googleAuth.ts`). Activation steps:
> `docs/release/092/RELEASE-REGISTER-092.md` §6. Any text below that mentions a key is history, kept for the record.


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

## Built on 5 Dec (evening), still a draft: nothing applied, uploads still disabled
| Part | Where | Evidence |
|---|---|---|
| **Database** (draft, not a migration): rules acceptance; removal epoch; `claim_photo_screening` ticket; daily cap; `publish_player_photo` as the only publication; the pre-approval writers retired; reported photos notify admins | `supabase/drafts/photo_screening.sql` (replaces the cap-only draft) | `supabase/tests/photo/screening_publish.sh` **45 checks**: removal, admin hide and account closing during screening all refuse the late publication (`superseded` / `account_closed`), and the player ends with no photo; the same in both orders of a real two-connection race; 20 parallel publications → one photo, highest version; rules and pause re-checked at publication; retired functions uncallable by any role; per-account limit kept. Seven SQL mutants each caught. `screening_cap.sh` 20 checks on the merged draft |
| **Upload route**: claim → decode → screening copy → daily cap → SafeSearch → publish with the ticket | `src/app/api/player-photo/route.ts` | route tests: the full call order, fail-closed paths (timeout, 5xx, unreadable, no key) → 503 and nothing published, flagged → 422, cap reached → provider not called, removed during the check → 409; the provider receives the 640 px JPEG copy, never the upload. Four route mutants each caught |
| **Monitoring**: fixed-text Sentry messages `photo: screening unavailable`, `photo: screening unreadable`, `photo: daily screening cap reached` (a code tag only) | `src/lib/monitoring.ts` | route tests assert the key and code |
| **Website rules agreement**: shown before the first upload, recorded on the server, also shown when the server answers 403 | `src/app/profile/ProfilePhoto.tsx` | 5 component tests |
| **Policy coverage** (what SafeSearch can and cannot detect; options for hate symbols) | `POLICY-COVERAGE.md` | |
| **API contract for Aux** (native photo screen) | `API-CONTRACT.md` | |

## Not built yet
1. **App (Aux):** the rules screen, the immediate result, removal of the waiting UI, per `API-CONTRACT.md`.
2. **Admin pages:** hide "Photos to review" (it will be empty), link `photo_reported` notices to Reports.
3. **Configuration (Paul, each approved):** Google Cloud project with only the Vision API, keyless federation (no key), quotas read and lowered, then the four `GCP_*` values on staging only.
4. **Migration numbering and release:** the draft becomes a numbered migration; the route and the migration ship together (the route calls functions only the migration creates). Then calibration and device acceptance.

## Cost, as built
- Our route: 1 request = 1 image × 1 feature = 1 billable unit; no retry.
- Enforced ceiling with the cap at 500 a day: 15,500 units a month, minus 1,000 free = **$21.75 a month at most**
  ($1.50 per 1,000), whatever the traffic.
- There is no key to leak. Code that could obtain a federated token (only courtbook-staging Preview deployments) is bound by Google's quotas and the budget, not by our cap.

## Deployment order (shortest safe sequence; each step approved)
1. **0117 on staging** (`staging-db` apply 0117). The preflight requires uploads **paused**; the postcheck confirms they still are. From then on, the old website route answers "paused" (`set_player_photo` answers `uploads_paused`), so nothing breaks before the website release.
2. **Website with the new route** (the integrated candidate). Uploads still answer `uploads_paused`.
3. **App OTA with the new photo sheet** (Aux, per `API-CONTRACT.md`).
4. **Configuration (Paul):** the Google Cloud project, keyless federation (no key), quotas read and lowered, then the four `GCP_*` values on staging only.
5. **Calibration** on staging: switch uploads on for the test only, run the permitted and refused sets, record the results, switch them off again.
6. **Staging acceptance**, then Paul switches uploads on.

**Recovery: forward only.**
- Switch uploads off with `supabase/recovery/0111_pause_photo_uploads.sql`.
- Approved photos stay; nothing is lost.
- There is no undo of 0117: it would bring back pre-approval.
