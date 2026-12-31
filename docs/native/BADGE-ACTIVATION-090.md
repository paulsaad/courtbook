# App-icon unread badge: review, activation plan and device acceptance (Aux, 12 Dec; nothing activated)

Paul's requirement: the unread count must show **on the app icon itself**, not only on the Bell and Messages inside
MatchSlot.

## 1. What exists (0.8.0 code, unchanged in 0.9.0)

| Part | Where | What it does |
|---|---|---|
| The number | Server, `push_unread_count` (0124) | **Bell unread notices + unread conversations**, the same two counts the app shows. Computed by the server when it sends, never on the phone |
| Delivery | Server outbox (0124/0135) | On every change of that count, a data-only **sync** carrying `badge` and a per-account generation `g`. Every bind/heartbeat answer also carries `badge` and `g` |
| Writing it | `lib/push/tray.ts` | Applied only if `g` is newer than the last generation written for **this** account. Native writes run one at a time, in order (a slow write can't land after a newer one). A failed write leaves the generation free for retry. Generations are remembered per account across restarts |
| Clearing | `tray.ts` `clearRead` | A delivered notification leaves the tray once it is read **at its version** (notice rev, chat seq). A newer delivery stays |
| Accounts | `PushRoot.tsx` | Sign-in, sign-out and account switch reset the tray and badge to the current account. Another account's sync is ignored |
| Closed app | `PushRoot.tsx` `badgeTask` | Android: a background task applies syncs while the app is closed (best effort). iOS: the badge rides on the delivered notification |
| Switch | `lib/push/switch.ts` | **Off**: no permission request, no token, no registration, no listener, no badge. Off means `EXPO_PUBLIC_PUSH` unset in the build, and `push_delivery` off on the server |

Automated evidence today: 11 push suites, **191 tests**:
- `pushTray`: order, generations, failed writes, account changes, version-checked clearing;
- `pushLifecycleSequences`: sign-in, out and switch sequences;
- `pushOff`: off means nothing;
- `pushDiagnostics`, `pushRegisterNow` and `readRulesIntegration`.

On the server, Main's 0124/0135 suites (push token possession, outbox, generations).

## 2. Platform facts that decide what Paul will see

- **iPhone:** setting the icon number needs the person's notification permission with badges. Without it the write
  returns false and there is no badge. The badge also arrives inside delivered notifications.
- **Android (Galaxy A17, One UI):**
  - Since Android 8, the launcher marks the icon when the app has an **active notification**.
  - The default count is the number of notifications in the tray; an app can override it per notification (`setNumber`).
  - A developer on Samsung's forum reports that a count set by code does not show on One UI 4+ unless a notification is
    visible in the tray.
  - So on the A17 the icon count follows MatchSlot's notifications in the tray: reading something (which clears it from
    the tray) lowers it, and with **no** notification in the tray there is **no** icon badge, even with unread items. Not
    verifiable here; device rows BG-A3/A4 settle it.
- **Permission denied (both):** no badge on the icon. The Bell and Messages inside the app are unaffected.

## 3. Gaps and risks found in review (none is a code defect)

1. **Push off means badge off.** The icon badge cannot be activated separately: it needs the push permission, the
   registered device and the server's syncs. Activating the badge **is** activating push.
2. **Samsung count semantics** (§2) may differ from the in-app total when notifications were dismissed by swiping. This is
   to be confirmed on the A17. If it differs, the decision is between accepting tray-based counts on Samsung or adding
   `setNumber` on Android notifications (a server payload change: Main).
3. **Cross-device:** the count is the server's, so reading on the iPhone lowers the A17's icon at the next sync. The A17's
   tray entry for that item is removed by the sync's `clear` list.
4. **Delayed or out-of-order syncs:** handled by the generation check. An old sync never overwrites a newer number;
   its clear list still applies, version-checked (tests in `pushTray`).
5. **Privacy:** the icon shows only a number, never a name or a text. Another account's number never stays after a
   switch or sign-out (reset, tests in `pushLifecycleSequences`). Notification **texts** in the tray are a separate
   setting, covered by the push plan.

## 4. Activation sequence (each step needs Paul's authorization; none is done)

1. **Server:**
   - Main confirms 0124/0135 on staging and the outbox sender (the cron/worker) is configured.
   - `push_delivery` is turned on for staging only, through Main's reviewed workflow.
