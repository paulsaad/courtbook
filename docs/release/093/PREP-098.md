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

  Paul to approve the wording. A wording change before the production build is free; after it, it needs another build.
- **Before public launch, native, production build only:**
  - production bundle IDs with production push credentials (FCM file, APNs) and the push secret;
  - production sign-in return addresses;
  - Apple token revocation;
  - production Sentry environment.

  None of these needs anything in builds 6/7.

## 4. Developer accounts: personal → organization (research only)
| | Apple | Google Play |
|---|---|---|
| Possible in place? | Yes, by request to Apple Developer Support | Yes: Play Console → Account details → About you → Change account type |
| Needs | a legal entity, D-U-N-S of that entity, the founder/co-founder as requester, business documents on request | fully verified personal account; organization website verified first; a NEW organization payments profile (the personal one can't be reused); D-U-N-S; email/phone OTP; identity checks |
| Delay | reports of days to many weeks, with slow support | website verification + profile verification; wait 72 h after the change before submitting new apps |
| Reversible? | — | no (organization → personal needs a new account) |
| App identifiers, signing | same team: bundle IDs, certificates, profiles stay with the team (Team ID unchanged in reported conversions); the seller name may not change by itself | same account: apps, package name `app.matchslot.mobile`, Play app signing key and history stay |
| EAS | no change expected (same Team ID, same Play account); Expo credentials stay valid | no change |
| Closed-test work | preserved | preserved (tracks, testers, listing stay with the app) |
| 12 testers / 14 days | n/a | Google's rule is written for **personal accounts created after 13 Nov 2023**; organization accounts are described as exempt by every secondary source, but Google's own pages do not say whether a converted account is released from a test already required. Treat as unconfirmed; ask Play support before relying on it |

**Prerequisite for both:** the legal operator (the entity question Main and Paul are settling) must exist and have its own D-U-N-S. The D-U-N-S itself is free from D&B, but issuing one can take time.

**Recommendation:** don't convert before the closed test. Conversion keeps everything, so the closed test can start on the personal account. Convert once the entity and its D-U-N-S exist, before production access.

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
