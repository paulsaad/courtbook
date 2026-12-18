# Next native build (0.9.1 closed test / TestFlight): website and backend readiness

Main, 18 Dec. Complements Aux's `docs/release/091/STORE-091.md` (branch `aux/091-closedtest`). Nothing configured.
Legal wording is prepared for review, **not approved**.

## Sign-in on staging for the live bundle (Aux's I1–I3)
The closed-test build is the **live** identity (`app.matchslot.mobile`, scheme `matchslot`) on the **staging** database.

| # | What | Read first (no change) | Change needed (its own GO) |
|---|---|---|---|
| I1 | Sign in with Apple accepts the live bundle | Supabase staging → Authentication → Sign In / Providers → **Apple** → Client IDs | the list holds `app.matchslot.mobile.staging,app.matchslot.mobile` (add the live one). Native Apple sign-in checks the identity token's audience against this list |
| I2 | Apple token revocation at account deletion | Vercel courtbook-staging → `APPLE_CLIENT_ID` (one value: the staging bundle) | The website checks one Apple client ID (`src/lib/apple/revoke.ts`), and its Apple-confirmed deletion closes nothing unless the Apple step succeeds (`src/lib/apple/deletion.ts`). So an Apple sign-in made in the closed-test app cannot use the Apple-confirmed path on staging (`wrong_audience`). **Open (Aux to confirm on #517):** does the app then offer the ordinary deletion for that account? If yes → record as a known gap of the closed test, no change. If no → a staging configuration decision before the iOS build. Production uses `APPLE_CLIENT_ID=app.matchslot.mobile` on the live site, so the App Store release is unaffected |
| I3 | Google sign-in returns to the app | Supabase staging → Authentication → **URL Configuration → Redirect URLs** | add `matchslot://auth-callback` beside `matchslot-staging://auth-callback`. Same entry serves Android and iOS. The Google OAuth client is unchanged (Google returns to Supabase, then Supabase to the app) |

## Reviewer access (Play "App access", Apple "Sign-In Information")
- One staging account for reviewers, created by Paul like the acceptance accounts (`ACCEPTANCE-092.md`): Supabase
  staging → Authentication → Add user → an address Paul controls (e.g. `review@matchslot.app`), a 24+ character
  password from the password manager, Auto confirm. **The password goes only into the two store forms' credential
  fields**: never chat, issues or the repository. Change it after each review.
- Roles, all made through the product (no SQL): owner of the hidden test club (as `+ms-other` in #509's plan), an
  approved coach with two offerings, one client and a lesson today (as section A–B of the acceptance campaign), and a
  linked client of the acceptance coach with a group lesson and an open chat. Profile photo: an illustration.
- Instructions text: STORE-091 §2.3 (unchanged).

## Privacy page and store URLs (decision for Paul)
- Google Play and Apple read **`https://matchslot.app/privacy`** and **`/delete-account`**: the **production**
  website. The revised text (coaching, automatic photo screening, notifications, camera) exists on staging only:
  W12 (609c9dda) for the OTA, plus the camera and notifications lines on `next/092-native-legal` (`0f21f634`).
- Before the closed-test upload, the production website must serve the approved privacy text. That is a production
  release (separate GO), or, as a stopgap, the store forms point to `https://staging.matchslot.app/privacy` (public,
  `noindex`). Recommendation: production legal-pages release after Paul's and counsel's approval.

## Data-handling disclosures (prepared; for review)
- Website privacy page: coaching data, lesson chat, photo screening and visibility (609c9dda); camera and
  notifications (`next/092-native-legal`).
- Apple App Privacy / Google Data safety: STORE-091 §5.1–5.2 (Aux), plus **Device ID linked = Yes** for the push
  installation identifier (Aux's manifest change), App functionality, not used for tracking.

## Readiness
| | Status | Blocking items |
|---|---|---|
| Android closed testing | **NOT READY** | Paul P1 (photos in closed test), P5 (privacy text approval); I3; production privacy page (or stopgap); reviewer account; the build itself (after the OTA release) |
| iOS TestFlight | **NOT READY** | all of the above, plus I1; I2 decision; App Store Connect: App ID with Sign in with Apple and Push, app record, TestFlight test information (STORE-091 §3) |
