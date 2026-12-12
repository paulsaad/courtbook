# Native product audits: authentication, isolation, deletion, photos, visual, accessibility, safety, states, network, sports, coaches, localization (F20–H34; 7 Dec 2026, Aux)

**Evidence levels:**
- **U/C**: jest (mocked server);
- **J**: local-database journey;
- **W**: web preview;
- **D**: physical device (none run in this campaign).

"Gap" means an item not yet covered. Fixes made today are named with their branch.

## F20. Authentication lifecycle

| Case | State | Evidence |
|---|---|---|
| Email code sign-in and registration (one flow: a code creates the account if new) | done | `otpCode`, `authReturn` C |
| Password sign-in (staging test accounts only) | done, staging only | `passwordSignIn` C |
| Password reset | **not applicable:** players have no password (the 13 Nov decision: email code only) | spec |
| Google and Apple sign-in, cancelled sign-in | done; a cancelled browser session returns quietly | `appleSignInNotice`, `authReturn` |
| Returning user, expired session, refresh failure | `authRecovery`: refresh failure → signed out cleanly, cache cleared, no half state | `authRecovery` C (#246) |
| Profile initialization fails after external auth | the age and rules gates read `my_access`; a failed read shows a retry, never the app shell with missing data | `welcome`/`AgeGate` C |
| Account switching | covered by isolation (F21) | — |
| Network failure or backgrounding during sign-in | the code screen keeps the entered address; a lost answer is "Try again" | C; backgrounding during the OAuth browser needs **D** |

## F21. Account isolation (the full set)

| Store | Evidence |
|---|---|
| Query cache | cleared on owner change (`SessionProvider`) |
| Late answers | the generation guard (`cacheGeneration`); `accountIsolation` 25: agenda, favourites, game board, chat, my photo, Bell/Messages counts; A→B with A late, A→B→A with the old session, sign-out mid-read |
| Payments | payments harness 20; `payAccountBinding` |
| Push binding | race tests (#304) |
| Photos | `photoAccountBinding` |
| Drafts | `draftsAccountBound` (keyed by account) |
| Secure storage keys | per user ID (payments, push secret) |
| Back navigation after sign-out | `signOutBackNav` 4 |
| Pending requests | every mutation carries its initiating account's token (`authFor`, `sameAccount`) |

**Fault injection:** the isolation framework's controls fail without the guard (#304). Payments: a planted key fault fails 4 tests (today).

## F22. Account deletion

**Shown only after the server's answer:**
- the confirmation;
- "Deleting…";
- failure with retry;
- a deletion request already pending (`accountClosing` banner).

Apple: the token revocation path is kept (`appleDeletion*`); the device checks S1–S9 are still to run (**D**).

**Locally stored personal data after deletion:**
- sign-out clears the cache, the drafts and the per-account secure keys;
- the push binding is forgotten;
- photos were memory-only.

**Active booking, pending payment, open game:**
- the server refuses or settles them (Main's deletion contract);
- the app shows the server's reason and claims nothing.

**Gaps:** re-registration with the same Apple ID, and an Apple or Google-linked account, need **D** plus staging.

## F23–F25. Profile photo (uploads stay off)

**Lifecycle cases covered** (C 49 + fixtures 31):
- no photo;
- add;
- cancel picker;
- replace;
- refused replacement (keeps the approved photo);
- remove;
- failed removal;
- invalid, corrupt, oversized and unsupported files;
- the daily cap;
- paused or screening unavailable;
- interrupted or lost answer;
- account switch;
- another device changing it (server version re-read).

**"Too much text, not obvious":**
- the minimal photo sheet (#281) shows the chosen image at once, dimmed, as "Waiting for approval";
- it never shows a pending photo as published.

**Moderation (F24):**
- The rules text lists the disallowed categories: explicit, hateful, graphic violence, propaganda.
- Automated screening covers explicit, violent and racy content (Vision SafeSearch). Political propaganda **cannot** be reliably detected automatically; it is handled by reports and admin review.
- No face is required, and no facial recognition is used.
- A single report never hides a photo automatically.

**Performance (F25):**
- Measured locally on real image files: every fixture is cropped, resized to at most 1,024 px and compressed under 4 MB.
- The iPhone 11 slowness is **not** claimed fixed. It needs **D** (picker launch and processing time on that device).

## G26. Visual consistency

- **Brand:** approved artwork is gated by hash (`check-store-artwork` 16).
- **Theme:** tokens in `lib/theme.ts` follow design standards v1.
- **Web previews:** 60 of them (screen gallery) exist for a visual pass.
- **Visual inconsistencies found today:** none new.
- **"CourtBook" on user-facing native surfaces:** none in screens. The kept identifiers are the Expo slug `courtbook`, storage keys and legacy schemes. Changing them would break updates and stored state.

## G27. Small screens and safe areas

- **Screen widths:** the web previews include 320×568; the layout harness runs in CI.
- **Android status bar:** the A20 fix `StatusBarStrip`.
- **Keyboard:** #322.
- **Large text:** `SELECTED_WORD_MAX_SCALE`, stacked price summary, `adjustsFontSizeToFit` on times.
- **Staging marker:** inline in the header brand (`Brand.tsx`), not an overlay, so it cannot cover buttons. Verify on **D** (A20 checklist).
- **Landscape:** the app is portrait-locked (`orientation: portrait`).

## G28. Accessibility

- **Automated audit (J):** 13 screens plus the report sheet. It checks role, label, checked state and 44 pt targets. Two defects found and fixed (#313).
- **Color is never the only signal:** time tiles carry words and shapes ("Not free", hatched, tick); payment rows carry words.
- **Not verifiable without a phone:** VoiceOver and TalkBack traversal order, focus in dialogs, Dynamic Type at 200 %. See the checklist (`DEVICE-ACCEPTANCE.md`, level 2, section A).
- **Not claimed:** "fully accessible".

## G29. Report and block

| Action | Where | State |
|---|---|---|
| Report game | game page link (non-organisers) | J |
| Report message | tap on the message → actions | J |
| Report player | Help → "Report a player" (recent players) | C |
| Report photo | the flag next to a player's photo in a game | C |
| Report coach | coach page | C |
| Block, unblock | from a message or a player; Profile → Blocked players | J (block), C (unblock) |

- The reporter is never shown to the reported person (server: reports are not readable through the API, T-S23–S29).
- A duplicate submission is refused or folded by the server; the sheet says "Report sent" only on success.
- Proposal B2 (traceability) to add "Report" to the game's menu as well awaits Paul.

## G30. Loading and errors

- Every route handles loading, empty, error with retry, and an offline first load (route audit). One endless "Loading" was fixed today (Notifications settings, `app/080-routes`).
- Raw server errors are mapped through `gameErrors`, `errors.ts` and payment `startProblem`. Unknown errors fall back to generic sentences that never claim success.
- Repeated taps: single-flight on reserve, pay, cancel, post, join and send. Buttons re-enable after a failure (tests per flow).

## G31. Network

- React Query pauses reads offline and resumes on reconnect.
- Reads are retried with `shouldRetryRead` (bounded).
- Mutations are never retried automatically (reserve, pay, send use idempotency keys and manual retry).
- Counts are folded (no retry storms).
- Seen-tracker retries 2, 8 and 30 s, then stops.
- Stale data is labelled ("Couldn't refresh · as of …"). Stale availability is never shown as guaranteed: the server decides at reserve.
- No offline booking.
- Opening the app offline, and resuming after a long time offline: C tests (`offlineFirstLoad*`, `offlineInitialLoad`).

## H32. Sports catalogue

- Names come from the `sports` table, sorted alphabetically.
- Inactive sports are never offered but keep their names on history.
- An unknown future sport shows the neutral mark (`SportMark` → `other`) and a readable name (`sportName` turns `table_tennis` into "Table tennis"). It cannot crash the app.
- Hardcoded lists:
  - `KNOWN_SPORTS` (the fallback while the catalogue loads);
  - `SportMark.SPORTS` (drawings only).
  Both are intentional.
- Table tennis stays off until activated.

## H33. Coaches

| Case | State |
|---|---|
| No coaches | "No coaches listed yet" (C) |
| Several coaches, several sports | J |
| Several clubs | club chooser on the coach page (C) |
| Availability | the 7-day view; exceptions come from the server |
| Unavailable, disabled or pending | not listed (server; J pending link) |
| Missing photo | initials (Avatar) |
| Missing or invalid number | no WhatsApp button (`whatsappLink` returns null) |
| WhatsApp missing or failing | an alert line under the button (`coach-whatsapp-failed`) |

Scope stays discovery and contact: no booking, no payments.

## H34. Localization readiness (no languages added)

**What exists:**
- English strings inline in about 36 screen and component files (no string catalogue);
- dates and times formatted in Asia/Beirut explicitly (26 places), with en-GB and en-US formats;
- money through `money()` and `formatMoney`;
- about 20 hand-written plural ternaries;
- Lebanese phone normalization (`+961`);
- 15 left/right style properties.

**What English, French and Arabic would need:**
1. a string catalogue (i18next or expo-localization) and key extraction;
2. Intl plural rules in place of the ternaries;
3. a locale-aware date, time and money formatter, with the time zone kept per club (already the case);
4. replacing `left` and `right` with `start` and `end`, testing `I18nManager.forceRTL` builds, and mirroring icons;
5. layouts checked for about 30 % longer French strings;
6. Arabic sport names already stored in the catalogue (`name_ar`).

There is no architectural blocker. The cost is mostly the string extraction.