2. **Credentials:**
   - iOS: the ad hoc profile carries the Push capability (iOS #23 was built with it). **Not verified here:** that an APNs key is configured for the project in EAS. Paul confirms (expo.dev → credentials).
   - Android: the Firebase configuration file is expected as an EAS secret file. **Not verified here.** Paul confirms.
3. **Build:** a staging build with `EXPO_PUBLIC_PUSH=1`. This is a **new native build**: the push switch is read at build
   time, and an OTA can't turn it on.
4. **Device acceptance**, §5.
5. **Stop or roll back:**
   - turn `push_delivery` off on the server; syncs and alerts stop at once;
   - the installed build keeps working with Bell and Messages;
   - the badge keeps the last number until the next sign-in or a heartbeat with push off resets it.
   - To remove the badge on a phone: sign out and in.

## 5. Physical-device acceptance rows (A17 = Alpha, iPhone = Bravo; fixtures as in the C8 campaign)

| Row | Do | Expected | Blocks |
|---|---|---|---|
| BG-1 | After the push build: make a booking (the first moment the app asks) | The system question appears once, then, not at launch. Allow on both | yes |
| BG-2 | Bravo sends Alpha 2 chat messages in one game and 1 in another; Staff cancels one of Alpha's bookings | A17 icon: a badge; the Bell 1 and Messages 2 inside the app. **Record what the A17 icon shows** (number or dot) | yes |
| BG-3 | iPhone: Alpha's count in the same state (Alpha signed in on the iPhone) | Icon number = Bell + unread conversations = 3 | yes |
| BG-A3 | A17, app **closed** (swiped away): Bravo sends one more message | The tray shows it; the icon count goes up | yes |
| BG-A4 | A17: swipe the tray notifications away **without** opening them | Record the icon (Samsung may drop the badge). The in-app counts are unchanged | no (decision) |
| BG-4 | Open the app on the iPhone and read one chat | Within about a minute both icons drop by one. The A17 tray entry for that chat is gone | yes |
| BG-5 | App open on screen; Bravo sends a message | The in-app counters update. The icon matches when the app is put in the background | no |
| BG-6 | App in the background 5 minutes; Staff cancels another booking | The icon goes up without opening the app | yes |
| BG-7 | Airplane mode 2 minutes; meanwhile Bravo sends 2 messages; airplane off | The badge catches up to the right total; never goes down then up wrongly | yes |
| BG-8 | Sign out Alpha on the A17 | The icon badge disappears; no MatchSlot notification of Alpha's left in the tray | yes |
| BG-9 | Sign in Charlie on the A17 | Only Charlie's count, never Alpha's, even briefly | yes |
| BG-10 | iPhone: Settings → MatchSlot Staging → Notifications → Badges off; then a new message | No icon badge. Inside the app the counts still work | yes |
| BG-11 | A17: deny the permission (fresh install or Settings) | No badge, no tray notifications. In-app counts work; no repeated asking | yes |
| BG-12 | Read everything on both phones | Both icons clear (0, no badge) | yes |

Evidence per row: a screenshot of the home screen icon and of the in-app counters. Main checks `push_outbox` for the
syncs of BG-2–BG-12 (read-only).

## 6. Decisions (12 Dec)

- **Samsung: native behaviour, decided by Paul (recommended).** The A17 shows what One UI shows for MatchSlot's tray
  notifications. No `setNumber` change, no launcher-specific code, no extra dependency. BG-A4 therefore records
  rather than blocks.
- **The permission moment** stays as it is (after the first booking, after posting or joining a game, or from
  Profile → Notifications; the system question directly). No change in this round.

## 7. 0.9.0 push and icon-badge qualification (prepared; nothing activated)

**A. Automated, on the 0.9.0 code (run 12 Dec on `aux/090-p7-followups`, from p7 `e79a6256`):** 15 suites, **306 tests, all pass**:
- the push suites: device, payload, token proof, taps, tray/badge, lifecycle, register, screens, off, off-screens, diagnostics;
- `readRules`;
- `buildGuard` and `otaGuard`.

**B. Gates that keep push off until it is authorized (0.9.0):**
1. `config/buildGuard.js` refuses a build with `EXPO_PUBLIC_PUSH=1` unless `release/requirements.json` has
   `"approvedFeatures": { "push": true }`. That file changes only by a reviewed PR.
2. `scripts/ota-guard.mjs` runs the same build guard on the EAS environment an **update** would use. An update carrying
   `EXPO_PUBLIC_PUSH` or `EXPO_PUBLIC_FEE_PAYMENTS` is refused unless `requirements.json` approves that feature,
   exactly as for a build. A switch whose value is hidden from the check is refused too. (The 0.8.0 tree has no such guard; see `OTA-080-CORRECTION-PROCEDURE.md` step 0a.)
3. Server: `push_delivery` off. While it is off, device registration is refused and nothing is sent.

**C. Prerequisites still open (from `release/requirements.json` and §4):**
- **Android notification small icon:** C, approved by Paul 13 Dec, configured on `aux/090-push-approved` (not merged). Options A/B/C are in `docs/native/img/notification-icon-options`
  for Paul's choice.
- **Server push sender** (Main's push worker on staging): not activated.
- **Credentials, unverified here:** the APNs key in EAS (iOS) and the Firebase file in EAS (Android).

**D. Activation order** (each step authorized separately; none done):
1. Paul chooses the notification icon (C).
2. A reviewed PR sets `approvedFeatures.push` to true and adds the icon.
3. Paul confirms the credentials (C).
4. Main turns on staging `push_delivery` and the sender.
5. A staging build with `EXPO_PUBLIC_PUSH=1` (a new native build).
6. Device rows BG-1–BG-12 (§5) on both phones.
7. Rollback: server `push_delivery` off (immediate), then a build without the switch.

**E. Device rows:** §5, unchanged. BG-A4 (Samsung after swiping notifications away) records the native behaviour; it does not block.
