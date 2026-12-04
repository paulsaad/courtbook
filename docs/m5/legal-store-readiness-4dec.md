# Legal and store readiness: a factual assessment (4 Dec)

**No legal decisions are made here, and nothing is submitted.**

**Decided** (not reopened): name **MatchSlot**, tagline **FIND • BOOK • PLAY**, support URL `https://matchslot.app/support`, support email `support@matchslot.app`.

## Requirements: documented, and where we stand

| Requirement | Source (official) | Where we stand | Blocks |
|---|---|---|---|
| In-app account deletion, easy to find, removing data not legally required to keep | Apple App Review 5.1.1(v): https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion | Profile → Delete account (app and website); `/delete-account` web page; deletion pipeline 0086 with worker and retries | — |
| Apps with Sign in with Apple **use the REST API to revoke user tokens** on account deletion | same page; Apple news "Account deletion requirement starts June 30" (https://developer.apple.com/news/?id=12m75xbj); TN3194 | built: 0112 + #202 server + #204 app capture, **all switched off**. With capture off, no token is held, so nothing can be revoked | **iOS store submission**, not staging. Before submitting an iOS build with Sign in with Apple, capture and revocation must be on and accepted (RV-0112 1–7), or the build must not offer Sign in with Apple. **Decision needed (Paul)** |
| No token held (e.g. signed in before capture existed): deletion must still be completed | Apple DTS answer on the developer forum, which links TN3194 (thread 708415) | the pipeline deletes the account whether or not a token exists, and the deletion pages tell the person how to stop Apple sharing | — |
| Google Play: in-app deletion, plus a **web link** to request deletion, declared in Data safety | Google Play Console Help, "account deletion" requirement. Not fetched tonight: verify the wording before R4 | `https://matchslot.app/delete-account` must answer on production (D3). Today it is `courtbook…` | Google submission |
| Privacy label / Data safety must match what is collected | Apple App Privacy; Google Data safety | `store-package.md` + `mobile/app.json` (tested equal). **Changes still needed** below | submission |

## Statements that need Paul's approval (and ⚖ legal, or 💳 provider, confirmation)

1. ⚖ **Operator identity**: company name and postal address. Both are still `Pending` on `/terms` and `/privacy`.
2. ⚖ **Privacy policy, profile photos**: what is collected; that photos are reviewed before others see them; who sees them; retention (R1–R4 in `docs/profile-photo/RETENTION-DECISION.md`). The policy must not claim deletion of the decision log while it is kept indefinitely.
3. ⚖ **Privacy policy, Apple tokens (0112)**: the encrypted refresh token is kept only to revoke access when the account is deleted, at most 72 hours past the data step. Wording P3, before capture is switched on.
4. ⚖💳 **Payment disclosures**: the court is paid to the club; MatchSlot's booking fee is paid online. Name the provider. The fee is not refunded when the player cancels, and is refunded when the club cancels or on MatchSlot's fault (as the app says today). Needs legal review **and** the provider's refund facts (provider questions 12–13). Before G8.
5. ⚖ **Terms**: liability, account suspension, minimum age 18 (built), sports levels described as self-assessed.
6. **Store privacy rows to add or confirm** (Aux's #194 updates `store-package.md` and `app.json` together):
   - Apple: **User Content → Photos or Videos: Yes, linked, App Functionality** (profile photos).
   - Google: **Photos: collected, not shared, can be deleted**.
   - With fee payments on: **Purchases → Purchase History** (already declared). Financial Info only if MatchSlot ever receives payment details (the design keeps them at the provider).
7. **Support**: `support@matchslot.app` receives mail (verified 3 Dec). **Before submission**, the production support page must answer at `https://matchslot.app/support` (D3), and one outgoing reply from `support@matchslot.app` must be verified (C6c).
8. **Reviewer access** (`docs/m5/reviewer-access.md`): a reviewer test account and the steps to see a booking and a game. Rename "CourtBook Review Club" to MatchSlot wording. The account must not be Paul's.

## Facts and assumptions, kept apart
- **Documented by Apple:** deletion in the app; revoke tokens through the REST API; the revoke endpoint is the only programmatic way to invalidate tokens. In a grouped App ID group, the primary app is the authentication source for the group (DTS).
- **Not documented, and so assumed:** whether revoking a staging-issued token also ends the production app's authorization. Treated as **yes**, so tests use dedicated Apple IDs only.
