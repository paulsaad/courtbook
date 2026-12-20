# Mobile code review for the closed test (Aux, 20 Dec 2026) — WP-A15 to A23, A27

Read at `614a0665` (the closed-test candidate). Each line names the file that proves it. "Verified" = read in code and
covered by an existing test; "Device" = needs a physical-device check, not claimed here. Fixes are on separate branches;
**none is in c4**.

## Defect register (mobile)
| # | Sev | Area | Finding | Evidence | State |
|---|---|---|---|---|---|
| D1 | S3 (S2 for coaches later) | Lesson chat | The keyboard covers the newest messages while typing: the game chat's 5–6 Dec fix (follow the bottom on `keyboardDidShow`) was never applied to `app/lesson-chat/[id].tsx`; its list also jumped to the end on every content change, even while reading older messages | code; 3 new tests, negative control fails without the fix | **Fixed** on `aux/094-lesson-chat-keyboard` `b5d50993` (next candidate). Not reachable by closed-test testers (no lessons) |
| D2 | High (process) | Release tooling | The closed-test app has **no OTA path**: `mobile-update.yml` offered live/pilot/staging only. Every fix during the test would need a paid build and a Google review | workflow | **Prepared** on `aux/094-closedtest-ota` (`7baab7d2`, `a108d3eb`): closedtest with the build's protections; tests + negative controls. Needs Main review, Paul GO, merge into release/closedtest after the build |
| D3 | — | Accessibility | (STORE-091 noted a stale screen-reader label on Home's "Find a coach" tile) | `app/(tabs)/index.tsx:178` now reads "Find a coach. Search coaches by sport, level, town and price" | **already fixed** in c4 |
| D4 | S3 | Testers abroad | Times are shown in the club's time (Asia/Beirut) without a label; Indian testers are 3½ h ahead | `lib/time*`, Main's 20 Dec finding | handout B1 explains. **Fixed** on `aux/095-next` `e583eb92`: club screen (`e583eb92`) and booking detail (`5c3cbe99`) game card (`e0a585ab`) and My lessons (`37e4a371`) show "Times are Lebanon time (now 14:05 there)" only when the phone's clock differs (10 tests; fingerprints unchanged). Lists (Bookings tab, Find a game) and lesson chat still unlabelled; website parity is Main's |
| D5 | S3 | Sign-in (Android) | After Google sign-in, the `matchslot://auth-callback` return may also reach Expo Router, which has no such route and no `+not-found`/`+native-intent` screen; a brief "unmatched route" could show before the sign-in screen finishes. Confirmed in code: expo-router subscribes to every incoming URL and navigates unless `redirectSystemPath` returns nothing (`node_modules/expo-router/build/link/linking.js` subscribe); `finish()` then `router.back()` may pop only the stray screen | `app/` had no `+native-intent.tsx` | **Fixed** on `aux/095-next` `4866bb2a` (+native-intent drops the auth return; Home on a cold start; 3 tests). Device: A17 row A4 on the closed-test build will show whether testers see it |
| D6 | Info | Crash diagnostics | Closed-test crash stacks are minified (source maps uploaded for staging only) | `eas-app-env.sh` | accepted; reproduce on staging |
| D8 | Missing (scope) | Coaching | **Player-initiated coach booking is missing** against spec v0.1 ("book a coach"; phase 4 test) | spec; `app/coaches/[id].tsx` has no request/booking action | Recorded (Paul, 20 Dec); plan for public launch in COACH-BOOKING-PLAN.md; not in the closed-test candidate |
| D9 | S3 | Booking | After a refused reservation (`slot_taken`) the club screen did not re-read its free times: the taken time stayed tappable until a pull or refresh | `lib/reservation.ts` exposes no refusal; club screen invalidated `day-slots` only on success | **Fixed** on `aux/095-next` `ec4108b5` (+ test, negative control). Testers in the race test may meet it: a pull refreshes |
| D10 | S4 | Wording | My lessons said "Find a coach in Coaches" (no such tab) | `app/my-lessons.tsx` | **Fixed** on `aux/095-next` `311b9cb4` (button to Find a coach) |
| D7 | Test gap | Test tools | No unit test pinned `isTestBuild` for the closedtest channel (logic correct) | `lib/testBuild.ts` | test added on `aux/094-hardening-tests` `af22ec55` |

No S1 or S2 product defect was found in the code read for the closed test.

**Next-version branch `aux/095-next`** (c4 + D1, D5, D7 test, D9, D10; JS only, fingerprints unchanged; not a candidate): ships only through a reviewed candidate (OTA on `closedtest` once that path exists, or the next build). **Isolated feature branch `aux/096-coach-requests`** (D8 app side) sits on top and needs Main's server stage.

## WP-A15 Authentication
- **Google:** PKCE (`lib/supabase.ts`), `skipBrowserRedirect` + `openAuthSessionAsync`; cancel/dismiss → silent;
  the return is read only from this app's exact address (`lib/authReturn.ts`: a staging return is never read by the live
  app), refused/expired told plainly, code format checked, single exchange (an exchanged code cannot be reused).
  Verified (authReturn tests).
