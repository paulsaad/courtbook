# CourtBook — store readiness (30 Nov 2026, updated after review): Paul's checklist, submission material, signing

**Base:** integration `2a02bf44` (0.5.0, with #124, #125, #127 and #135).

**How this was done:** read-only. No account, credential, build, upload or setting was created or changed.

**Where the detail lives:**
- `store-package.md`: the store answers;
- `reviewer-access.md`: reviewer access;
- `apple-revocation.md`: RV-E1;
- `docs/ops/android-pilot-build.md`: the Android pilot build;
- `docs/legal/lawyer-handover.md`: the legal readiness notes (facts, corrections, open legal questions).

## 1. Paul's checklist

**Costs already paid:** Apple Developer Program (annual, renews yearly) and Google Play ($25, once). Nothing below costs money except the domain (B1).

**⚠ marks** a step that is permanent or hard to undo.

### A. Now: no domain, legal text or build needed

**Session A1 — Apple, about 30 minutes, on a computer**

| # | Where | What you do | Notes |
|---|---|---|---|
| A1.1 | developer.apple.com/account → **Membership details** | Note the **Team ID** and the renewal date | Needed for Sign in with Apple. Put the renewal in your calendar: an expired membership removes the app from sale |
| A1.2 | App Store Connect → **Business** (older name: Agreements, Tax, and Banking) | Check the **Free Apps** agreement shows *Active*; accept any pending agreement | Free; no tax or bank details are needed for a free app |
| A1.3 | developer.apple.com/account → **Certificates, IDs & Profiles → Identifiers** | Open `app.courtbook.mobile` and `app.courtbook.mobile.staging`: **Sign in with Apple** must be ticked on both. Change nothing else | Reversible |
| A1.4 | App Store Connect → **Business → Agreements → Compliance → Digital Services Act** | **Trader status: outstanding.** Answer by your informed, truthful self-assessment of whether you act for business purposes (notes P8), using Apple's explanation on that page. Apple asks every developer, even one who does not distribute in the EU | Apple publishes a trader's verified contact details on EU product pages. Same decision as Play's A2.2 |
| — | (not now) | **The Sign in with Apple private key is not created in this session.** It belongs to the separately approved Apple revocation configuration sequence (`apple-revocation.md`, "Production activation", step 1), with its own GO | Avoids an unused credential, and the key's one-time download, before it is needed |

**Session A2 — Google Play, about 20 minutes plus waiting**

| # | Where | What you do | Notes |
|---|---|---|---|
| A2.1 ✅ | Play Console → **Home** | **Identity verification: done 30 Nov 2026** | — |
| A2.2 | Play Console → **Home** → task **"Declare trader status"** | Answer whether you act as a **trader** (for business purposes) or **not a trader**, as Google's form asks. **Outstanding.** Answer by your informed, truthful self-assessment (notes P8), using Google's explanation in the form; a lawyer or a company is not automatically required | Under the EU Digital Services Act, a trader's contact details are shown to users in the EU. Read Google's form text for exactly what is published and how the answer can be changed **before** answering; secondary sources disagree, so this checklist does not state it |
| A2.3 | Play Console → **Home** → task **"Verify access to an Android device"** → *View details* → scan the QR code with the **Play Console mobile app** on an Android phone (the A17 is fine), signed in as the account owner → **Verify** | — | Takes about a minute; required before the app can be made available |
| A2.4 | Play Console → **Home** → task **"Verify your contact phone number"** | Enter the code Google sends to the phone number on the account | — |
| A2.5 | Play Console → **Settings → Developer account → Account details** | Check the legal name and country | For a personal account these appear on Google Play |
| A2.6 | Outside Play | Collect **12 or more testers**: people with an Android phone and a Google account (the email address of that account) who will stay opted in for 14 days | Recruiting is the slow part; start now |

**Session A3 — other preparation (no dashboard)**

| # | What | Notes |
|---|---|---|
| A3.1 | Go through the legal readiness notes (`docs/legal/lawyer-handover.md`): settle the decisions P1–P9 and the open questions in §4, by your own assessment or a **targeted consultation** where you choose | Accurate final privacy and terms pages are the critical path for both stores; a full legal engagement is not automatically required |
| A3.2 | Trader status for both stores (A1.4, A2.2) | An informed, truthful self-assessment (notes P8) |
| A3.3 | Create a dedicated reviewer mailbox, e.g. a new Gmail used only for store review | Replaces `review@<domain>` if the domain is late. Never use your personal address |
| A3.4 | Decide the sign-in email sender (project doc "production sign-in email", D1/D2) | Gmail's daily limit applies at launch |
| A3.5 | **iOS signing: choose how App Store credentials get created** (§4) | One guided session, after the GO for the first iOS build |

### B. Needs the final name, the domain or the approved legal text

| # | Where | What you enter | ⚠ / cost |
|---|---|---|---|
| B1 | A registrar | The domain | About €10 a year |
| B2 ⚠ | App Store Connect → **Apps → + → New App** | Platform iOS. **Name:** the final name. **Primary language:** English (U.S.) unless Q11 says otherwise. **Bundle ID:** `app.courtbook.mobile`. **SKU:** `courtbook-ios`. **User access:** full | **The SKU can never be changed.** The bundle ID is fixed once a build is uploaded. The name can be edited until you submit for review |
| B3 | The app → **App Information** | Subtitle, category Sports (secondary Lifestyle), content rights "no third-party content", **age rating** questionnaire then a higher minimum age of **18+** (`store-package.md` §4) | Reversible before submission |
| B4 | The app → **App Privacy** | The answers in `store-package.md` §2, and the **privacy policy URL** `https://<domain>/privacy` | Published with the app |
| B5 | The app → **Pricing and Availability** | Free; availability **Lebanon only** | — |
| B6 ⚠ | Play Console → **All apps → Create app** | App name; default language; **App** (not game); **Free**; accept the declarations | ⚠ **A free app can't later be made paid.** The package name `app.courtbook.mobile` becomes permanent when the app is created and the first bundle is uploaded |
| B7 | The app → **Policy and programs → App content** | Privacy policy URL; ads: **No**; app access (§2.4 below); content rating (IARC); target audience **18 and over**; Data safety (`store-package.md` §3); **account deletion URL** `https://<domain>/delete-account`; government app, financial features, health, news: **No** | Required before testing can be published |
| B8 | **Grow users → Store presence → Store settings** and **Main store listing** | Category Sports; contact email; the texts in §2; 512 px icon; 1024 × 500 feature graphic | Graphics come after the logo |
| B9 | Both stores | Support URL `https://<domain>` (or a support page) and contact email | Apple requires a support URL |

### C. Needs a signed build (each build needs its own GO)

| # | Where | What happens | ⚠ |
|---|---|---|---|
| C1 | GitHub → Actions → **Build the app**: app `pilot`, platform `ios`, from `main` | An App Store build. The credentials check refuses it until App Store signing credentials exist (§4) | — |
| C2 | App Store Connect → the app → **TestFlight** | The build appears after processing. Add **Test information**: beta description, feedback email, review notes, the reviewer sign-in. Internal testers need no review. The first external group goes to **Beta App Review** | — |
| C3 | GitHub → **Build the app**: `pilot` / `android`, from `main` | An `.aab` | — |
| C4 ⚠ | Play Console → **Test and release → Testing → Closed testing → Create track** | **Upload the first .aab by hand.** Keep **Play App Signing** (Google holds the app key; the EAS keystore becomes the upload key). Add testers by email list, share the opt-in link, then publish to the track | Play App Signing can't be turned off once used |
| C5 | Closed testing, for 14 days | At least 12 testers stay opted in for 14 continuous days; collect their feedback | — |
| C6 | Play Console → **Dashboard → Apply for production** | Answer the questions about the test; Google reviews the application; then release to production (Lebanon) | — |
| C7 | Real builds | Screenshots: iPhone 1179 × 2556 or 1206 × 2622; Android 2–8 phone shots (`store-package.md` §7). Only screens the app really has | — |
| C8 | App Store Connect → the version → **Add for Review** | Only after RV-E1 has passed and Apple revocation is switched on (`apple-revocation.md`) | Plan for one rejection round |

## 2. Store submission material: checked against the code (30 Nov)

### 2.1 Status
| Item | Status | Evidence / what's missing |
|---|---|---|
| Apple App Privacy (`store-package.md` §2) | **Complete for 0.5.0** | No new data in the app since 24 Nov. Photos and coaches are website-only. The location row stays until the Sentry change is applied and verified |
| Google Data safety (§3) | **Complete for 0.5.0** | Same. "Shared: no" is a legal point to settle (§3 note) |
| Permissions (§5) | **Complete** | Verified with a local prebuild on 29 Nov: Android INTERNET, coarse location, VIBRATE; iOS one when-in-use location text; no push, camera, photos, contacts or tracking |
| Age rating (§4) | **Complete (drafted)** | Paul enters it in B3 and B7 |
| Account deletion | **Complete in the app and on the web** | Profile → Delete my account; `/delete-account`. Apple revocation is built but **off**; it must be switched on before App Store submission (RV-E1) |
| Reviewer access | **Built (#125)** | "Sign in with a password" on the sign-in screen. **Missing:** the reviewer account on live and the review club (V1 approved: published only during review windows; Main's production work) |
| Listing texts | **Final-ready drafts in §2.2** | The name, the sports and the URLs are marked |
| Screenshots | **Blocked** | They need the final build and branding |
| Icon and graphics | **Blocked** | They need the logo |
| Legal URLs | **Blocked** | They need the domain and the accurate final pages (#126 and #128 stay deferred) |
| Moderation | **Partly done** | Process approved; the 106-term list is approved as a candidate, **not loaded** (needs a GO) |
| Payments | **Model A (pay at the desk) is built** | It supports testing, store review, closed testing and controlled pilot preparation; no in-app purchases (Apple 3.1.3(e)). **It does not by itself authorise the public commercial launch**: that is the agreed Model B, with the $1 CourtBook fee and real payments, not built (notes §2a, Q14). A public listing before Model B would need Paul's explicit decision |

### 2.2 Listing texts: final-ready drafts
`[NAME]` = the final name. `[SPORTS]` = only the sports of clubs that are live at submission.

- **Apple subtitle (30):** `Book courts. Find players.`
- **Google short description (80):** `Book sports courts at your club in Lebanon and find players for your next game.`
- **Apple promotional text (170):** `Book a court at your club in a few taps, see what's free, and find players at your level. Free to use; you pay the club as usual.`
- **Apple keywords (100):** `[SPORTS],court,booking,club,game,players,Lebanon` (fill to 100 characters with live sports and towns)
- **Description (both stores):**

> [NAME] makes it easy to book a court and get a game together in Lebanon.
>
> BOOK A COURT
> See which courts are free at your club, pick a time and book in a few taps. You pay the club at the desk, as usual.
> Your bookings are in one place, and you can cancel in the app before your booking starts.
>
> FIND A GAME
> Post a game for your sport and level, or ask to join one. The organiser accepts players, and everyone in the game
> can chat to sort out the details.
>
> FIND YOUR CLUB
> Browse clubs by area, or use Near me to see the closest ones. Your location stays on your phone. Save your favourite
> clubs. Each club page shows opening hours, courts, prices, directions and how to contact the club.
>
> SAFE BY DESIGN
> [NAME] is for adults (18+). Community rules apply to every chat. Report a message, a game or a player, or block
> anyone. Our team reviews reports.
>
> YOUR DATA
> No ads and no tracking. You can delete your account at any time from your profile.

**Not in the description, on purpose:**
- coaches and profile photos: website only;
- online payment: not live;
- any sport or town without a live club.

### 2.3 Copyright and seller
- `© 2026 [Paul's full name]`: Paul operates CourtBook personally (decided 30 Nov).
- Both stores show Paul's legal name as the developer, which matches the operating model.

### 2.4 App Review notes / Play "App access" (reviewer)
> Tap "Sign in with a password" on the first screen and use the credentials in the sign-in fields of this form. The
> account is a player at a test club, "[NAME] Review Club (test)". To book: Courts → [NAME] Review Club → choose a free
> time → Book (payment is made at the club; there are no in-app purchases). To try games: Home → Find a game → the open
> game → chat. Account deletion: Profile → Delete my account (also at https://[domain]/delete-account). Reporting and
> blocking: a game's player list or a chat message → Report / Block. Near me is optional and asks for approximate
> location while in use; an area can be chosen instead. The account has already confirmed it is 18 or over.

The password is entered only in the stores' credential fields (24+ characters, from the password manager) and is rotated after each review.

## 3. What is verified, blocked or unverified
| Item | State |
|---|---|
| App code for 0.5.0 store builds: test tools hidden in pilot/production, preview route redirects, EAS switch guards, Apple off, reviewer sign-in, same-account deletion checks | **Verified** (merged #124, #125, #127; CI green on `2a02bf44`) |
| Android target 36, `.aab`, permissions, 16 KB support | Target, bundle format and permissions **verified statically** (prebuild 29 Nov). 16 KB page support **unverified** until Play checks the real bundle |
| iOS SDK: Xcode ≥ 26 | **Unverified until a build.** EAS's default `sdk-58` image uses Xcode 27.1 RC; check that App Store Connect accepts it, or pin a release Xcode |
| Live database and website rolled forward | **Blocked:** Main's production work |
| EAS `production` environment (live database URL and key) | **Unverified:** no EAS access here. The build checks refuse a wrong or missing database before building |
| Android signing key for `app.courtbook.mobile` in EAS | **Unverified** (expected from earlier live builds); the credentials check confirms it before the build |
| iOS App Store signing credentials | **Missing** (only test-phone credentials were made by the preview build); the credentials check refuses the iOS pilot build until they exist |

## 4. Signing and account permissions needed before the first TestFlight and Play test builds
| Need | Who | How | Notes |
|---|---|---|---|
| Expo account owner and `EXPO_TOKEN` in the GitHub environment `eas-live` | exists | — | Builds run only from `main`, with Paul's approval |
| **Android upload key** for `app.courtbook.mobile` in EAS | exists (unverified) | — | Play App Signing generates the app-signing key at the first upload (C4) |
| **iOS App Store distribution certificate and provisioning profile** for `app.courtbook.mobile` (with Sign in with Apple) | **Paul, guided** | **Option 1 (recommended):** on a computer with Node, run `npx eas-cli credentials -p ios` from the `mobile/` folder. Sign in with your Apple ID (two-factor) when asked; choose production / App Store; let EAS create the certificate and profile. **Option 2:** App Store Connect → Users and Access → **Integrations → App Store Connect API → Team Keys → +** (Admin access). Download the .p8 once, then add it under Expo → Credentials | Account holder rights are needed (Paul is the account holder). Option 2's key file also downloads only once. Either option needs **its own GO**: it creates signing credentials |
| App Store Connect app record | Paul | B2 | Needed before a TestFlight upload |
| Uploading to TestFlight | Paul | Transporter (Mac) or `eas submit`, with the same Apple sign-in or API key | Each upload needs a GO |
| Uploading the first Android release | Paul | By hand in Play Console (C4) | Required by Google for a new app |

## 5. The one thing to do first
**Finish the two remaining Play verifications (A2.3 device, A2.4 phone) and the Apple checks (A1.1–A1.3): about 30 minutes, nothing to decide.** Then work through the legal readiness notes (A3.1), because accurate final pages are the longest path to both stores. Trader status (A1.4, A2.2) follows your self-assessment.
