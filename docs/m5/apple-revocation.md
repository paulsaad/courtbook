# E1: Sign in with Apple token revocation on account deletion

> **Current reference: `docs/m5/apple-sign-in.md`** (MatchSlot identifiers, what is built, configuration order, device
> checks). This page keeps E1's design and history. Older text below that names CourtBook (identifiers, wording) is
> superseded; see apple-sign-in.md § 5. Revocation for deletions from the website, Android or support (stored,
> encrypted tokens, migration 0112) is in #202 and adds its own section here.

Status (2 Dec): **built, wired, OFF, not configured.**
- **Server:** `src/lib/apple/{revoke,deletion,intent,routeDeps}.ts`. The routes are `POST /api/account/apple-delete/intent`
  and `POST /api/account/apple-delete`. They answer 503 `not_configured` until `APPLE_*` and `DELETION_INTENT_SECRET` are
  set. The deletion pipeline's older-app hook is wired through `serviceDeps()`, and alerts go through `report()`
  (`appleRevokeFailed`, `appleRevocationSkipped`).
- **App:** `mobile/lib/appleDeletion.ts`, `appleDeletionNative.ts` and `components/DeleteAccount.tsx`. OFF unless
  `EXPO_PUBLIC_APPLE_DELETION=1`; `appleDeletionOff.test.ts` guards that.
- **Tests:** server suites 191/191 (`src/lib/apple`, `src/app/api/account`, `src/lib/deletion`, 2 Dec).
- **Remaining:** configuration and real-device verification only, as in "Production activation" below. The
  whole Sign in with Apple launch audit and Paul's checklist are in `docs/m5/apple-sign-in.md`.

## Decisions (Paul, 25 Nov)

| # | Decision |
| --- | --- |
| E1-a | **Fresh Apple authentication at deletion; no long-lived Apple refresh tokens stored.** *Superseded 3 Dec for deletions not started on iOS:* the cross-platform design (approved in principle) stores the refresh token encrypted and bound to the account, for at most 72 hours after deletion begins (#202). The fresh-code path stays first on iOS |
| E1-b | **Apple authentication may replace the email code only if it satisfies the existing Supabase recent-authentication requirement** |
| E1-c | **Deletion continues if revocation fails, with an operational alert** |

## Review corrections (25 Nov), and where each is handled

| # | Correction | How |
| --- | --- | --- |
| 1 | Verify the Apple identity token's signature, audience, issuer and expiry, not just the decoded subject | `verifyAppleIdToken()` checks, in this order: the RS256 signature against Apple's published keys (`/auth/keys`, cached one hour, refetched once for an unknown key id); `alg` must be RS256 (none/HS256/ES256 refused); `iss` = `https://appleid.apple.com`; `aud` contains our client id; `exp` not passed and `iat` not in the future (60 s clock skew); `sub` present. Only then is `sub` used. If Apple's keys are unreachable, that is an outage, never a verdict |
| 2 | Separate code exchange and identity verification from revocation | Three functions: `exchangeCode()`, `verifyAppleIdToken()` and `revokeToken()`. The ordering is in `closeAppleAccount()`, and each step can be replaced in tests |
| 3 | Deletion stays possible when Apple is unavailable; secure fallback; existing safety rules preserved | **Fallback** = the existing email-code confirmation, then the same database closure. Revocation is recorded as skipped with an alert, and the person is told how to remove the app from their Apple ID settings (now: "To finish, remove MatchSlot from your Apple ID: Settings → [your name] → Sign in with Apple → MatchSlot → Stop Using."). Every closure still goes through `close_my_account` as the person, so the recent sign-in, staff/admin refusals and paused-processing rules are all unchanged |
| 4 | Full-flow tests | `deletion.test.ts`, 18 tests (below) |
| 5 | Expected Apple identity from server-side identity records only | `appleSubsFromUser()` reads the identities of the **authenticated** user from Supabase's admin API, and only those with provider `apple`. The request carries no identifier; a forged one is ignored (tested) |

## The flow

```
app: "Delete" → confirm → Apple sheet ──────────────┐ cancelled / unavailable → fallback: email code (existing)
     the same sheet gives an identity token and a one-time code
     1. app: Supabase sign-in with the Apple identity token (Supabase verifies it; fresh session = recent sign-in, E1-b)
     2. app → website route (future): { method: "apple", code }      or      { method: "fallback" }
server (closeAppleAccount):
     a. Apple ids of the SIGNED-IN account, server-side            none → "not_apple_account" (ordinary deletion)
     b. recently_authenticated() as the person, read-only          false → reauth_required (Apple not contacted)
     c. apple only: exchange the code → verify the id_token → sub must be one of (a)
                                                                    any failure → nothing closed
     d. close_my_account as the person (the database decides; any refusal → nothing revoked)
        answer lost (timeout, thrown error)? → the account's deletion record decides:
          closed → continue · not closed → nothing changed · unreadable → "close_result_unknown" + alert, no revoke
     e. apple: revoke AT ONCE → failure = alert "appleRevokeFailed", still closed   fallback: alert "appleRevocationSkipped"
     f. the outcome is marked on the sign-in record (app_metadata.apple_revocation), best effort
     g. the existing deletion processing (B–E), unchanged; it may be slow or time out: the revocation is already done
```

E1-b: the server never grants recency. A confirmation with Apple counts only because step 1 is a real Supabase
sign-in, and the database's own 10-minute rule (`recently_authenticated()`, 0086) accepts it. The email code (the
fallback) satisfies the same rule in the same way.

