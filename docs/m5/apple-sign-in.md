# Sign in with Apple: the one current reference (MatchSlot, 3 Dec)

This page is the **authoritative summary** of Sign in with Apple for MatchSlot: what is built, the identifiers, what
must be configured (in order) and the device checks. Detail lives in the documents it points to. Anything about
CourtBook identifiers is in "Superseded" at the end and must not be followed for new configuration.

Nothing here is configured or applied. Every configuration step needs Paul's approval; secrets are entered by Paul only,
directly into the service that needs them.

**Why it is mandatory for the iOS launch (Paul, 2 Dec)**
- App Store Guideline 4.8: the app offers Google sign-in, so it must also offer an equivalent login that limits data to
  name and email, lets people hide their email, and does no tracking. Sign in with Apple meets all three.
- Guideline 5.1.1(v) and Apple TN3194: deleting an account that signs in with Apple must revoke its tokens.

## 1. Identifiers (current)

| What | Production | Staging |
|---|---|---|
| iOS bundle ID = Apple App ID = `APPLE_CLIENT_ID` | `app.matchslot.mobile` (Sign in with Apple, **primary**) | `app.matchslot.mobile.staging` (grouped under the primary) |
| App scheme (auth return, in-app links) | `matchslot://` | `matchslot-staging://` |
| Website | `https://matchslot.app` (not live yet) | `https://staging.matchslot.app` (not live yet; today the stable staging-web Vercel address) |
| Supabase project | live `lgujfbwunokobjxlvpuf` | staging `pwznauyioqykdwodwpvx` |
| Supabase Apple provider, "Client IDs" | `app.matchslot.mobile` (added beside the old value until CourtBook retires) | `app.matchslot.mobile.staging` |
| Sign in with Apple key | one key for the primary App ID: `.p8`, Key ID, Team ID | the same key (grouped App ID) |
| Services ID / web secret | **none** (native only) | none |
| Private-relay email sources | `matchslot.app`, `no-reply@matchslot.app` | same |

## 2. What is built (and its state)

