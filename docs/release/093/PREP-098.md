# PREP-098: mobile preparation while the operator identity is settled (Aux, 22 Dec)

Nothing below changes any account, credential, build, update, store record or database.

## 1. Shared line
- `aux/097-staging-ota` `3dc29021`: Mobile checks and Website checks both green.
- It is Main's `75110714` plus three mobile-only commits (i18n rules, gap translation, plural fixes).
- Main is asked to fast-forward `prep/097-staging-candidate-2` to it.
- c5 `bc699b09` is unchanged on `release/closedtest`.

## 2. Arabic and c5: not by update
c5 cannot receive the Arabic interface by an over-the-air update. There are three reasons:
1. **The release guard refuses it.** `mobile-update.yml` publishes only when the update's native fingerprint equals an installed build's. c5 is `d86296ce` / `25230d0e`; the Arabic line is different.
2. **Expo would not stop it on its own.** The runtime version policy is `appVersion` (0.9.0 on both lines), so without our guard a c5 phone would accept the update. It would then fail on the missing native module (`expo-localization`). The guard is what makes this safe.
3. **Even text-only Arabic would be wrong on c5.** c5's Android manifest forbids right-to-left layout (`withLtrLayout`, `supportsRtl=false`), so Arabic would read in a mirrored-wrong layout. c5 also has no Arabic iPhone permission texts.

**Conclusion:** the closed test stays English. Arabic arrives with builds from the new line (staging 6/7, then the next closed-test or production builds). The app's own release control also keeps the closed-test channel English.

## 3. Native prerequisites: builds 6/7 complete, production build list
- **Builds 6/7 (staging):** complete; see STAGING-097 §4a. The Arabic iPhone permission texts are in `mobile/locales/ar.json`:
  - camera: «يستخدم MatchSlot الكاميرا فقط عندما تختار التقاط صورة ملفك الشخصي.»
  - location: «اسمح لـMatchSlot باستخدام موقعك التقريبي لإيجاد الأندية القريبة. لا يخزّن MatchSlot إحداثياتك ولا يرسلها إلى خوادمه. عند استخدام الخريطة، يتلقى مزوّد الخريطة معلومات عن المنطقة المعروضة.»

  **Approved by Paul (22 Dec)** and in the app exactly (`3d784c0e`).
  - camera: «يستخدم MatchSlot الكاميرا فقط عندما تختار التقاط صورة لملفك الشخصي.»
  - location: «يستخدم MatchSlot موقعك التقريبي للعثور على الأندية القريبة. لا يخزّن MatchSlot إحداثياتك ولا يرسلها إلى خوادمه. عند استخدام الخريطة، يتلقى مزوّد الخرائط معلومات عن المنطقة المعروضة.»

  The texts are now part of the native fingerprint (`fingerprint.config.js`): a wording change means a new build, never a silent mismatch. Staging fingerprints are now Android `d8e9b5fe`, iOS `166227eb`.

  **The location text matches the code:**
  - approximate accuracy only;
  - one reading, and only when the player taps "Near me";
  - no watching, no background;
  - the position is kept in memory and rounded to about 1 km for sorting by distance on the phone;
  - it is never sent to MatchSlot's server or to Sentry; only the yes/no choice is stored on the phone;
  - the map has no "your position" layer, so the map provider (OpenFreeMap) receives only the tiles of the area shown.

  Club owners placing their club's pin send the CLUB's coordinates, not their own position. That is a separate, deliberate action.
- **Before public launch, native, production build only:**
  - production bundle IDs with production push credentials (FCM file, APNs) and the push secret;
  - production sign-in return addresses;
  - Apple token revocation;
  - production Sentry environment.

  None of these needs anything in builds 6/7.

## 4. Developer accounts: CLOSED (Paul, 22 Dec)
MatchSlot launches under Paul's own name on his existing personal Apple and Google accounts. Nothing is to be converted, and the research is stopped. The Play closed-test requirement (12 testers, 14 days) therefore applies as planned.

## 5. Arabic review (automated checks, this pass)
- **Latin words left in Arabic texts:** none, apart from brand and app names (MatchSlot, Google, Apple, WhatsApp, Instagram, Facebook, Whish) and the support e-mail address.
- **English plural endings** ("s") passed into Arabic: fixed (2), with a test on the known cases. 17 other gaps that follow a word directly carry English suffix fragments (" · 2 no-shows", " by Rana"); since `a5f4c1be` those fragments are translated in turn, and a result that still holds English is shown whole in English (never mixed).
- **Not yet done:** a human read of all 3,147 texts (Paul; machine-quality Arabic) and a per-screen layout check on a phone.

