# Single player profile picture: exact status and the minimal path to activation (13 Dec, Main)

**Nothing is enabled or configured by this document.** Uploads stay paused (`photo_uploads_paused = 'on'`). Keyless
authentication remains a requirement.

## 1. What exists, where

| Part | Where | State |
|---|---|---|
| Storage and visibility (`player_photos`, `can_see_player_photo`, blocking, report evidence copies, admin hide) | 0101 | **staging (0135)**; not live (0093) |
| Pre-approval queue | 0111 | staging; **retired by 0117** (writers raise `retired`) |
| Automatic screening: rules acceptance, removal epoch, screening ticket, daily cap (`take_photo_screening_unit`, 60 parallel callers at cap 25 → exactly 25), `publish_player_photo` as the only writer, reported photos notify admins | 0117 | staging, **uploads paused** |
| Upload route: claim → decode → 640 px JPEG screening copy (EXIF orientation applied, metadata removed) → cap → SafeSearch → publish; 256 px WebP stored | `src/app/api/player-photo/route.ts`, `src/lib/playerPhoto/*` | on int; **federation preferred, API-key fallback still present** |
| Keyless only (no key fallback) | **#312 → successor #360**, open, **not merged** | developed, reviewed, not integrated |
| Billing cut-off (budget → Pub/Sub → unlink), arming from a verified dry run only | **#306 → #364**, open, not merged (scripts and runbook, outside the app) | developed, not deployed |
| App: add, change, remove; avatars in games and chat; report | #194 (merged 4 Dec) + the rules flow (OTA 2) | in the 0.8.0 apps; shows `uploads_paused` today |
| Website: rules agreement, upload, remove | `src/app/profile/ProfilePhoto.tsx` | on staging; paused |
| Google Cloud project, Vision API, budget alerts | configured 7 Dec (alerts only) | **federation provider condition admits all Vercel environments (#360 residual); quotas not lowered; cut-off not deployed** |

## 2. Review of the required properties

| Property | Today |
|---|---|
| File validation | decoded by sharp (`failOn: "error"`, pixel limit); a renamed file is refused whatever its name |
| Size / compression | stored 256 px WebP; screening copy ≤ 640 px JPEG, in memory only |
| Metadata removal | re-encoding drops EXIF/GPS (tested corner by corner against the stored image) |
| Unauthorized access | visibility rule `can_see_player_photo` (co-players, games, blocks); no public bucket listing |
| Inappropriate content | Google SafeSearch (adult, violence, racy) only; **no face detection** (static test forbids it); hate symbols are not covered (`POLICY-COVERAGE.md`): reports plus admin hide |
| Failed screening | fail closed: timeout, 5xx, unreadable answer, no credential → nothing published (503); flagged → 422 without naming the category |
| Replacement and deletion | the last commit wins with a strictly higher version; a removal bumps the epoch, so a late upload cannot restore a removed or hidden photo (45 checks, real two-connection races) |
| Account closure | publication refused while closing; photo and stored file removed by the deletion step |
| Storage clean-up | on removal and closure; orphan clean-up by the worker† |
| Cross-device sync | photo version in the profile; apps refresh on version change† (Aux to confirm) |
| Broken image fallback | initials avatar (website and apps)† |
| Cost protection | application cap per UTC day (500, proposal 200), free trial as hard ceiling; **missing before any paid account: quotas lowered, cut-off armed** |

## 3. Minimal safe path to activation (each step a separate approval)

1. **Merge the keyless correction (#360)** into int: removes the API-key fallback; federation only, fails closed.
2. **Narrow who can mint a Google token** (K2 + K4): provider condition `environment == "production"` on the screening
   deployment, and the same condition on the service-account binding. Paul in Google Cloud, read-only test: a Preview
   token is refused, production is accepted.
3. **Lower the Vision quotas** to the pilot rate (≈ 10 requests/min SafeSearch; the lowest accepted value for every other
   feature). Set the application cap to 200.
4. **Stay on the free trial** for the pilot (a real money ceiling), or deploy the cut-off in dry run, verify, then arm it
   (#364) before upgrading.
5. Staging: switch uploads on **for staging only**; calibration with a set of synthetic images (no real faces needed:
   neutral objects, stock-safe test images); device acceptance (upload, replace, remove, report, hide, closure, two
   phones).
6. Production: needs live at ≥ 0117 (production path) and the same three settings for production.

**Feasibility for 0.9.0:**
- Steps 1–5 are independent of the 0.9.0 backend: no draft changes; 0101/0111/0117 are already applied on staging.
- They need about half a day of Paul's console work plus one device session.
- Production availability depends on the live path (48 steps), so photos can reach pilot users only when 0.9.0
  reaches production anyway.

**Recommendation:** activate on **staging** during 0.9.0 acceptance (steps 1–5) so the feature stops waiting. Turn it on
in production **after** the pilot's first week, once booking and money are proven with the real club. Decision for Paul.

## 4. Club logos and photographs

- Management exists: `/api/club-media` (manager or owner; admin during onboarding only, 0148). sharp decode and
  re-encode, ≤ 15 MB in, ≤ 1 MB out, kinds logo/cover/gallery. No screening (uploaded by the club, not the public).
- Missing: **real content only**. No club has supplied a logo or photographs yet.
- Next action: collect them in the onboarding session (onboarding checklist item 6).
- No development needed for the pilot. Optional later: a crop preview.
