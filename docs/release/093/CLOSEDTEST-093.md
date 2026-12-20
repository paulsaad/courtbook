# MatchSlot closed test 093 — build readiness (Android Play closed test, iOS TestFlight)

> **SUPERSEDED 20 Dec 2026** for current instructions by READINESS-094.md §12–§15 (build sequence and verification). Kept as history; see INDEX-094.md.

Aux, 19 Dec. Branch `aux/093-closedtest`. **Nothing built, uploaded or submitted.** Extends `docs/release/091/STORE-091.md`, which stays
valid (store answers, reviewer notes, screenshot list, tester onboarding) except where this file says otherwise.

## 1. Contents
- `aux/091-closedtest` 0a0b1bfb (camera for "Take a photo", `closedtest` feature scope, push off on the `closedtest` channel,
  iOS TestFlight path, privacy page with camera and notifications 0f21f634, store docs).
- **+ c64bcc30** (the verified candidate: 0158 tick HMAC token, 0159 without pgcrypto, backup fix) — merge 28f11c2f.
- **+ Paul's approved photo UX** `aux/093-photo-ux` 0aeffc7c — merge c3eb7c72. With the camera, the first-photo sheet shows the two
  lines, **Add photo** (library) and **Take a photo**; either tap records the rules agreement first (one code path, `choose()`).
- R12 adds only the stage record; merge it here when the s12 update is published (no app change).

## 2. Evidence (c3eb7c72)
- Typecheck clean; Jest 4255 passed, 67 skipped (local-database and device suites), 0 failed.
- CI: Mobile checks 50411754996 (checks incl. `check-native-config.sh` both apps, layout, stage-compat, localdb), Website 50411754960,
  Workflow 50411754995 — all success.
- Native config (CI): camera permission only (Android `CAMERA`, iOS camera string); photo library, media read, microphone, contacts
  blocked; staging/live isolation holds.
- Lockfile identical to the candidate: no new native dependency beyond what the closed-test branch already had.

## 3. Identity, signing, isolation (unchanged, re-checked on this branch)
| | Android | iOS |
|---|---|---|
| Identifier | `app.matchslot.mobile` | `app.matchslot.mobile` |
| Version / runtime | 0.9.0 / 0.9.0 (policy appVersion) | same |
| Build number | remote, auto-increment (above every upload) | same |
| Channel | `closedtest` (staging updates never reach it) | same |
| Database | staging only (`lib/variant.ts`, refuses live) | same |
| Push | off by the channel gate (`lib/push/switch.ts`) | same |
| Signing | live upload key (Play App Signing) | live App Store distribution cert/profile (credential check as pilot) |
| Deep links | `matchslot://` incl. `auth-callback` (I3 on staging auth) | same + Universal Links unchanged |

## 4. Build instructions (Paul; each a separate GO)
**Before any build:** P1 (photos in closed test) and P5 (privacy text, legal) approved; I1–I3 confirmed on staging auth (STORE-091 §3).

1. GitHub → Actions → **Mobile build** → Run workflow, from `aux/093-closedtest`:
   app `closedtest`, platform `android`, **checks_only ✔** → free: runs every check, starts no cloud build. Expect green.
2. Same with platform `ios`, checks_only ✔. Expect green (needs valid App Store credentials, as pilot).
3. Only after Paul's build GO: the same runs **without** checks_only (paid EAS builds). Approve `eas` in "Review deployments".
4. Upload: Android AAB → Play Console → Testing → Closed testing → the track, release name `CLOSED TEST staging - do not promote`.
   iOS → TestFlight only (What to Test: "Test version on test data; do not submit for review"). Never "Submit for review".

## 5. What only Paul (or counsel) can do
- P1 approve photos in the closed test; P5 approve the privacy page (counsel).
- Play Console: App content answers (STORE-091 §2.2), Data safety (§5.2), tester Google Group, closed track.
- Apple: App ID with Sign in with Apple + Push, app record "MatchSlot: Book Courts & Play", TestFlight Test Information, App Privacy.
- Staging reviewer account password (Supabase → Authentication; never in chat or repo), entered in both consoles.
- Screenshots: genuine captures after the s12 update (STORE-091 §6 list), with Paul's own or consented photos.

## 6. What Main provides
- Reviewer account roles and demo data on staging (STORE-091 §2.3: demo club owner, approved coach with a client and a lesson today,
  linked client of another demo coach).
- I1–I3 reading of staging auth (Apple client IDs incl. `app.matchslot.mobile`, Apple revocation, `matchslot://auth-callback`).
- Privacy page final text (P5) on the website.
