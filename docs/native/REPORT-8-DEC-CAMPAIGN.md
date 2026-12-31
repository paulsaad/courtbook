# MatchSlot 0.8.0: native engineering campaign, 8 Dec (Aux), final qualification report

Boundaries kept:
- No candidate cut, merge, EAS build, OTA, remote migration, deployment, staging fixture, credential or external change.
- No option activated; push, photos and real online payments stay OFF; the approved logo is untouched.
- #368 is preserved at `c0f51c75`. #367 only received one test-and-screenshot commit (§7). Every earlier candidate is
  preserved.
- No physical device was used today. No Galaxy A17 or iPhone measurement is claimed.

## 1. Status

| | Core 0.8.0 (push OFF, in-app payment OFF) | Push activation |
|---|---|---|
| Code | **Qualified on Main's #369 (stage `080q`)**: every required suite passes (§3) | **Server suite now passes** (P-801 fixed by #369: 50 PASS, 0 FAIL). Still not activatable: icon, credentials, sending and Paul's decision |
| Devices | Core sequence ready (`DEVICE-SESSIONS-CORE-080.md`), not run | gated |
| Waiting on | **Paul: cut candidate 7, yes or no** | Paul + Main |

Nothing failing is described as passing. The only BLOCKED row is the release manifest, which by design exists only once candidate 7 is cut.

## 2. Exact commits and tree

