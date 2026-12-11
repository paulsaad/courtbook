# 0.8.0 push security: token conflicts and environment isolation (Aux, overnight 7→8 Dec; WS7, WS16)

**Measured on Main's real functions** (0124/0131 as integrated in #357 `2a5a59b9`), local stage `080i8`, native-db harness: 33 PASS, 0 FAIL, 2 EXPECTED. Nothing was sent; no credential was read or changed.

## WS7: token conflicts

### What holds (tested)
- **No takeover.** Another account cannot take or forget an installation without its secret, and a guessed secret is refused (`installation_bound`, `stale`). The installation's owner, secret and binding id never change on another account's claim.
- **No cross-account content.** At most one live row per token at any moment. The victim's queued notices are dropped when the token moves. The sender re-checks the owner, session and access of every job (`claim_push_work`). The lock screen only ever shows generic text.
- **No arbitrary deletion.**
- **Races:** registration vs logout vs another account's claim vs token refresh, run concurrently, leave at most one live row per token and every installation with its own owner (WS7 race: PASS). Dispatch vs claim: `claim_push_work` checks `d.profile_id = j.profile_id` at send time and drops anything else (`not_owner`). Receipts: `record_push_results` acts by job id and disables only that job's installation on `DeviceNotRegistered`. Account deletion: `push_forget_closing` removes the registration; `closing` drops jobs.

### What does not hold: indefinite suppression

The pause is a state, not a timer. After any other account registers the same token, the victim's row stays disabled (`token_moved`) until the victim's own next heartbeat (app launch or foreground).

**Measured:** an attacker re-claims every 10 minutes for 24 h, and the victim opens the app 6 times. The victim is reachable **35 of 1,440 minutes (2.4 %)**. Repeated claims therefore suppress the victim's pushes for as long as the attacker keeps going. This fails the brief's "no indefinite suppression".

**What the attacker needs:** the victim's exact Expo push token. It is not public. It exists on the victim's device, in our database, and in transit (TLS). Realistic sources:
- a previously shared or resold phone (on iOS the APNs token can survive a reinstall);
- a leaked log or a database export;
- malware on the victim's device.

**What the attacker achieves:**
1. The victim stops getting pushes. The Bell and Messages still count in the app.
2. The attacker's **own** notices (generic text) appear on the victim's phone. Tapping one opens Home and shows nothing (`p` is not the victim).

**What the attacker never gets:** the victim's content, binding or registration, and nothing is deleted.

### Legitimate cases the design must keep

| Case | Today | With the proposal |
|---|---|---|
| Account switch on one installation | same installation, new owner after sign-in (session proof) | unchanged |
| Token rotation (FCM/APNs refresh) | same installation, new token, heartbeat | unchanged |
| Reinstall | a new installation; the old token may reappear (iOS). The old row is paused by the new claim; the old account is the same person or a previous owner | the new installation proves it receives pushes for the token, then the old row is paused |
| Stale registration (30 days) | `lease_expired` | unchanged |
| Hostile replay of another installation's token | **pauses the victim each time** | **no effect**: the claimant cannot prove it receives that token's pushes |
| A legitimate device recovering its registration | heartbeat with its secret | unchanged |

### Proposal for Main: possession proof before a cross-account move (no cryptography)

When `register_push_device` sees a token already live under **another account**:
1. Do not pause the existing row. Record the new row as `pending_token_proof` with a random nonce (server-side only).
2. Enqueue one silent job (`t: "v"`, data: the nonce, no text) to that token.
3. The app that actually receives pushes for that token answers `confirm_push_token(installation, nonce)`.
4. Only then move the token: pause the other account's row, activate this one.
5. Unconfirmed claims expire after 10 minutes and are rate-limited per installation and per token.

**Effect:**
- A hostile claimant never receives the nonce, so the victim is never paused. Suppression goes from "while the attacker repeats" to **zero**.
- A real new owner of the device receives it, so a phone handover works within seconds.
- Cost: one new RPC, one silent push type, and an app handler.

This is a contract change: it needs Main's design and a native build, so it is not done tonight.

**Interim, if 0.8.0 ships without it:** a per-token limit, for example at most 2 cross-account moves per token per 24 h, after which the earliest active binding keeps the token and the event is logged. That bounds the attack at about 2 pauses a day, at the cost of delaying a third legitimate move.

## WS16: environment isolation on one Expo project

| Question | Answer | Evidence |
|---|---|---|
| Does the Expo sender credential reach both environments? | Yes. One Expo project (`paulsaad/courtbook`) means one push access token (if Expo's enhanced push security is on). It can send to any token of the project, staging or live. Expo routes each token through its own app's FCM/APNs credentials. Isolation therefore comes from **which tokens each database holds**, not from the sender credential. | Expo push service design; one project by decision |
| Can the staging database hold a production token? | Not from the app: the live app refuses to connect to the staging database ("connects nowhere") and vice versa, decided by the native application id at runtime. Only a manual database copy could put one there. | `lib/supabase.ts` `checkConnection`; `variant.test.ts` (staging never connects to live; unknown database or app refused; look-alike ids refused) |
| A token copied between environments | That environment's sender would deliver its generic text to the other app on that phone. The payload's `p` is an account of the other database, so a tap opens Home and shows nothing. | `pushTarget` O7 |
| How does the server know a registration's environment? | It does not record it today: `register_push_device` gets platform and build, not the application id. **Proposal for Main:** send and store the application id, and have each database refuse the other environment's id (`app_settings.push_app_id`). It would catch a copied database or a misconfigured client server-side. | contract change |
| A malformed environment variable causing production delivery? | Build time: `config/firebase.js` refuses a Firebase file of the wrong project or package (WS3 tests). Runtime: `checkConnection` refuses a wrong database. The release manifest pins profile, backend and variant. | firebaseConfig.test, variant.test, release doctor |
| An old OTA update registering against the wrong backend? | No: the database is chosen and checked from the **native** application id at runtime. An update carries JavaScript only and cannot change it. Updates are also limited to their own channel and runtime version. | `checkConnection`; workflow fingerprint guard |
| Sent with the wrong platform credential? | Expo decides from the token; FCM and APNs credentials are per application id in Expo. Production associations are not done yet (`fcm-v1-production`, `apns-production`: blocked). | release doctor rows |
| Routing tied to the app variant? | Routing uses only the signed-in account (`p`); the account belongs to the variant's own database. | pushTarget |

**The team-scoped APNs key `T4VCL5CQXQ`** signs for every bundle of the team, in both APNs environments. That is an operational simplicity decision, not isolation. Isolation rests on separate bundle ids, separate Expo credential entries per bundle, and separate databases.

**Negative tests in place:**
- `variant.test.ts`: wrong database, unknown app, look-alikes.
- `firebaseConfig.test.ts`: cross files, renamed file, service-account file, legacy package.
- `check-ios-push.mjs`: bundle ids, no CourtBook.
- `noCredentials.test.ts`.

**Not testable without authorization:** real delivery across environments (session B).
