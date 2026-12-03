# Sign in with Apple: launch audit and remaining steps (2 Dec)

> **Identifiers (3 Dec):** MatchSlot — production `app.matchslot.mobile`, staging `app.matchslot.mobile.staging`, schemes `matchslot` / `matchslot-staging`. The single authoritative configuration checklist is the project doc "MatchSlot — configuration steps outside DNS"; this page keeps the audit and the device checks.

> **Status (3 Dec):**
> - The native work is in Aux's **#192** (head `e0e917c`, CI green, under review). It covers Connect Apple (A1), the new-account notice (A2), the credential-state check (A3), and tests (A4, 47 Apple tests, with controls). It also has two fixes from Aux's overnight pass: a late credential answer for one account can no longer sign out another, and a link with no answer re-reads the server instead of saying "not connected".
> - Server-side revocation (E1) is built and **off** (503 until configured). It revokes only for deletions started on iOS, with a fresh Apple code.
> - **Review finding (3 Dec):** deletion started on the website or Android cannot revoke today, and an admin alert alone is not an acceptable user-facing fallback. The proposed cross-platform design (stored, encrypted, identity-bound refresh token; manual "Stop Using" instruction whenever revocation is unconfirmed) is in the project doc "designs for review: photo pre-approval and Apple revocation" (3 Dec). Not implemented; no Apple credential configured.


**Mandatory for the iOS launch (Paul, 2 Dec).**

**Why it is mandatory:**
- **Guideline 4.8:** the app offers Google sign-in, so it must also offer an equivalent login that limits data to name
  and email, lets people hide their email, and does no tracking. Sign in with Apple meets all three.
- **Guideline 5.1.1(v) and TN3194:** deleting an account that signs in with Apple must revoke its tokens.

## Status

| Area | Status |
|---|---|
| Native sign-in (`mobile/lib/appleAuth.ts`, `app/sign-in.tsx`) | **Built.** `expo-apple-authentication`, SHA-256 nonce, `signInWithIdToken`; HIG button (CONTINUE, BLACK); iOS only; the name is written once, only if missing; no email or name asked again |
| Supabase Apple provider | **Live: on** (read 2 Dec; client ID expected `app.courtbook.mobile`, set 13 Nov; at the production cutover `app.matchslot.mobile` is **added** beside it and the old one removed only after the CourtBook apps are retired). **Staging: off.** Native only, so no Services ID, key or secret rotation in Supabase |
| Session persistence and sign-out | **Built.** Supabase session in SecureStore; sign-out `local`; Apple has no session to end. Apple credential-state check on launch: **proposed (#187, A3)** |
| New accounts and linking | **Gap.** Automatic linking works only when Apple shares the same real email. With Hide My Email, a separate account is created. **#187:** A1 (Profile → Connect Apple, `linkIdentity` with an ID token; needs manual linking on) and A2 (a notice on a new Apple account) |
| Private relay email | **Configuration gap.** Mail to `@privaterelay.appleid.com` / `@private.icloud.com` is delivered only from senders registered with Apple and authenticated by SPF/DKIM. That covers sign-in codes (needed for an Apple user on the website or Android) and notices |
| Deletion with revocation (E1) | **Built, OFF, not configured:** `apple-revocation.md`. **Blocks App Store submission** until RV-E1 passes |
| Tests | Server E1: 191/191. App: deletion and off-guard tests. **Missing:** `appleAuth.ts` unit tests, linking, notice and credential state (#187, A4) |

## Remaining, in order

1. **Paul, Apple Developer:**
   - Sign in with Apple on `app.matchslot.mobile` (primary) and on `app.matchslot.mobile.staging` (grouped with the
     primary);
   - the Sign in with Apple key (`.p8`, Key ID, Team ID);
   - Email Sources for the private relay.
2. **Paul, Supabase staging:** the Apple provider on, client ID `app.matchslot.mobile.staging`; manual linking on.
3. **Aux:** #187 (A1–A4), reviewed; no build.
4. **Paul, Vercel `courtbook-staging`:** `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_CLIENT_ID=app.matchslot.mobile.staging`,
   `APPLE_SIGNIN_KEY`, `DELETION_INTENT_SECRET`. Then Main redeploys with approval and checks the route answers 401,
   not 503.
5. **Approval:** a staging iOS build. Then **physical-device checks** on an iPhone with disposable Apple IDs: S1–S9
   below and RV-E1 (a)–(d).
6. **Production, separate approvals, at the live rollout:**
   - Vercel production settings with `APPLE_CLIENT_ID=app.matchslot.mobile`;
   - manual linking on live;
   - the production client ID confirmed;
   - the TestFlight build;
   - RV-E1 step 5;
   - the activation PR (`EXPO_PUBLIC_APPLE_DELETION=1` for the store build, guard removed).

## Physical-device checks (iPhone, staging build)

| # | Check | Expected |
|---|---|---|
| S1 | New account, **Share My Email** | signed in; name stored once; no name or email asked again; profile email = real address |
| S2 | New account, **Hide My Email** | signed in; email = a relay address; the A2 notice appears once |
| S3 | Close the app fully, reopen | still signed in |
| S4 | Sign out, then Apple again with the same Apple ID | the **same** account (no duplicate); Apple does not ask for the name again |
| S5 | An existing email-code account with the same real email, then Apple (Share My Email) | the **same** account (automatic linking) |
| S6 | An existing email account, then Profile → Connect Apple (Hide My Email ID) | linked; afterwards Apple sign-in opens this account |
| S7 | Connect an Apple ID that already has its own account | refused with the A1 message; nothing merged |
| S8 | iPhone Settings → Apple ID → Sign in with Apple → MatchSlot → Stop Using; reopen the app | signed out with a message (A3) |
| S9 | A sign-in code to a relay address (website, Android) | arrives through the relay, once the sender is registered |
| RV-E1 (a)–(d) | `apple-revocation.md` | as specified there; after (a), Apple sign-in again shows the first-time consent sheet (revoked) |