### Arabic device checklist (shortest; staging build 6 or 7)
1. Profile → Language → العربية → Restart: Arabic, right to left; tabs and back arrow mirrored.
2. Courts: search a town, filters, map ↔ list; club page; pick a time; booking summary (price and "cancel free until …" readable, digits Western).
3. My bookings → open one → cancel dialog in Arabic; buttons fit.
4. Games: a game's detail and its chat. Your messages on the left, theirs on the right; text you type right-aligned.
5. A coach page → Request a lesson: day and time choice, request sent, My lessons shows it.
6. Club workspace (owner account): calendar day, a booking, take a payment (amounts with $), Team, Hours.
7. A club phone number and e-mail: the + in front, the address not broken.
8. iPhone in Arabic: the camera and location questions are in Arabic.
9. Profile → Language → English → Restart: everything English. Close and reopen twice: no extra restart.
10. Set the phone's own language to Arabic with the app on English: stays English.
11. Any screen with a back arrow in the header: the arrow points **right** (iOS and Android mirror their own back button in right to left).
12. Home: the slogan reads **FIND • BOOK • PLAY**. Coach workspace: a lesson shows its time as **17:00–18:30** (start first), and an amount as **$15**. The tab bar says **حسابي**, not cut off. In Calendar, the week buttons point outward: **السابق** on the right, pointing right; **التالي** on the left, pointing left.

## 6. Sentry: what a crash event holds (store declarations)
- **JavaScript errors** (most crashes) pass our filter. Messages are only known codes or our fixed texts. Addresses are route templates. There is no user, IP, request body, screenshot or view hierarchy.
- **Native crashes** are captured by the native SDKs and do **not** pass through our JavaScript filter. They carry:
  - a random installation ID (Sentry's own, not an advertising ID);
  - device model, OS version, app version;
  - language, time zone, memory and disk state;
  - the system's own error text and stack.

  `sendDefaultPii` is false on both native SDKs. System error text can in rare cases quote a file path or a system value; Sentry's server scrubbers (enabled) are a second layer, not a guarantee.
- **Store answers:**
  - **Play Data safety, "Crash logs" and "Diagnostics":** collected, not shared, not for advertising, linked to the installation, not to the account.
  - **Apple App Privacy, "Crash Data", "Performance Data":** not linked to identity, not used for tracking.

  This matches the code.

## 7. Store steps possible without the legal pages
**Possible now:**
- Play: app content questionnaire drafts (content rating, target audience, ads = none, data safety draft), store listing texts, screenshots from staging, internal-testing track set-up.
- App Store Connect: app record details, age rating, TestFlight test information, export compliance (uses only standard HTTPS encryption → exempt), reviewer notes.

**Needs the legal pages:**
- Play: the privacy policy URL field (required to publish any track), the account deletion URL.
- Apple: the privacy policy URL, and submission for external TestFlight review.

## 8. EAS allowance (unchanged)
- 2 builds for the c5 closed test (Android, iOS).
- 2 builds for staging 6/7.
- 1–2 spare.
- Production builds are later and need their own count.

## 9. Club management parity in the app (Paul, 22 Dec) and future improvements

In the shared candidate (`aux/097-staging-ota` `35c27482`; JS only; build 6/7 fingerprints unchanged, Android `d8e9b5fe`, iOS `166227eb`):
- club-side coach approval: Settings → Manage the club → Coaches (approve, decline, remove), using `club_coach_requests` and `decide_coach_club`;
- a walk-in's privacy removal: Customers → a walk-in → "Remove this customer's details". It uses `club_remove_guest_details` unchanged, with the same codes and safeguards as the website, plus a final can't-be-undone dialog. Managers and owners only;
- a player leaves a group lesson: `leave_lesson`. A real-database test proves the court booking and the other players are untouched.

Deliberately website- or admin-only:
- **Ownership transfer stays under MatchSlot administrator control for the initial release (Paul, 22 Dec).** The owner asks MatchSlot; the administrator verifies the identity of both people and the current ownership, then changes the owner on the website's admin pages (`admin_set_club_owner_by_email`, or the handover panel after an account deletion). Admin actions are not in the app (Paul's earlier rule).

**Future improvement (not a release blocker): self-service ownership transfer.** The database steps exist (0136/0151: owner requests to an existing member → recipient accepts → MatchSlot approves, 7-day expiry, one open transfer per club, no self-approval). Missing pieces:
- a read function, so the owner and the recipient can see a pending transfer and an administrator can list transfers;
- owner, recipient and administrator screens on the website, then the app.

That is Main's migration after s14, followed by both interfaces.