| | |
|---|---|
| Backend | **#369 `int/080-q` `1995f5ef16166704b81fb441844694049f8e4715`**, migrations 0123–0135 used as published (stage `080q`) |
| Migration fingerprints (sha256, first 16, re-verified in the clean tree) | 0132 `542da5b63ee645df` · 0133 `9936889a3da9f4b1` · 0134 `053a6a591cf2b36d` · **0135 `a859537afe5a268c`** (changed by #369 from `ac08feef177eb576`) · staged 0136 `9dcb217f91830e37` |
| Native | **`app/080-p0h` `6b9d6347`** (draft PR #371, base #368 `app/080-p0g`). Later commits on the branch add only this report and evidence; `mobile/` is identical. |
| Integrated tree (local, clean worktree, not pushed) | commit `d4a4bcca`, **tree `5e3f26ba8bb88fbfea47c5adb5b0506cc297d75e`** = #369's tree with `mobile/` and `manual.json` from `app/080-p0h`. `supabase/` identical to #369 (empty diff). |
| Separate, pending Paul | #367 `app/080-freshness` `5fb0ab9c` · #370 `app/080-expo-split` (staging Expo project, inactive) |

## 3. Final integration (WS17), clean tree above, `evidence/integrate-080q-final-8-dec.txt`

| Suite | Result |
|---|---|
| Backend interfaces | PASS |
| Typecheck (app + payments harness) | PASS |
| Unit and component | **2622/2622** |
| App journeys | **146 PASS**, 0 fail, 1 skip (not applicable) — includes the new poor-network (24), startup (2) and lost-answer chat (3) journeys |
| Payments, commercial, recovery, stress, authority, **redirect (new)** | **74 PASS**, 0 fail, 2 skips (not applicable) |
| Stress seeds 42, 1001 · simulations 42, 1001 | PASS (8,997 and 8,654 invariant checks, 0 violations) |
| Device states | 19/19; app-check 5/5 |
| Native-db harness (push security + push-off) | **50 PASS, 0 FAIL**, 1 EXPECTED (PO-f, §5) |
| Performance, 500 clubs | PASS, 0 duplicate requests |
| Negative controls | all CAUGHT: price 8, payment-state 4, same-payment 2, ownership 2, overlap 15, stress-price 9 |
| App ↔ database stage check, 0135 vs 0130 | MISSING 0, REGRESSION 0 (`evidence/stage-compat-0135-0130-final-8-dec.txt`) |
| Release-bundle exclusions, both platforms, push OFF in every profile | PASS (`evidence/release-excludes-final-8-dec.txt`) |
| Clock and time-zone matrix (52 rows: Beirut hours, month and year end, both DST changes × Beirut, Stockholm, UTC, New York) | **52 of 52, 1,244/1,244 each** (`evidence/clock-matrix-final-8-dec.txt`) |
| Release manifest | BLOCKED by design (generated at the cut) |

Skips, all "not applicable" (tests for a server WITHOUT 0130 or 0132; they cannot run on a server that has them): PA-0, CJ-0, PM-1. No skip is a missing prerequisite. No test failed.

## 4. Defects found and corrected today

| # | Sev | Defect | Correction | Proof |
|---|---|---|---|---|
| E1 | S2 | **Payment page address:** the app opened any `https:` page the server returned (WS1). | Exact authorised hosts only (`EXPO_PUBLIC_PAYMENT_PAGE_HOSTS`; unset = nothing opened). Plain-ASCII host, no credentials, no port, no encoded tricks. A rejected page **never** ends the attempt: "a payment may still have been started… tap Check payment". | `paymentPage` 32 tests; redirect journey RD-1..3 (unsafe page → attempt stays open, late success confirms once; expired hold → refund due once) |
| E2 | S2 | **Push-off cleanup** ran once per launch only, and a failed or odd "forget" answer could be taken as done (WS2). | Retried on resume and reconnect; only an explicit success clears the local binding. | `pushOff` 17 tests |
| E3 | S3 | **Game screens showed the wrong failure** (WS9): "No connection", every game refusal ("This game is no longer open.") and an ended session all became "Something went wrong", with Try again even when signed out. | `ErrorState` uses an already-classified failure as it is. | `errorStateFailure` 5 tests (4 fail without the fix) |
| E4 | S3 | **Stacked retries** (WS9): the Supabase library retried every GET 3 times under React Query's own retries; Activity showed "Loading" for **24 s and 18 requests** on a dead network. | One retry layer for reads (`db.retry: false`). Writes were never retried by it, so booking safety is unchanged. Activity now answers in **3.6 s, 6 requests**. | `supabaseReadRetry`; poor-network PN-1 requires < 10 s |
| E5 | S3 | **Profile said "Add the sports you play"** when the read failed or was paused offline (WS9/12). Editing was never at risk (the details screen re-reads first). | "Couldn't load your sports just now. Check your connection." / "Open sports"; "Loading your sports…" while loading. | screenshot below; profile tests 17/17 |
| E6 | S3 | **Closing an account left that account's records on the phone** (pending reservation, remembered payments, unverified marks, welcome flag) (WS13). | Removed on deletion (and on Apple's "closed"); phone-level items stay. | `forgetOnPhone` 3 tests |
| E7 | S3 | **EAS could upload local signing material** if someone placed it in `mobile/` (WS14). | `.gitignore` covers `credentials.json`, `credentials/`, `*.keystore`, `*.cer`, CSR; the scanner checks every uploadable file for privileged keys, with deliberate-fault controls and an `.easignore` rule. | `noCredentials` 6 tests |
| E8 | tooling | The screen-preview build reused a stale cache and produced an old screen. | `expo export --clear`. | caught by the before/after check |

![dead network before and after](img/ws9-dead-network-before-after.png)

## 5. Push (WS2, WS3)
- **P-801 is fixed in #369.** P3b: 3 challenges in an hour (was 8); P4 and P4b: one live owner per token, a stale installation does not come back; P3c (per-token limit across 3 accounts) and P7 (account switch on one installation) added. Hostile day: 1,440 of 1,440 minutes reachable (2.4% before).
- **Server switch verified:** delivery is OFF by default and only the database owner can turn it on (not the API, service role or sender); while off nothing is handed to a sender, no challenge is issued, a guessed confirmation changes nothing (PO-a..e).
- **PO-f (EXPECTED, proposal to Main):** while delivery is off, the server still *accepts* a registration. Harmless (nothing is sent), but refusing it with `push_disabled` would make "off" absolute. Posted on #369.
- **App with push OFF (all current build profiles):** no permission prompt, token, registration, challenge, listener, background task or badge; an earlier build's binding is retired with its own secret, retried on resume/reconnect, and never assumed removed on failure.

## 6. Payments and authority (WS1, WS4)
- **Server authority, no local data:** SA-1..SA-7 pass. New: **SA-6** a club cancelling the hold while the player pays → nothing starts; **SA-7** staff cannot move a held booking (`not_confirmed`).
- **Redirect validation, website side:** Main's `isSafeRedirect` still accepts any `https:` host. A drop-in allowlist (`isAllowedPaymentPage` + per-provider hosts from the environment) is proposed on #369 (`docs/payments-proposals/REDIRECT-VALIDATION-8-DEC.md`). **No Whish host is invented**: the list stays empty until Whish documents its page hosts.

## 7. Network, startup, chat, accessibility, freshness (WS5, WS9–WS12)
- **Slow network (+600 ms per request, 100 clubs):** every screen makes exactly the same requests as without delay, 0 duplicates, nothing left running after leaving (`evidence/perf-poor-network-8-dec.txt`).
- **Dead network, phone still online** (24 cases): every screen reaches a final state that says so (≈3.6 s), recovers when the network returns, never blanks shown content on a failed refresh, and absorbs one lost answer (`evidence/poor-network-journey-8-dec.txt`).
- **Startup:** a signed-in start sends 10 requests, each once; nothing push-related; no channel left open; unchanged at +600 ms. No change made (`evidence/startup-8-dec.txt`).
- **Chat on lost answers:** a message whose answer is lost is stored once and shows once after two impatient retries; lost chat and inbox reads never duplicate or blank. One open item: run after the lost-send test in the same file, the next two screens rendered nothing in the test renderer; each passes alone and together in their own file. Cause not established; not seen in the app.
- **Accessibility:** a11y journeys pass in the integration; the new texts are plain text in existing styles.
- **Freshness #367 (pending Paul):** screenshots of the four locations (current vs proposal); visible difference today: Games "Updated 14:07" → "Updated less than a minute ago" (the bookings and booking lines appear only after a failed refresh or offline). Added boundary tests: 59.999 s / 60 s, 59:59 / 60:00, summer and the October change, cached dates keep their own ages. 17/17.

![freshness, four locations](img/ws5-freshness-four-locations.png)

## 8. Documents prepared (no external action taken)
- **Expo separation (WS7):** #370, inactive: a staging project is used only when `MATCHSLOT_STAGING_EAS_PROJECT_ID` is set, crossed pairs refused. Production stays on its current project.
- **Privacy (WS8):** `PRIVACY-DEVICE-ID-PUSH-OFF-8-DEC.md`. The push-OFF binary sends Expo's random update client ID (Device ID, not linked to the account) and Sentry's. **This changes my earlier recommendation** (keep "linked"): Apple's answers can be updated at any time without a new build, and push activation is a new native build by policy, so the accurate answer now is "not linked", updated before push ships. Main's store document lacks the update client ID.
- **Store readiness (WS15):** `STORE-READINESS-CHECKLIST-8-DEC.md` (done vs needs Paul).
- **Devices (WS16):** `DEVICE-SESSIONS-CORE-080.md`, priority-ordered rows, one fixture request (`booking cancellation account-switching game-creation join-requests chat`).
- **Icon (WS6):** `notification-icon-alternatives-ABC.png` sent again. Needed only for push.

## 9. Remaining items
1. Candidate 7: needs Paul's authorization; the manifest is generated then.
2. Main: PO-f, redirect allowlist, update client ID in `docs/m5/store-package.md`, privacy-manifest decision.
3. Physical devices: nothing run today.
4. Chat renderer open item (§7), test-only so far.

## 10. Decisions for Paul
1. **Cut candidate 7** on #369 + `app/080-p0h`, push OFF: yes or no.
2. **Privacy answer for the push-OFF build:** "Device ID, not linked" (recommended now) or keep "linked".
3. **Freshness labels #367:** adopt, yes or no.
4. **Notification icon:** A, B or C (only when push is activated).
