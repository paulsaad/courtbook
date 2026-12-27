# E1: Sign in with Apple token revocation on account deletion

> **Identifiers (corrected 5 Dec):** MatchSlot only. `APPLE_CLIENT_ID` = `app.matchslot.mobile.staging` (staging) and
> `app.matchslot.mobile` (production); Team ID and the one Sign in with Apple key as for sign-in. Any `app.courtbook.*`
> value is superseded. The full current reference, `docs/m5/apple-sign-in.md`, is on the docs branch (#188).

Status: **prepared, not wired, not configured.**
- `src/lib/apple/revoke.ts` and `src/lib/apple/deletion.ts` exist with their tests. No route, app screen or migration
  calls them.
- Nothing runs until the company's Sign in with Apple key is set. L14 (24 Nov): this runs in the Next.js backend, and
  credentials are added only at release.

## Decisions (Paul, 25 Nov)

| # | Decision |
| --- | --- |
| E1-a | **Fresh Apple authentication at deletion; no long-lived Apple refresh tokens stored** |
| E1-b | **Apple authentication may replace the email code only if it satisfies the existing Supabase recent-authentication requirement** |
| E1-c | **Deletion continues if revocation fails, with an operational alert** |

## Review corrections (25 Nov), and where each is handled

| # | Correction | How |
| --- | --- | --- |
| 1 | Verify the Apple identity token's signature, audience, issuer and expiry, not just the decoded subject | `verifyAppleIdToken()` checks, in this order: the RS256 signature against Apple's published keys (`/auth/keys`, cached one hour, refetched once for an unknown key id); `alg` must be RS256 (none/HS256/ES256 refused); `iss` = `https://appleid.apple.com`; `aud` contains our client id; `exp` not passed and `iat` not in the future (60 s clock skew); `sub` present. Only then is `sub` used. If Apple's keys are unreachable, that is an outage, never a verdict |
| 2 | Separate code exchange and identity verification from revocation | Three functions: `exchangeCode()`, `verifyAppleIdToken()` and `revokeToken()`. The ordering is in `closeAppleAccount()`, and each step can be replaced in tests |
| 3 | Deletion stays possible when Apple is unavailable; secure fallback; existing safety rules preserved | **Fallback** = the existing email-code confirmation, then the same database closure. Revocation is recorded as skipped with an alert, and the person is told how to remove MatchSlot from their Apple ID settings. Every closure still goes through `close_my_account` as the person, so the recent sign-in, staff/admin refusals and paused-processing rules are all unchanged |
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

## Left, after this is reviewed again

1. **The route**, `POST /api/account/apple-delete`. It authenticates the person from their own session, builds the real
   dependencies and calls `closeAppleAccount`, with route tests.
2. **The app's deletion screen for Apple accounts**: the Apple sheet, the Supabase sign-in, the call, the fallback
   offer, and the "remove MatchSlot in Settings → [your name] → Sign in with Apple" text (was CourtBook) after a skipped or failed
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
   - `APPLE_CLIENT_ID` = the app's bundle ID, the **MatchSlot** identifiers: `app.matchslot.mobile.staging` on staging,
     `app.matchslot.mobile` on production. Not the old `app.courtbook.mobile*` values: `verifyAppleIdToken()` checks the
     token's audience against this setting, so an old value refuses every confirmation. Both App IDs need the Sign in
     with Apple capability (staging verified on the iPhone 11, 3 Dec; production not yet verified).
3. **Configured check (read-only), after the deploy:** `POST /api/account/apple-delete` without a sign-in must answer
   **401** `not_authenticated`. 503 means still not configured; anything else, stop. This does not check
   `APPLE_CLIENT_ID` (the route refuses before reading any Apple token): Paul also reads that value back in Vercel (it is
   the public bundle ID, not a secret) and confirms it is exactly the MatchSlot identifier above.
4. **End-to-end on staging (RV-E1, separate approval),** with a disposable Apple ID on an iPhone, and the staging iOS
   build or update made with `EXPO_PUBLIC_APPLE_DELETION=1`:
   - (a) sign in with Apple, then Profile → Delete my account → confirm with Apple. Expect "closed". On the iPhone,
     Settings → Apple ID → Sign in with Apple no longer lists the app. The deletion record reaches the data step;
     there is no `appleRevokeFailed` alert;
   - (b) a second disposable account: cancel the Apple sheet, then the email-code fallback closes it with revocation
     "skipped". The `appleRevocationSkipped` alert fires, and the closed message tells the person how to remove
     MatchSlot in their Apple ID settings ("To finish, remove MatchSlot from your Apple ID: Settings → [your name] →
     Sign in with Apple → MatchSlot → Stop Using.");
   - (c) an account signed in more than 10 minutes ago without confirming: refused (`reauth_required`), and Apple is
     not contacted;
   - (d) confirming with a different Apple ID than the account's: `wrong_apple_account`, nothing closed.
5. **Once on the production configuration,** with the TestFlight build against live and one more disposable Apple ID:
   repeat 4(a). Delete the account; nothing else on live is touched.

Only after step 5: the activation PR sets `EXPO_PUBLIC_APPLE_DELETION=1` for the iOS store build and removes the
guard test. Then the store build.

## 0112: revocation from every platform (stored tokens) — draft, OFF

Design approved in principle 3 Dec ("designs for review: photo pre-approval and Apple revocation from every
platform"), subject to independent security review. Separate draft PR. Nothing is configured; nothing is applied to
any shared database. Off until Sign in with Apple (APPLE_*) AND APPLE_TOKEN_KEY are set, which needs Paul's approval.

**Why.** E1 revokes only when the account is deleted in the iPhone app (a fresh Apple code). An account deleted from
the website, from Android or by support otherwise keeps MatchSlot in the person's Apple ID. Apple requires the
authorization to be revoked whatever the platform. So the server keeps the Apple refresh token, encrypted, from the
next Apple sign-in or connection on iOS, and revokes it when the account is deleted from anywhere.

**Capture (iOS).** After `signInWithIdToken` or `linkIdentity` with Apple, the app posts the fresh `authorizationCode` to
`POST /api/account/apple-token` (Bearer). The server exchanges the code, verifies the id token (signature, issuer,
audience = our client id, expiry) and stores the refresh token ONLY if the token's `sub` is an Apple identity already
linked to the caller's account (read with the service key from Auth; the body never names an account). Otherwise it
stores nothing (403 `wrong_apple_account`) and does NOT revoke: revoking ends that Apple ID's whole authorization of
MatchSlot, which for a mismatched Apple ID may be another account's working sign-in. A closing account is refused by
the database (`account_closed`). Only a refresh token is kept (an access token expires within the hour).

**Storage.** `apple_tokens(profile_id, apple_sub, ciphertext, nonce, key_id, …)`: row security on, no grant to any
application role (not even the service key reads the table: only its server functions, which refuse any call carrying
a user identity). AES-256-GCM in the server (`src/lib/apple/tokenVault.ts`), 12-byte random nonce per seal, additional
data `profile_id:apple_sub` (a ciphertext copied onto another row does not open). No foreign key: the row outlives the
account by at most 72 hours so the revocation can still be retried. `last_error` accepts only a short code (a token or
header text cannot be written into it).

**Keys.** `APPLE_TOKEN_KEY` = 32 random bytes, base64 (`openssl rand -base64 32`), with `APPLE_TOKEN_KEY_ID` (e.g. `k1`).
Vercel *sensitive* environment variables (write-only in the dashboard), Production and Preview separately, different
values. Never in the database, the repository, chat, logs or screenshots. Losing the key makes stored tokens unreadable:
they are given up with an alert (`appleTokenUnreadable`) and the person sees the Stop Using instructions. Rotation:
1. set the new pair as APPLE_TOKEN_KEY / _ID and move the old one to APPLE_TOKEN_KEY_PREVIOUS / _PREVIOUS_ID; deploy;
2. new tokens use the new key; old rows still open (and are replaced at the next Apple sign-in on iOS);
3. re-seal job (to write when first needed: claim each row, open with the previous key, seal with the current one, store)
   or simply wait: rows are revoked or replaced; then remove the previous pair. Never remove it while a row uses it.

**Deletion from any platform.** In the deletion processing, after the data step and before the sign-in is removed
(`APPLE_TOKEN_MS` = 8 s at most; never blocks): every stored token of the account becomes due (the data step's trigger
does this too, so no path can skip it), then decrypt → revoke → record. Revoked or unreadable: the row is deleted at
once. Apple unavailable or refusing: retried by the deletion retry schedule with backoff (2, 4, 8 … minutes, at most 6 h).
The outcome is recorded on the sign-in (`apple_revocation`: revoked / pending) so the older-app check does not alert
"skipped" for it. On iPhone the fresh-code path (E1) still runs first; the stored token is revoked as well (harmless).

**Retention (minimum).** A token is kept only while the account and its Apple link exist. Deleted: on revocation; when
corrupt; 72 hours after deletion began (the last attempt, then the row; the sweep `apple_token_expire` catches any
left, alerted `appleRevocationExpired`); on unlinking (`apple_token_forget`, for when an unlink feature exists: there
is none today). Replaced by each newer Apple sign-in.

**Retention never depends on Apple or the key (review of 5779e43).** The deletion retry run sweeps expired tokens
FIRST, with the service key only (`src/lib/apple/retention.ts`, which loads no credential, key or Apple configuration),
within its own 3-second budget, whether or not Sign in with Apple or `APPLE_TOKEN_KEY` is configured. Only then, and
only when both are configured, it retries revocations within a separate 8-second budget. A slow or unavailable Apple
cannot use up the run before the sweep; a sweep that fails or hangs makes the run fail (500, `apple_tokens`). Before
0112 is applied there is nothing to sweep (missing function: not a failure).

**Key unavailable versus corrupt.** `key_unavailable`: the row's key id is not among this server's keys (removed too
early, or a deployment without the previous key). Recoverable by configuration, so the token is kept and retried
within the 72 hours (alert `appleTokenKeyUnavailable`, the key id only); restoring the key as APPLE_TOKEN_KEY_PREVIOUS
makes it readable again. `corrupt`: the key is present and the bytes do not open (tampered, truncated, copied onto
another row, malformed). It never will, so it is given up at once (alert `appleTokenUnreadable`). Past the 72 hours
both are deleted like any other token.

**Recovery in a shared environment (forward only; never the undo).**
- Pause new capture: `supabase/recovery/0112_pause_capture.sql` (Paul's approval; SQL editor or server key). It sets
  one setting, `app_settings.apple_token_capture_paused = 'on'`. New and replacement tokens are refused
  (`capture_paused`, the route answers 503, not alerted; the app ignores it and sign-in is unaffected). Stored tokens,
  deletions making them due, revocations, retries and the 72-hour expiry all continue. Resume:
  `supabase/recovery/0112_resume_capture.sql`.
- Stop revocation calls to Apple (e.g. a credential problem): remove the Apple credentials from the environment. Due
  tokens stay due and are still swept at 72 hours; the closing pages show the Stop Using text meanwhile.
- Never remove `APPLE_TOKEN_KEY` while tokens use it: they become `key_unavailable` until restored, then expire.
- `supabase/rollback/0112_down.sql` is LOCAL DEVELOPMENT ONLY: it refuses unless
  `set matchslot.undo_0112 = 'local-development-drops-apple-tokens'` (as 0111), and refuses while any revocation is due.

**When revocation is not confirmed** (website, Android, iPhone): the closing page shows the approved text
"To finish, remove MatchSlot from your Apple ID: Settings → [your name] → Sign in with Apple → MatchSlot → Stop Using."
Website: `/api/account/close` answers `appleRevoked` (true only when this run revoked every linked Apple identity);
the page adds `?apple=1` for an Apple-linked account otherwise, including when the answer is unknown. The app (Aux)
shows the same text in the same cases. There is no deletion confirmation email today; if one is added it carries the
same line. The admin alert (`appleRevocationExpired`, `appleRevokeFailed`) stays.

**Existing accounts** have no stored token until their next Apple sign-in or connection on iOS; until then a deletion
from the website or Android shows the Stop Using text (their revocation is unconfirmed).

**Tests.** Database: `supabase/tests/apple/apple_tokens.sh` (63 checks: access G1–G8, storing S1–S10, the data step D,
leases L, outcomes R, retention X, unlinking U, pause P1–P7; undo B0–B5; controls nolease, noexpiry, notrigger, grant
each fail). Retry run: `retry/appleRetention.test.ts` (swept with Apple off; before any Apple work; a hanging Apple
cannot stop it; a hanging or failing sweep fails the run; nothing before 0112). Server:
`tokenVault.test.ts` (round trip, binding, tampering, rotation, configuration), `storedTokens.test.ts` (binding,
refusals, outcomes, 72 h, abort; a console scrubber fails any test that prints a token or code),
`appleTokenRoute.test.ts` (off, bearer only, the bearer's account, no secret in answers or reports),
`pipeline.test.ts` (before D, never blocking), `monitoring.test.ts` (an event full of tokens, codes, ciphertext and the
key leaves nothing), `DeleteAccount.test.tsx` (the fallback shown exactly when unconfirmed).

**Staging device checklist (with Aux's #192 and the configuration checklist; needs Paul's approval to configure).**
1. iPhone: sign in with Apple → the capture call answers 200 `{ stored: true }` (server log shows the route, never the
   code); `apple_tokens` has one row for that account (count only: `select count(*) from apple_tokens where profile_id = …`).
2. iPhone: connect Apple to an existing email account → stored for THAT account; with a different Apple ID → 403,
   nothing stored, sign-in unaffected.
3. Website: delete that account → closed page WITHOUT Stop Using (revoked); Settings → Sign in with Apple on the iPhone
   no longer lists MatchSlot; the row is gone.
4. Android: same with a second Apple-linked account (Apple sign-in done on the iPhone first) → same result.
5. Apple unreachable (block appleid.apple.com on the server for the test, or credentials removed) → closed page WITH
   Stop Using; the row stays due; restore → the retry run revokes it.
6. Pause capture → a new Apple sign-in stores nothing, sign-in works; a deletion still revokes; resume.
7. iPhone deletion in the app (fresh-code path, E1) still works first, unchanged.

**For Aux (app).** After a successful Apple `signInWithIdToken` or `linkIdentity` on iOS: POST
`{ authorizationCode }` to `/api/account/apple-token` with the session's bearer token; ignore any failure (never affects
sign-in; never log the code). After closing: if the account had an Apple identity and the close answer did not confirm
revocation (`revocation: "revoked"` from apple-delete), show `APPLE_STOP_USING`.

## 26 Dec: the deletion code and Apple's private relay (Paul: "Apple-compliant account deletion, including token revocation and private-relay email delivery")

**What already covers Apple (unchanged):**
- 0112 keeps an Apple refresh token, encrypted, captured on iOS after an Apple sign-in. `processDeletion` revokes it at
  deletion from any platform (website, Android, iPhone, and the deletion-code path), with retries for 72 hours (TN3194).
- `apple-delete` confirms with a fresh Apple authorization on iOS (E1).
- The approved "Stop Using" text appears whenever revocation is not confirmed.
- Everything stays OFF until "Production activation" steps 1–5 above.

**Added on `dev/117-apple-deletion` (from the deletion-code branch, not wired to any environment):**
1. `src/lib/deletion/relay.ts`: an Apple relay address is `@privaterelay.appleid.com` or `@private.icloud.com`.
   `APPLE_RELAY_SENDERS` lists the sender addresses (or `@domain`) the owner registered with Apple **and** confirmed by
   one real delivery.
2. `POST /api/account/deletion-code`: for a relay address while the sending address is not a confirmed source, the
   answer is **409 `relay_not_ready` `{apple: true}`**. This comes before anything is stored or sent, and no attempt is
   counted. It reports `deletionRelayNotReady`, with no address in the report. A code that would bounce is never issued.
3. `POST /api/account/close-with-code` answers `appleLinked` (from the session's own identities). The app or page shows
   the Stop Using text when `appleLinked && !appleRevoked`.
4. Tests:
   - `relay.test.ts` (11 addresses, look-alike domains refused; exact sender or `@domain` only);
   - the route tests: relay refused, new domain, control once confirmed, the wrong registered address, ordinary
     addresses untouched, `appleLinked` both ways.

**The fallback that never depends on e-mail or an iPhone (26 Dec, Paul: the relay safeguard must not become a barrier).**
- It is the existing request-and-wait path (0079/0086 `request_account_deletion`):
  - the account is locked at once;
  - it is deleted automatically after 24 hours by the deletion worker (every 15 minutes on staging);
  - it can be kept until then from any signed-in device (`cancel_account_deletion`).
- No database change is needed.
- Website (`src/app/profile/DeleteAccount.tsx`): a Hide My Email account without a recent sign-in is offered **"Send a sign-in code"** or **"Delete my account in 24 hours"**. Wording is in `copy.ts` (`RELAY_TEXT`, `GRACE_BUTTON`, `graceRequestText`), for Paul's approval.
- The code route's `relay_not_ready` answer names the fallback (`fallback: "request_24h"`).
- Revocation still runs when the request is processed (0112 stored token). The "Stop Using" text covers the unconfirmed case.
- Trade-off, stated: the 24-hour path does not prove a recent sign-in. It is offered only to Hide My Email accounts on the website. The 24-hour lock with "Keep my account" on every device is the protection against a stolen session. Old apps already call the same function.

**For Aux (app, off by default with the deletion code):**
- On `relay_not_ready` for an Apple-linked account on iOS: offer the Apple confirmation (`apple-delete`).
- Elsewhere: show the support text (wording for Paul's approval): "We can't e-mail a code to your Apple private address
  yet. Delete your account in the MatchSlot app on your iPhone with Apple, or write to matchslot.contact@gmail.com."

**The sender (Aux's finding, adopted).** Apple accepts a relayed message when SPF or DKIM passes for a registered
source. A DKIM pass needs `d=` equal to the From domain, and gmail.com is not ours to register as a domain. So the
code now supports a MatchSlot-domain sender:
- `MAIL_SMTP_HOST`, `MAIL_SMTP_USER`, `MAIL_SMTP_PASS`, `MAIL_FROM` (and optionally `MAIL_SMTP_PORT`, default 465). The
  intended values are Resend's SMTP (`smtp.resend.com`, 465, user `resend`, a sending-only key for the domain) with
  `MAIL_FROM="MatchSlot <noreply@mail.matchslot.app>"` (**noreply**, no hyphen: the address the staging sign-in codes
  already come from).
- Already configured and verified (configuration record 3 Dec; not to be redone): Resend domain **`mail.matchslot.app`**
  (SPF, DKIM, DMARC pass), sender `noreply@mail.matchslot.app` ("MatchSlot Staging"), used by Supabase staging's SMTP.
  Apple Email Sources registered 3 Dec: `mail.matchslot.app`, `send.mail.matchslot.app` (the return path) and
  `support@matchslot.app`. AP3 (3 Dec) **passed**: a staging sign-in code to a Hide My Email address reached Paul's
  real inbox at once, from `noreply@mail.matchslot.app` (envelope `send.mail.matchslot.app` passes SPF; DKIM `d=mail.matchslot.app`).
  Apple's portal shows an SPF warning for `mail.matchslot.app` itself; delivery works (optional DNS tidy-up, Paul's call).
- When all four are set, it is used instead of Gmail. Half-set: refused, never mixed.
- Without them, the existing Gmail sender stays.
- The relay check always follows the sender actually used.

**Owner decision:** use the domain sender for deletion codes. It shares Resend's daily quota with sign-in e-mails,
which is the open capacity decision.

**Owner steps (relay).** The Apple registration is already done (3 Dec, above), so R1 is a look, not a change:
- **R1. Look only:** Apple Developer → Services → Sign in with Apple for Email Communication → the three sources are
  still listed. `APPLE_RELAY_SENDERS=noreply@mail.matchslot.app` (or `@mail.matchslot.app`). A `@matchslot.app` entry
  does NOT cover the subdomain (tested). `no-reply@…` would not match either: use the exact address.
- **R2. Staging (Paul's GO; staging settings, then a website deployment with its own GO):**
  1. Resend → API keys → a new **sending-only** key for `mail.matchslot.app` (the Supabase one can't be read back),
     pasted by Paul into Vercel staging as `MAIL_SMTP_PASS`; `MAIL_SMTP_HOST=smtp.resend.com`, `MAIL_SMTP_USER=resend`,
     `MAIL_FROM` as above, `APPLE_RELAY_SENDERS=noreply@mail.matchslot.app`.
  2. With a disposable account using Hide My Email, ask for the deletion code. It must arrive in the real inbox within
     minutes, from `noreply@mail.matchslot.app`.
  3. If it bounces or never arrives, remove `APPLE_RELAY_SENDERS` (the 24-hour request stays available either way).
- **R3. Production:** the same setting only after R2 passes, and with the production activation of the Apple steps.

**Apple revocation:** the remaining work is the existing "Production activation" list above:
- credentials;
- the server settings for `APPLE_*`, `APPLE_TOKEN_KEY` and `DELETION_INTENT_SECRET`;
- the configured check;
- staging RV-E1 (a)–(d), then production.

The App Store submission stays blocked until those pass.