| Part | Where | State |
|---|---|---|
| Native sign-in: `signInWithIdToken`, SHA-256 nonce, HIG button, name stored once, iOS only | app, `mobile/lib/appleAuth.ts`, `app/sign-in.tsx` | merged; works only once the provider is configured |
| Connect Apple from a signed-in session (`linkIdentity`), new-account notice, credential-state check, tests | Aux's **#192** | draft, in review |
| **E1**: deletion started **in the iPhone app** (fresh Apple code → verify → close → revoke) | `src/lib/apple/{revoke,deletion,intent,routeDeps}.ts`, `/api/account/apple-delete{,/intent}`; app `appleDeletion*.ts` | merged, **OFF** (503 until configured; the app's `EXPO_PUBLIC_APPLE_DELETION` unset) |
| **0112**: deletion from **any platform** (website, Android, support). The refresh token is captured at an Apple sign-in or connection on iOS, encrypted (AES-256-GCM, `APPLE_TOKEN_KEY`) and bound to the account's own linked Apple ID; revoked before the sign-in is removed; retried for 72 hours; then deleted | **#202**, merged 3 Dec (`871398c`): migration 0112, `/api/account/apple-token`, `src/lib/apple/{tokenVault,storedTokens,retention}.ts` | merged, **OFF** (no credentials or key); 0112 applied to no shared database |
| App capture of Apple's one-time code after sign-in and connection | Aux's **#204** (stacked on #192); off unless `EXPO_PUBLIC_APPLE_TOKEN_CAPTURE=1` | draft |
| "Stop Using" instruction whenever revocation is unconfirmed (website, Android, iPhone) | website: merged (#202); app: per the contract on #192/#204 | website merged; app draft |
| Retention sweep (72 hours), independent of Apple and of the key | merged (#202), deletion retry run | merged; runs only where the retry schedule runs |
| Forward recovery: pause capture only (`supabase/recovery/0112_pause_capture.sql`) | merged (#202) | not run anywhere |

Design and decisions: `docs/m5/apple-revocation.md` (E1, and § "0112: revocation from every platform"). The 3 Dec design that
introduced stored tokens supersedes E1's decision E1-a ("no long-lived refresh tokens stored"); that document says so.

## 3. Configuration, in order (each step: Paul's GO)

1. **Apple Developer** (project doc "configuration steps outside DNS", A-1 to A-4):
   - App ID `app.matchslot.mobile` (primary) and `app.matchslot.mobile.staging` (grouped);
   - one Sign in with Apple key (`.p8` downloaded once, Key ID, Team ID);
   - email sources, after the email DNS is verified.
2. **Supabase staging:** Apple provider on with client ID `app.matchslot.mobile.staging`; manual linking on;
   `matchslot-staging://auth-callback` in the redirect list.
3. **Reviews and merges:** #192 and #204 (app). #202 (server) is merged (`871398c`).
4. **Database staging:** 0112 through the gated staging workflow (separate approval).
5. **Vercel staging environment** (sensitive variables):
   - `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_CLIENT_ID=app.matchslot.mobile.staging`, `APPLE_SIGNIN_KEY`,
     `DELETION_INTENT_SECRET`;
   - for 0112: `APPLE_TOKEN_KEY` (32 random bytes, base64: `openssl rand -base64 32`) with `APPLE_TOKEN_KEY_ID=k1`.

   Then a redeploy (approval): the routes answer 401 without a session, not 503.
   **The 401 check does not verify `APPLE_CLIENT_ID`:** the route refuses an unsigned request before it reads any Apple
   token. A wrong value (for example the old `app.courtbook.mobile.staging`) still answers 401, then refuses every real
   confirmation as the wrong audience. So Paul also reads the value back in Vercel (it is the public bundle ID, not a
   secret): exactly `app.matchslot.mobile.staging` on staging, `app.matchslot.mobile` on production.
6. **Staging iOS build** (approval), then the device checks (§4).
7. **Production, at the live rollout, each separately approved:** the same with production values
   (`APPLE_CLIENT_ID=app.matchslot.mobile`, a **different** `APPLE_TOKEN_KEY`), manual linking on live, 0112 on live,
   the TestFlight build, then the activation PR (`EXPO_PUBLIC_APPLE_DELETION=1` in the store build).

The release-wide order (migrations, deployments, configuration, activation switches, acceptance gates) is
`docs/release/CONFIGURATION.md`. Click-by-click steps per service remain in the project doc "MatchSlot — configuration
steps outside DNS".

## 4. Device checks (iPhone staging build; disposable Apple IDs)

| # | Check | Expected |
|---|---|---|
| S1 | New account, **Share My Email** | signed in; name stored once; profile email = real address |
| S2 | New account, **Hide My Email** | email = a relay address; the new-account notice once |
| S3 | Close the app fully, reopen | still signed in |
| S4 | Sign out, Apple again, same Apple ID | the same account; Apple does not ask for the name again |
| S5 | Existing email account with the same real email, then Apple (Share My Email) | the same account (automatic linking) |
| S6 | Existing email account → Profile → Connect Apple (Hide My Email ID) | linked; Apple sign-in then opens this account |
| S7 | Connect an Apple ID that already has its own account | refused; nothing merged |
| S8 | iPhone Settings → [your name] → Sign in with Apple → MatchSlot → Stop Using; reopen | signed out with a message |
| S9 | A sign-in code to a relay address (website, Android) | arrives once the sender is registered |
| RV-E1 (a)–(d) | `apple-revocation.md` | deletion in the iPhone app revokes (Apple then shows the first-time consent sheet) |
| RV-0112 1–7 | `apple-revocation.md` § 0112 "Staging device checklist" | capture on sign-in and on connection; wrong Apple ID refused; actual revocation after deleting **from the website and from Android**; Apple unreachable → Stop Using shown, then retried; capture paused; E1 unchanged |

## 5. Superseded (CourtBook): do not follow for new configuration

| Old | Replaced by | Until |
|---|---|---|
| Bundle ID / client ID `app.courtbook.mobile` (Supabase live client ID set 13 Nov) | `app.matchslot.mobile` | kept beside it in Supabase only until the CourtBook apps are retired (R6) |
| Schemes `courtbook://`, `courtbook-staging://` | `matchslot://`, `matchslot-staging://` | kept in Supabase redirect lists until R6 |
| Website `courtbook-three.vercel.app` | `matchslot.app` | page redirect for 12 months after R5 |
| "Remove CourtBook from your Apple ID" wording | "To finish, remove MatchSlot from your Apple ID: Settings → [your name] → Sign in with Apple → MatchSlot → Stop Using." | now |
| E1-a "no long-lived Apple refresh tokens stored" (25 Nov) | stored, encrypted, identity-bound refresh tokens with 72-hour retention (design approved in principle 3 Dec; #202) | now |
| Any instruction naming `APPLE_CLIENT_ID=app.courtbook.mobile*` | the table in §1 | now |