- **Email code:** code sign-in only (no links in staging mail); throttled by Supabase (30/h staging).
- **Apple:** iOS only; Android has no Apple button dependency. Revocation server settings are an iOS/App Store item.
- **Sessions:** stored in the Keychain/Keystore (`expo-secure-store`, chunked: `lib/secureStorage.ts`); account change
  clears every cached query and bumps a cache generation so late answers for the old account are dropped
  (`lib/session.tsx`, `lib/cacheGeneration.ts`); closed accounts are signed out on the next check
  (`lib/accountClosing.ts`).
- **Environment separation:** `checkConnection` refuses any bundle/channel/database mismatch; tokens go only to the
  website of the database that issued them (F1, `closedTestServer.test.ts`). No token is logged (allowlist scrubber).
- **Deletion:** Profile → Account and privacy → Delete my account (`components/DeleteAccount.tsx`), server pipeline
  (Main). Apple revocation not configured on staging (iOS only; deletion still completes).
- Device: backgrounding during Google sign-in and network loss mid-exchange (A17 A4–A5).

## WP-A16 Booking integrity
- One reservation **token per attempt**, reused on every retry: a lost answer returns the same booking ("replayed"),
  never a second one (`lib/reserve.ts`, `reserve_quoted` 0130). A timeout is "uncertain", resolved by reading the
  booking by token, never assumed failed or successful.
- Price acceptance: the database books only at the quote the player accepted, else answers `price_changed`.
- Only named database refusals are final (`slot_taken`, booking window, limits); "Confirmed" is shown only from the
  server's answer. Double taps and navigation: the reservation store accepts **one unresolved reservation at a time**
  (`lib/pendingReservation.ts` `submit`: "blocked" while busy), and the button reads "Reserving…/Checking…/Check now".
- App restart with a reservation in flight: the attempt (token) is stored on the phone and re-checked on the next start
  ("uncertain" → read by token), so a booking made just before the app was killed is found, not repeated.
- Double booking is impossible server-side (exclusion constraint on court + time range); the race test is in the
  handout (optional, two testers) and in Main's rehearsals.
- Holds: 10-minute hold handled by the server; an expired hold is told in words (`lib/feePayment.ts`).
- Staff reservations, disabled courts, closed clubs: refused by the server with named errors; the app shows them.

## WP-A17 Games and chat
- Game chat: messages carry a phone-made id (a resend hits the primary key: never doubled), server order numbers
  (`seq`), de-duplicated merges, refusals in words; only members write, only while the game takes messages
  (`lib/chat.ts`, `chat.test.tsx`).
- Keyboard: game chat fixed 5–6 Dec (tests); **lesson chat D1**.
- Blocking and reporting from every message, player, game; blocked players' messages are hidden.
- Removed or declined players see the reason; private game details follow server visibility (RLS), and the cache is
  cleared on account change.