| Situation | Result | Closed? | Revoked? | Alert |
| --- | --- | --- | --- | --- |
| All good | `closed, revocation done` | yes | yes | — |
| Session not recent | `reauth_required` | no | no | — |
| Apple sheet cancelled (no code) | `apple_code_missing`; the app offers the fallback | no | no | — |
| Code rejected or reused | `apple_code_rejected` | no | no | — |
| Verified token for another Apple ID | `wrong_apple_account` | no | no | — |
| Token fails verification | `apple_identity_unverified` | no | no | `appleIdentityRejected` (possible forgery) |
| Apple down (exchange or keys) | `apple_unavailable`; the app offers the fallback | no | no | — |
| Staff, admin, processing paused | the database's code | no | no | — |
| Revocation fails after closing | `closed, revocation failed` | yes | no | `appleRevokeFailed` |
| Processing fails or hangs after closing | `closed`; the revocation already ran before it | yes | yes | (the pipeline records its own failure) |
| Closure answer lost, record says closed | `closed, revocation done` | yes | yes | — |
| Closure answer lost, record says not closed | `failed` (definite) | no | no | — |
| Closure answer lost, record unreadable | `close_result_unknown` (never "nothing changed") | unknown | no | `appleCloseResultUnknown` |
| Fallback | `closed, revocation skipped` | yes | no | `appleRevocationSkipped` |

Tokens: the refresh token (or the access token if Apple returns no refresh token) exists only in memory during the
request, inside `AppleToken`, which prints and serialises as `[apple token]`. Nothing about Apple is stored.

## Second review (25 Nov), and how it is handled

| # | Point | How |
| --- | --- | --- |
| 1 | Revoke right after a successful closure, before the potentially long processing; deletion continues regardless | Order is now close → revoke → mark → process. A test shows a processing step that never returns cannot stop the revocation (it has already happened) |
| 2 | Ambiguous `close_my_account` result | A thrown error or a lost answer is "unknown", not "failed". The account's deletion record then decides (`closureFromRecords`: closing, closed, held, data_removed, done = closed; an old app's `requested` = not closed). Closed → revoke and continue. Not closed → definitely nothing changed. Unreadable → `close_result_unknown` with an alert, and no revocation. **Regression test: a committed closure with a lost response, then revoke and process** |
| — | Older app versions bypassing the new flow | `processDeletion` (pipeline) has an optional hook that runs before D, while the sign-in record still exists. An Apple-linked sign-in with no recorded outcome raises `appleRevocationSkipped` once and is marked. It is limited to 3 s, and failures are ignored, so D is never delayed beyond that or blocked. **The hook is not in `serviceDeps()` yet (unwired)** |

## Tests (no network; fake Apple)

- `revoke.test.ts` (13):
  - configuration;
  - the client-secret JWT, verified with its public key;
  - exchange: fields, refusals, outages;
  - id_token verification: valid; another key; a tampered payload; `none`/`HS256`/`ES256`; wrong issuer; wrong
    audience; expired; issued in the future; no subject; unknown key refetched once; keys unreachable; malformed;
  - revoke: outcomes;
  - tokens never printed.
