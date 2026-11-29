# What Paul does personally in Apple and Google (29 Nov)

These are the steps only the account holder can take. Credential values (the .p8 key, passwords, codes) go only into
your password manager and the place each step names. Never into chat, email or a file in the repository.

Decided 29 Nov: individual Apple account; personal Google Play account; Lebanon only; 18+ kept.

## Apple Developer (developer.apple.com → Account)

1. **Check the app's identifier.**
   - Go to Certificates, Identifiers & Profiles → Identifiers.
   - `app.courtbook.mobile` should be listed (EAS registered it for the iOS preview build). Open it and check that
     **Sign in with Apple** is ticked.
   - If either is missing, tell Claude; don't create a second one.
2. **Create the Sign in with Apple key.** E1, #124, needs it.
   - Keys → **+**.
   - Name: `CourtBook Sign in with Apple`.
   - Tick **Sign in with Apple** → Configure → primary App ID `app.courtbook.mobile` → Save → Continue → Register.
   - **Download the .p8 file.** Apple offers it only once. Put it in your password manager.
   - Note the **Key ID** (on the key's page) and your **Team ID** (Membership details). These two are not secret.
   - Nothing is configured anywhere yet. Entering them in Vercel is a later step, with its own approval.

## App Store Connect (appstoreconnect.apple.com)

3. **Business.**
   - Check that the Free Apps agreement is active. It comes with the membership. The paid agreement, tax and banking
     are not needed while CourtBook is free.
   - If asked for EU trader status: CourtBook is not distributed in the EU.
4. **Reserve the app.** Do this after the name is final (L18).
   - Apps → **+** → New App.
   - Platform: iOS. Name: the app name. Primary language: English.
   - Bundle ID: `app.courtbook.mobile`. SKU: `courtbook-ios`. User access: Full Access.
5. **Optional, recommended:** an API key for EAS, so builds and uploads need no Apple password in a terminal.
   - Users and Access → Integrations → App Store Connect API → Team Keys → **+**.
   - Name: `EAS`. Access: App Manager.
   - Download the .p8 (also offered only once) into your password manager.
6. **Before submitting for review: Apple account deletion must pass first (release blocker).** Sign in with Apple
   token revocation (#124) is off until its checks in `docs/m5/apple-revocation.md` ("Production activation") pass,
   including the end-to-end test with a disposable Apple ID (RV-E1). Do not submit before then.
   **At submission time,** fill in the record from `docs/m5/store-package.md`:
   - App Information: category Sports, plus the age rating questionnaire, then 18+.
   - Pricing and Availability: Free, **Lebanon only**.
   - App Privacy (§2).
   - App Review Information: contact details and the reviewer account (`docs/m5/reviewer-access.md`).
   - TestFlight: an internal group, plus an external group for the pilot (beta description, feedback email).

## Google Play Console (play.google.com/console)

7. **Create the developer account.** **Done 29 Nov:** personal account registered and the fee paid. Identity and
   device verification may still be pending: check Play Console → Home for a verification task and finish it; app
   creation and testing wait for it.
   - Choose **Yourself** (personal) and pay the $25 fee.
   - Give your legal name and address, and complete identity verification (ID document), plus email and phone
     verification. If asked, also confirm a physical Android device with the Play Console app (your Galaxy A17).
   - The developer name you choose is shown publicly on the listing.
8. **Create the app** (after the name is final).
   - Home → Create app.
   - App name. Default language English. App (not game). Free. Accept the declarations.
   - The package `app.courtbook.mobile` is fixed by the first upload.
9. **Testers: at least 12 people with Android phones and a Google account.**
   - Their emails go into Test and release → Closed testing → the track → Testers (an email list).
   - After the first release is uploaded (#127's manual upload), share the opt-in link.
   - The 14 days count from when **12 or more** are opted in. Keep them opted in until you apply.
10. **App content** (all from `docs/m5/store-package.md`):
    - privacy policy URL;
    - ads: No;
    - app access: the reviewer account and notes;
    - content rating (IARC questionnaire);
    - target audience: 18 and over only;
    - Data safety (§3);
    - account deletion URL;
    - government app: No; financial features: none; health: none.
11. **After 14 days with 12+ testers opted in:** Dashboard → **Apply for production**. Then create a production
    release (countries: Lebanon only).

## Outside the stores, before the first store build

12. **Vercel:** keep the `courtbook` Ignored Build Step rule `[no-deploy]` on before any merge into `main`. The pilot
    (Play) and store builds run only from `main` (G1/G2; #127).
13. **Supabase (live), read-only checks, then the reviewer account:** `docs/m5/reviewer-access.md` steps 1–3.
