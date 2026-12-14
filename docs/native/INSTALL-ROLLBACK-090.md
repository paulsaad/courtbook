# MatchSlot 0.9.0 on the test phones: upgrade, check, roll back (Aux, 15 Dec, WS12)

**For Paul. Nothing here may be done before the builds are authorized and made.**

The phones today:
- **Galaxy A17:** MatchSlot Staging 0.8.0, Android build 3 (run 21).
- **iPhone 11:** MatchSlot Staging 0.8.0, iOS build 4 (run 23).
- **Both:** the 0.8.0 update you published on 12 Dec (run 68, `31002d48`: date rollover and payment wording).

The 0.9.0 builds will be **Android build 4** and **iOS build 5**.

Legend:
- ✔ = shown by existing evidence (tests, configuration, logs).
- 📱 = can only be confirmed on the phone, during installation.

## 1. Before you upgrade (2 minutes per phone)

1. Open MatchSlot Staging. Look at **Home** and **Bookings**. Nothing may say:
   - "We couldn't confirm your booking yet…"
   - "Checking whether your booking went through…"
   - "Your earlier booking isn't confirmed yet…"

   If one of these shows, stay online with the app open until it changes to a booking or to "Your booking didn't go through".
2. If you are signed in as staff: open the **club workspace overview**. There must be no red row saying "… payment(s) not confirmed", "… walk-in(s) not confirmed" or "Payments are paused on this phone".
   - If there is one, tap it and press **Check**.
3. Note which account you are signed in with.

Why: the upgrade keeps these records (✔ same storage keys in 0.9.0). A rollback on Android deletes them (section 4).

## 2. Upgrade (5 minutes per phone)

| Step | Galaxy A17 | iPhone 11 |
|---|---|---|
| Get it | open the EAS install link for **Android build 4** (staging) | open the EAS install link for **iOS build 5** (staging) |
| Install | download the APK → Install → "Update" (no uninstall) | Install; the existing app is replaced (no delete) |
| Why no uninstall | same package `app.matchslot.mobile.staging`, same EAS keystore, higher versionCode ✔ | same bundle id, same ad hoc distribution, the phone is already registered ✔ |

If the phone refuses the install, **stop**. Screenshot the message and send it. Do not uninstall.

## 3. After the upgrade: is it the right app? (3 minutes per phone)

| Check | Expected | Evidence |
|---|---|---|
| Name and icon | "MatchSlot Staging", STG icon | ✔ configuration; 📱 look |
| Profile → bottom rows | App "MatchSlot Staging (test database)", **version 0.9.0**, **build 4** (Android) / **5** (iPhone), channel **staging** | ✔ configuration; 📱 read |
| Still signed in | the same account as before, no sign-in screen | ✔ same session storage; 📱 confirm |
| Your data | your bookings, games and messages are there (they live on the server) | ✔ server data; 📱 look |
| Your choices | saved areas and list/map choice kept | ✔ same keys; 📱 look |
| Right backend | the STAGING mark; a staging test account works | ✔ the app refuses to start on a mismatched database |
| No old update | the 0.8.0 update of 12 Dec is **not** applied to 0.9.0 (runtime 0.8.0 ≠ 0.9.0) | ✔ runtime policy |

**Compatibility with the upgraded backend:**
- 0.9.0 is qualified only against the database at 0149 (draft 0144 last). Install it only **after** staging is promoted.
- The 0.8.0 app keeps working during and after the promotion: Main's matrix shows 0 failures for the 0.8.0 app at every stage 0136–0149 ✔.

If anything differs: screenshot the Profile rows and the screen, and stop.

## 4. Rollback (only if 0.9.0 must be removed)

No over-the-air update can bring 0.8.0 back, because 0.9.0 has runtime 0.9.0. Rollback means installing the 0.8.0 build again. The database is **not** rolled back: the 0.8.0 app works with it ✔.

**Before any rollback, repeat section 1 on 0.9.0.** Wait until nothing is unconfirmed.

**Galaxy A17:**
1. Android refuses a lower build over a higher one. Uninstall MatchSlot Staging first (long-press the icon → Uninstall).
2. Uninstalling **deletes what the app keeps on the phone**:
   - your sign-in (you will sign in again);
   - saved areas and the list/map choice;
   - any record of a reservation, walk-in or desk payment whose answer had not arrived.

   Bookings, games, messages and payments themselves are on the server and are not lost.
3. Install Android **build 3** from its EAS page (run 21). On its first or second start it downloads the 12 Dec 0.8.0 update.

**iPhone 11:**
- Install iOS **build 4** from its EAS page (run 23).
- If iOS refuses because a newer build is installed, delete the app first. The same consequences and the same check as Android apply.
- 📱 Whether iOS replaces the newer build without a delete is not known until tried.

**JavaScript-only fault in 0.9.0 (no native change):** the update workflow's `rollback-to-previous` on the staging channel, under its own separate authorization. It needs no reinstall.

## 5. What only the phones can show (📱)

- The install dialogs.
- That the sign-in survives the upgrade on each phone.
- The Profile rows.
- Whether iOS accepts the older build over the newer one.
- Everything in `PHYSICAL-ACCEPTANCE-090.md`.

These cannot be confirmed before the builds exist. They are the reason for the installation, not a reason to delay it.