- `deletion.test.ts` (18):
  - the full order;
  - each point-4 case: a stale session caught both before Apple is contacted and by the database at closure; Apple
    cancellation followed by the fallback; the wrong Apple ID; an unverifiable token; outages at the exchange and at
    the keys; a rejected code; revocation failing three ways after closure; processing failing after closure; an
    account with both email and Apple sign-in;
  - existing refusals for both methods;
  - the fallback still needs a recent sign-in;
  - lookup failures;
  - a forged client identifier;
  - identity parsing;
  - an unknown method.
- Mutation check: nine deliberate faults are each caught. These are removing the identity match, the recency check,
  the "not closed → no revoke" rule, the revoke-failure alert, and the audience, signature, expiry, issuer and
  algorithm checks.

## Left, after this is reviewed again (25 Nov; items 1–4 done by 2 Dec, item 5 open)

1. **The route**, `POST /api/account/apple-delete`. It authenticates the person from their own session, builds the real
   dependencies and calls `closeAppleAccount`, with route tests.
2. **The app's deletion screen for Apple accounts**: the Apple sheet, the Supabase sign-in, the call, the fallback
   offer, and the "remove MatchSlot in Settings → [your name] → Sign in with Apple" (was CourtBook) text after a skipped or failed
   revocation. JavaScript only, so it can go over the air.
3. **Old app versions:** the pipeline hook is built and tested. Wiring it into `serviceDeps()` goes with the route:
   read the user with the admin API, `appleLinkState()`, alert, and set the mark.
4. **Alert routing** into the existing monitoring (W2a).
5. **Company credentials** at release, set by Paul or the Apple account holder, never in chat. Then one real
   revocation with a test Apple ID on staging (separate approval).

## Production activation: a release blocker for the App Store (review 29 Nov)

**Status: OFF, and it stays off until every step below has passed.** The website route answers 503 `not_configured`
without the server settings, and the app takes the Apple path only when `EXPO_PUBLIC_APPLE_DELETION=1`, on iOS, for
an Apple-linked account. `mobile/__tests__/appleDeletionOff.test.ts` fails if any build profile, workflow or script
in the repository sets the switch. Removing that guard belongs to the activation PR, reviewed with the evidence below.

**The App Store submission is blocked until steps 1–5 have passed.** Apple requires revoking Sign in with Apple
tokens when an account is deleted.

1. **Credentials (Paul; values never in chat or the repository):**
   - the Sign in with Apple key `.p8`, its Key ID and the Team ID (`docs/m5/paul-store-steps.md` step 2);
   - a new random `DELETION_INTENT_SECRET` (32+ bytes) for each environment.
2. **Server settings** (Vercel), separate for staging and production:
   - `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_SIGNIN_KEY` (the .p8 contents) and `DELETION_INTENT_SECRET`;
   - `APPLE_CLIENT_ID` = the app's bundle ID: `app.courtbook.mobile.staging` on staging, `app.courtbook.mobile` on
     production. The staging identifier needs the Sign in with Apple capability too.
3. **Configured check (read-only), after the deploy:** `POST /api/account/apple-delete` without a sign-in must answer
   **401** `not_authenticated`. 503 means still not configured; anything else, stop.
4. **End-to-end on staging (RV-E1, separate approval),** with a disposable Apple ID on an iPhone, and the staging iOS
   build or update made with `EXPO_PUBLIC_APPLE_DELETION=1`:
   - (a) sign in with Apple, then Profile → Delete my account → confirm with Apple. Expect "closed". On the iPhone,
     Settings → Apple ID → Sign in with Apple no longer lists the app. The deletion record reaches the data step;
     there is no `appleRevokeFailed` alert;
   - (b) a second disposable account: cancel the Apple sheet, then the email-code fallback closes it with revocation
     "skipped". The `appleRevocationSkipped` alert fires, and the closed message tells the person how to remove
     MatchSlot in their Apple ID settings (was CourtBook);
   - (c) an account signed in more than 10 minutes ago without confirming: refused (`reauth_required`), and Apple is
     not contacted;
   - (d) confirming with a different Apple ID than the account's: `wrong_apple_account`, nothing closed.
5. **Once on the production configuration,** with the TestFlight build against live and one more disposable Apple ID:
   repeat 4(a). Delete the account; nothing else on live is touched.

Only after step 5: the activation PR sets `EXPO_PUBLIC_APPLE_DELETION=1` for the iOS store build and removes the
guard test. Then the store build.