## WP-A18 Coaching scope (closed test vs public launch)
| Part | In the build | Testers | Note |
|---|---|---|---|
| Directory, search, filters, profile, prices, hours | yes | **use** | six test coaches |
| Contact (WhatsApp) | yes | **cannot** (no number, decision C1) | works for coaches with a number |
| Coach application, approval | yes | **must not** (real admin queue) | — |
| Workspace (Today, Calendar, Clients, Money, Profile), lessons, payments recorded, attendance | yes | not exercised | test coaches have no clients |
| My lessons, lesson chat (player) | yes | empty | D1 fixed for next candidate |
| **Player-initiated lesson booking** | **no** | — | **Gap against spec v0.1** ("book a coach", phase 4). The 17 Dec coaching plan left the booking model open; LAUNCH-094 §2 has the gap analysis. Not added to the frozen candidate |

## WP-A19 Profile photos
- Chosen photo shown as "not yet saved" until the server answers; success only on the server's acceptance
  (`components/ProfilePhoto.tsx`); cancel of camera or gallery sends nothing; camera refusal explained with the gallery
  still available; a failed upload keeps the old photo. Upload is a 640 px JPEG (memory and data friendly).
- Endpoint: the staging website (F1, verified by test; device row A9).
- Device: a low-memory Android with a large camera photo (A17 is mid-range; an older 3 GB phone among testers will tell).

## WP-A20 Notifications and crash diagnostics
- Closed test: no push permission, token or registration (`pushOn()` false on closedtest); Activity and the two
  header counts (notifications, unread conversations) come from the server (`ActivityBell.tsx`).
- Crash environments: staging / closedtest / production, pinned by the real-configuration test; live/pilot reporting
  off unless `LIVE_CRASH_REPORTING=on` (Paul verifies the variable; Aux cannot read it). Scrubber: allowlist only.
- Triage and OTA-vs-native rules: OPS-094 §5–§6.

## WP-A21 Club and staff workspace
- Every staff screen renders only for a club the server confirms (`useDesk`; `app/desk/(ws)/_layout.tsx` redirects
  otherwise); all writes are server-authorized (RLS / security-definer RPCs). A player opening a desk deep link
  (`matchslot://desk/...`) gets the entry screen, not club data.
- Invitations: `inviteLink` uses the server variant (F1) → `staging.matchslot.app/club-invite` for closedtest.
- Not exercised by testers (staff accounts are test fixtures, never given out). No new management features.

## WP-A22 UX, accessibility, devices
- Font scaling capped per text (`MAX_FONT_SCALE`), safe areas and keyboard handled by shared components
  (`KeyboardAware`, sheet insets), A17 layout tests exist (`a17Layout.test.tsx`).
- Layout direction is forced left-to-right (`plugins/withLtrLayout`): Arabic names display correctly inside LTR
  screens; there is no Arabic interface (not claimed anywhere).
- D3, D4 above. Device: smallest phone in the tester pool and largest font size (testers' reports).

## WP-A23 Performance and reliability (risks needing devices)
- Map (MapLibre) is the heaviest screen; list view is the default fallback. Images: 640 px uploads, cached reads.
- Offline: an offline banner and cached reads; writes refuse while offline (strict check before reserve/cancel).
- Not measured here (no device): cold start, memory on 2–3 GB phones, battery. Ask testers on day 10 (handout) and
  read Sentry `closedtest` for ANRs/crashes.

## WP-A27 Security and dependencies
- No secrets in app code or config (scan of `app/ lib/ components/ config/ app.json app.config.ts`); the bundle is
  scanned again on the real `.aab` (verify_aab). Service-role keys exist only in GitHub environments.
- Tokens in secure storage; no token or code in logs; diagnostics are fixed messages.
- `npm audit --omit=dev` (20 Dec): 26 **moderate**, 0 high/critical. All are build-time tooling (jest, glob,
  minimatch via Sentry's bundler plugin, expo fingerprint) except `css-what` via `react-native-svg`, which matters only
  when parsing untrusted CSS in SVG (the app renders its own icons). The suggested "fixes" are downgrades. **No action
  before release**; revisit at the next Expo SDK upgrade.
- Debug tools: off in store builds (`isTestBuild`); sample/e2e code excluded from release bundles
  (`check-release-excludes.sh`).
