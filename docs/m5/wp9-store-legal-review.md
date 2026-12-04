# WP9: store and legal review for MatchSlot (3 Dec)

Reviewed: `docs/m5/store-package.md` (23 Nov, CourtBook), `docs/m5/privacy-evidence.md`, the website's `/privacy`,
`/terms` and `/delete-account` pages on integration `871398c`, and the open release PRs (#190 rebrand, #194 profile
photos, #199 M12, #192/#204 Apple). Nothing was submitted, no store record exists, nothing published.

Each finding: what is wrong or stale, the exact change, and whose decision it is. The store package stays the place
where store answers live; this PR only adds a pointer there (the photo rows arrive with #194).

## 1. Product identity (stale: CourtBook)

| # | Where | Today | MatchSlot | Who |
|---|---|---|---|---|
| I1 | App name, both stores | CourtBook | **MatchSlot**, tagline **FIND • BOOK • PLAY** | **decided 3 Dec** (Paul); availability is confirmed when each store record is created (R4) |
| I2 | Bundle / package | `app.courtbook.mobile` | `app.matchslot.mobile` (staging `.staging`) | decided |
| I3 | Privacy, terms, deletion URLs | `https://<domain>/…` | `https://matchslot.app/privacy`, `/terms`, `/delete-account` | decided (live at R5) |
| I4 | Support URL (Apple, required) | open | `https://matchslot.app/support` | **decided 3 Dec**. Before submission it must answer on production: D3 with `matchslot.app` attached; the page exists (`src/app/support/page.tsx`, MatchSlot wording in #190) |
| I5 | Contact email (Google, required) | `courtbook.contact@gmail.com` | `support@matchslot.app` | **decided 3 Dec**. Inbound forwarding verified 3 Dec (the first test landed in Spam: mark it Not spam / add a filter). **Before submission:** an outgoing reply from `support@matchslot.app` is verified (branded replies, configuration C6c); until then replies come from the Gmail |
| I6 | Listing text, reviewer "CourtBook Review Club", iOS location string | CourtBook | MatchSlot wording (the app's strings are changed in #193) | Paul approves the listing |
| I7 | Screenshots, feature graphic | none | from the MatchSlot store builds; Google 512 px icon from the approved Google Play visual | after R3 builds |

## 2. Privacy answers that change with this release

| # | Change | Apple (App Privacy) | Google (Data safety) | Privacy page | Status |
|---|---|---|---|---|---|
| P1 | **Profile photos (#194, 0101/0111)** | User Content → **Photos or Videos: Yes**, linked, App Functionality (the app's privacy manifest in #194 already lists `PhotosorVideos`) | Photos and videos → **Photos: Yes**, optional, App functionality | describes the photo, its size and pre-approval, with a legal marker, from #190 (integration alone does not yet mention pre-approval) | the §2/§3 rows, the app's manifest and its test come with #194 (checked: `privacyManifest.test.ts` expects 13 types there); App Store Connect answers at R4 |
| P2 | **Photo moderation (0111)**: moderators see waiting photos; decisions are logged (`photo_decisions`) | no new type | no new type | add: who reviews, what is kept and for how long (issue #201 is the release blocker for the log's retention) | Legal + #201 |
| P3 | **Apple refresh token (0112)**, once activated | not a data type (a credential), nothing to declare | nothing to declare | **add** (proposed wording, §4) before capture is switched on | Legal |
| P4 | **Fee payments (M12)**, only when activated | Purchases → Purchase History already declared; Financial Info only if MatchSlot receives payment details (the design keeps them at the provider) | Financial info → Purchase history already declared | the terms' "Pending" fee and refund section must be written before activation (gate G8) | Paul + Legal |
| P5 | Native crash ID and Sentry-derived location | declared (unchanged) | declared (unchanged) | unchanged | as before |

## 3. Store policy checks for the new features

- **Apple 4.8 (equivalent login):** Sign in with Apple is built (#192); live once configured. Required for iOS
  submission while Google sign-in is offered.
- **Apple 5.1.1(v) / TN3194 (deletion revokes Apple tokens):** iPhone deletion revokes with a fresh code (E1); deletion
  from the website, Android or support revokes with the stored token (0112, merged, OFF). Both must be **active and
  tested** (RV-E1, RV-0112) before the iOS submission. Unconfirmed revocation shows the approved Stop Using text.
- **Apple 1.2 (user-generated content):** chat, game notes and now **profile photos**. Photos: pre-approval by a
  moderator (filter), reporting a player (`reports` target `player`), blocking a player (`player_blocks`, 0074). Still open from the package:
  the message filter word list (P5) and the response time for reports (P6).
- **Google Play user-generated content policy:** the same controls; the in-app reporting is present.
- **Photos permission:** the app uses the system photo picker with every photos, camera and microphone permission
  off (`expo-image-picker` plugin config in #194; the website's legal test enforces it). No permission declaration in
  either store; the iOS privacy manifest lists the collected type (P1).
- **Payments (M12):** a court booking is a physical service paid at the club, and MatchSlot's fee is for that service:
  not an in-app purchase of digital content, so Apple IAP and Google Play Billing do not apply. **Legal to confirm**
  before fee payments are switched on; review notes must say so.
- **Account deletion URL (Google):** `/delete-account` exists and is public; MatchSlot wording comes with #190.

## 4. Proposed privacy wording (for the lawyer; not published)

**Apple sign-in token (P3), under "Sign-in":**
> If you use Sign in with Apple on iPhone, we also keep, encrypted, a code from Apple that lets us end MatchSlot's
> access to your Apple ID when you delete your account, wherever you delete it. We keep it only while your account
> and your Apple sign-in exist. When you delete your account we use it to tell Apple, then delete it; if Apple cannot
> be reached, we try again for up to 72 hours and then delete it anyway, and we tell you how to remove MatchSlot from
> your Apple ID yourself.

**Photo review (P2), under "Your profile photo":**
> A new photo is checked by a MatchSlot photo moderator before anyone else can see it. We keep a record of each
> decision (approved or declined, when, and by which moderator) for [period: to be decided] to handle complaints.

## 5. Actions

| Action | Who | Blocks |
|---|---|---|
| Before store submission: the production support page answers at `https://matchslot.app/support`; one outgoing reply from `support@matchslot.app` received with SPF/DKIM/DMARC pass | Paul (C6c) / Main (D3) | R4 submission |
| P2 retention period and #201 | Paul + Legal | publishing photos to players (release blocker #201) |
| P3 wording on `/privacy` | Legal, then Main | switching on 0112 capture |
| P4 fee and refund terms | Paul + Legal | switching on fee payments |
| Store package rewrite to MatchSlot (identity rows I1–I7; I1, I4 and I5 decided) | Main | R4 |
| P5/P6 from the package (filter list, report response time) | Paul | iOS submission |
