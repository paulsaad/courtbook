# Mobile reviews WS6–WS9 and WS11 (Aux, overnight 22–23 Dec 2026), on the frozen staging candidate `8ae85736`

## WS6: Arabic quality
**How it was checked**
- The candidate was rendered as a browser build at 360×780, with `<html dir="rtl">` and the browser language set to Arabic. The browser build can't restart into React Native's own RTL, so `dir=rtl` approximates it.
- The harness's copy of the build had its release control set to "offered" (on the web the update channel is not `null`). The app source was not changed for this.
- 13 screens were photographed: players, coaches, the coach workspace, messages, profile.
- Each screen's text was scanned for remaining lower-case English words.
- Not covered here: the phone's own RTL restart, keyboards, the native permission dialogs. Those are in PREP-098 §5, on builds 6/7.

**Found: 9 sentences still in English. All are fixed on `aux/098-arabic-fixes` `30ab8531`** (JS only; fingerprints remain Android `d8e9b5fe` / iOS `166227eb` after a clean `npm ci`; jest 4442; i18n tests +3):

| Screen | Was | Now |
|---|---|---|
| Coach money | "Still owed $165 · 6 payments" | ما زال مستحقاً $165 · عدد الدفعات: 6 (whole sentences for 0, 1 and N) |
| Coach lesson | "(cash)": the raw method code | (نقداً) |
| My lessons | "… with Rami Haddad" | … مع Rami Haddad |
| Messages | "… · with Rami Haddad" after an Arabic date | … · مع Rami Haddad |
| Profile | "Signed in as coach@…" (the address blocked the sentence) | مسجّل الدخول باسم ⁦coach@…⁩, with the address isolated |
| Coach page, register-coach | "60 min"; register-coach showed the sport **code** | 60 دقيقة; the sport's name |
| Coach list, coach page, club coaches | "Padel, Tennis · Beginner, Intermediate" | بادل، تنس · مبتدئ، متوسط (one name at a time, Arabic comma) |
| Coach list, coach page, courts list, map card | "$45/h" | $45 للساعة |
| Lesson chat title | "Padel · 23 كانون الأول 17:00" | بادل · … |

- **Correct as they are:** names, clubs, places, bios, qualifications and chat messages (people's own text); Western digits; Levantine month names; the week-navigation chevrons pointing outward in RTL; your own chat bubbles on the left, as in mirrored messaging apps.
- **Decision for Paul:** `30ab8531` is off the frozen candidate. It can go into builds 6/7 if the candidate is moved to it before building, or reach builds 6/7 later as a compatible update (same fingerprint).
- Screenshots: sent to Paul with the overnight report (`arabic-review/`).

## WS7: Coaching
- **App ↔ website RPC parity:** the coaching functions match. Reschedule is `update_lesson`, availability is `coach_free_times` plus hours. The website's `coach_availability` and `my_coach_id` have app equivalents.
- **Real-database tests at s14** (`LOCAL_DB=club090_aux`, 8 suites, **87/87**). The invariants they prove on Postgres, not in the UI:
  1. a request accepted by the coach becomes a lesson, and the player's time is blocked in the same transaction;
  2. two coaches moving group lessons that share players at the same moment are serialised (ordered locks), with no deadlock and no double booking;
  3. leaving a group lesson never touches the court booking or the other players (booking row byte-identical);
  4. club-side coach decisions: only managers and owners; outsiders see nothing; a repeated decision gives `changed`;
  5. walk-in removal: only ticked, finished walk-in bookings; refusals change nothing; a resent attempt never removes twice.
- **Screen tests:** the coaching, lesson, leave-lesson and walk-in-removal suites, 159 passed. **No frontend workaround hides a backend rule:** every refusal shown comes from the server's code.

## WS8: Club-management parity: what the website has and the app does not
Website staff functions with no app call:

| Gap | Website | Weight |
|---|---|---|
| The owner's view of **every open cash drawer**, and closing another member's drawer (`club_open_drawers`, `owner_close_cash_session`) | Money | **meaningful** for owners with several staff; the app has "my drawer" only |
| Owner money corrections (`owner_money_entry`) | Money | meaningful, infrequent |
| **Cancelled bookings** list in the day view (`desk_cancelled_bookings`) | Calendar | useful |
| Closing the club permanently (`close_club`) | Calendar / settings | rare; the app closes courts and the club for a time |
| Payments list, summary, balances and refunds due (`payments_*`, `club_balances`, `refunds_due`) | Payments | **only relevant once online payments are on** (off everywhere) |
| Setup preview (`club_setup_preview`) | Setup | onboarding helper |

- `desk_booking`, `desk_occupancy`, `desk_walk_in_landed`, `staff_book` and `club_common_duration` are the website's own plumbing; the app books walk-ins through its own calls.
- Ownership transfer stays with the administrator (Paul, 22 Dec).
- **Proposal:** the owner drawers and the cancelled-bookings list after builds 6/7, as a compatible update. Payments only with online payments.

## WS9: Reliability and data on the phone
**Test coverage in `mobile/__tests__`** (files that name the situation):
- offline: 53;
- duplicate taps or in-flight guards: 36;
- expired or signed-out sessions: 67;
- background and resume: 38;
- lost answers and idempotent requests (`p_request`): 33;
- uploads: 15;
- slot taken or conflicts: 38;
- concurrency: 18.
- **Concurrent reservations are refused by the database's exclusion constraint**, proven on the real database (CR-3 and booking suites).

**On the phone:**
- Sign-in tokens are kept in SecureStore (Keychain / Keystore, chunked).
- The desk keeps an offline cache in SecureStore, indexed and cleared on sign-out ("forget on phone").
- Location is never stored or sent (rounded and kept in memory only).
- Crash reports are rebuilt from an allowlist: no user, e-mail, name, IP or request body; URLs are scrubbed to function names; `sendDefaultPii` is false on both SDKs.
- **Nothing new found.** Device-only items (slow networks, backgrounding mid-upload) stay in the device checklists.

## WS11: Release safeguards after the 22 Dec incidents
| Risk | Safeguard now | State |
|---|---|---|
| The runner resolves another app than the profile (c5) | identity gate before every build, in checks-only too; the Build step exports `EAS_BUILD_PROFILE`; the update workflow already did | **in c6 and in the staging candidate** |
| A wrong profile reaching a paid build | the gate runs before "Build" and refuses; a negative control was proven | in place |
| Signing key not the intended one | `verify_aab` compares the certificate with the expected SHA-256 before any upload; the build log names the keystore | in place. **Proposal:** the workflow also refuses when the log's keystore name differs from the profile's expected one |
| Duplicate dispatches (#43/#44, #50/#51) | rule (Paul, 22 Dec): only Aux dispatches builds, and posts the run IDs first; Paul approves only those | operational. **Proposal:** a step that refuses a second run of the same app, platform and ref while one is in progress. A workflow change, for a future candidate, with Paul's OK |
| Build and update channels confused | per-app EAS environment and channel; closed-test updates only from `release/closedtest`; fingerprint must match an installed build; `checkConnection` at run time | in place |

No frozen branch was changed for these proposals.
