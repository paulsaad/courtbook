# Native 0.9.0: production readiness, store preparation, product decisions, layout audit (11 Dec — Aux)

Status words: **done** (evidence named), **ready** (built and tested, not activated), **blocked** (needs the named
thing), **open** (work or decision missing). Nothing here was activated, submitted or deployed.

## A. Production-readiness register (WS50)

### A1. Initial pilot, no online payments
| Requirement | Status | Evidence | Blocker / dependency | External config | Paul's authorization |
|---|---|---|---|---|---|
| Production identity (MatchSlot, `app.matchslot.mobile`, store profile, live database) | ready | build guard: profile↔variant↔database↔identifiers (#408, 38 tests); credentials check (#407) | first live-database 0.8.0/0.9.0 migrations | App Store / Play app records (exist for live) | live build go |
| Production database at the app's stage | blocked | stage compatibility at 0149: MISSING 0 (native) | 0.9.0 migrations applied and recorded; first owners assigned right after 0140 (Main §5) | — | each migration row |
| Authentication (email, Apple, Google) | done for 0.8.0 | candidate 9 suites; B1 on devices | — | provider settings unchanged | — |
| Booking, cancellation | done (0.8.0) | B1–B7 on devices; S1 qualification 42/42 both doors (#424) | S1 (row 17) | — | S1 phrase |
| Privacy, account deletion | done (0.8.0) | privacy manifest 6/6 on the integrated tree; deletion suites | P-PRIV decision (Device ID linkage, §2a store package) | App Store Connect answers | P-PRIV |
| Store declarations | open | §B below | text updates for 0.9.0 club mode | — | review of the texts |
| Signing | ready (staging verified on device #23) | eas-credentials-check (35, six mutations) | live App Store set to be checked by the checks-only run | Apple/EAS credentials | checks-only run (#407, waits for reviewer) |
| Runtime compatibility | ready | runtime = app version; fingerprint gate; OTA gates (WS7) | — | — | — |
| Online payments disabled | done | build guard + OTA guard refuse the switch; release bundle scan | — | — | — |
| Push disabled | done | same; server push_delivery off (0135) | — | — | — |

### A2. Push activation (later)
| Requirement | Status | Notes |
|---|---|---|
| Native capability (aps-environment, FCM config) | ready | in the staging profile (#23); live profile to be checked |
| Token registration safety, account binding, device ownership | done server-side (0124/0131/0135), app code present but off | candidate 9 suites |
| Logout, deletion, token movement | done (forget_push_device on launch/resume/sign-out) | O4i/O4j |
| Server delivery controls | ready (push_delivery switch) | Main |
| Permission prompt in context | ready, off | askForPushAtMoment |
| Release approval | **blocked** | `approvedFeatures.push` + removing EXPO_PUBLIC_PUSH from forbiddenBuildEnv in requirements.json, store Device ID "linked" answer, new native build |

### A3. Online payment activation (later)
| Requirement | Status | Notes |
|---|---|---|
| Provider, hosts | **blocked** (provider not approved) | payment-host rule shared by app, guard, website |
| Redirect, verified status, late payment, refund status, interrupted transaction | ready in code (M12), off | payments suites |
| No duplicate financial operation | done (idempotency by request id, server) | |
| Release approval | **blocked** | requirements.json approval + hosts + Paul |

### A4. Broader launch
| Area | Status | Notes |
|---|---|---|
| Monitoring | partly (Sentry staging only) | live crash reporting is a decision |
| Support | open | in-app "Report a problem" exists |
| Accessibility | partly | component checks; VoiceOver/TalkBack on devices: §D checklist |
| Performance | measured on a computer only | phone measurements: §D checklist |
| Store compliance, version management, update compatibility | §B, OTA doc | |

## B. Store submission preparation (WS51) — nothing submitted
| Item | Current | 0.9.0 note |
|---|---|---|
| App name / identity | MatchSlot (approved brand); staging "MatchSlot Staging" | unchanged |
| Bundle / package | `app.matchslot.mobile` (live), `.staging` | unchanged |
| Logo, icon, splash | approved artwork, checked by `check-store-artwork.mjs` | unchanged |
| Descriptions, screenshots | to write | screenshots must come from real devices, not the web render |
| Privacy policy, deletion info | `/privacy` draft-marked; deletion in app and `/delete-account` | final legal text pending (Paul + legal) |
| Data collection (Apple §2 / Google §3) | as store-package.md at the integration base | **proposed text changes (not applied):** Contact Info Name/Phone "why" to add *guest name and phone entered by club staff for a walk-in*; Other User Content to add *private staff notes on a booking (club staff only)*; Purchase History to add *payments recorded at the club desk*. No new data type, SDK or permission |
| Tracking | none | unchanged |
| Permissions | Sign in with Apple; location only with #20 | club mode adds none |
| Test account for review | to prepare | a reviewer account must not be a real club's staff; a demo club with sample bookings on the live database is a decision |
| Review notes | to write | say club mode appears only for confirmed club staff |
| Version / build | 0.9.0, build numbers by EAS autoIncrement | |
| Supported devices | phones (iPhone, Android); tablet layout not verified | §D |
To verify later: whether Apple counts staff-entered guest phone numbers as "collected from the user" (they are about
non-users) — documented as uncertain, not invented.

## C. Product decision register (WS53)
| # | Decision | Current behaviour | Recommended | Main alternative | Blocks release? |
|---|---|---|---|---|---|
| D-SH1 | Money collected exceeds a shortened booking's new price | refused, nothing changes | keep refuse | refund due settled by the owner | no |
| D-RS1/RS2 | Reschedule proposal validity; holding the time | 24 h, never past starts; nothing held | keep | hold the time (blocks other players) | no |
| D-RS4 | Telling the player about a proposal | in-app banner + booking card (push off) | keep until push | push notice | no |
| D-BN1 | Staff note retention | 400 days after the booking; erased at account closure (pipeline wiring is Main's follow-up) | keep; wire the closure erase before release | shorter | **yes** until the closure erase is wired |
| D-N1 | No-show undo window | 24 h | keep | — | no |
| P-PRIV | Device ID "not linked" for the push-off binary | proposed | as proposed | declare linked now | yes (store answers) |
| Owners | First owner per existing club after 0140 | no owner until assigned; owner-only money/refunds unusable | assign at migration time | — | yes (release order) |
| Late arrival attribution | who registered is stored, not shown | show it when the server returns it | Main adds `arrived_by_name` | — | no |
| Reviewer account | how Apple/Google review club mode | not prepared | a demo club | hide club mode from review | before submission |
Settled and not reopened: same-day late arrival (10 Dec), hours/closures on phone and website (10 Dec), sample mode
never in public builds (review 10 Dec).

## D. Route-by-route layout audit and device checklist (WS37)
Evidence types are kept apart:
- **Component evidence (automated, jsdom/React Native test renderer):** every desk screen renders with sample data;
  roles, labels and states (desk suites 209+, deskReview10Dec, a11y journeys in 0.8.0).
- **Web-rendered visual evidence:** the earlier screenshots (`club-mode-a17-10dec.png`, `club-mode-ip11-10dec.png`)
  are the web export at the phones' sizes. They are NOT native screenshots.
- **Native emulator evidence:** none in this campaign (no emulator in this environment).
- **Physical-device evidence:** Paul's 0.8.0 results only (B1–B7); club mode has never run on a phone.

What only a phone can prove, and Paul's checklist for the first 0.9.0 staging build (about 30 minutes, A17 and iPhone 11):
1. Club entry: Profile → Club workspace appears only for the staff account; back to player mode in one tap.
2. Calendar: 8+ courts scroll sideways and down smoothly; cards readable; the green "now" line across the courts; a closed period shows "▨ Closed".
3. Booking screen: arrival, late arrival (after the end), notes typing with the keyboard up (field not hidden).
4. Money: collect with the number pad; the amount field and the confirm button stay visible with the keyboard.
5. Hours & closures: add a period and a special day; the check lists affected bookings.
6. Large text (system font at maximum): calendar cards, booking screen and Money: nothing cut off.
7. VoiceOver / TalkBack: a calendar card reads "court, time, state, name"; Money confirmation reads the amount.
8. Safe areas: notch and Android navigation bar never cover a button (calendar, booking, Money).
9. Rotate the phone on the calendar (if rotation is allowed) — or confirm it stays portrait.
10. Back gesture from every desk screen returns to the previous one; never into another club after switching.
