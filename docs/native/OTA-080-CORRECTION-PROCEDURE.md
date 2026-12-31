# 0.8.0 staging update from #448: exact procedure (Aux, 12 Dec) — **PUBLISHED 12 Dec, 20:55 UTC**

> **Outcome (13 Dec record).** Preflight run #67 ([49024288194](https://github.com/paulsaad/courtbook/actions/runs/49024288194)) and
> publication run #68 ([49024764595](https://github.com/paulsaad/courtbook/actions/runs/49024764595)) both succeeded, from `build/080-c9` `31002d48`, channel staging,
> EAS environment development, runtime 0.8.0. iOS update `01a26c09-fb5e-75c4-8f67-1791a262eabc` (group `58c96d89`); Android update
> `01a26c0a-e0d8-705b-b6ef-716d94f20f3e` (group `53e289d5`). Fingerprint gate: iOS `5065f50d` and Android `376eae5b` each matched 1
> staging build. Pre-checks: Paul confirmed that the EAS restrictions were preserved and that the push and online-payment variables were absent; the Expo builds were verified.
> Both phones show **Code: Update**: Android 0.8.0 build 3, iPhone 0.8.0 build 4. Rollback (§ below) was not needed.

**What it sends:** `fix/080-ota-corrections` at **`31002d48`** (#448): the date rollover fix (`c187d389`) and the
payment-disabled wording (`3028d912`). JavaScript only.

**Who receives it:** the staging app (MatchSlot Staging) on channel `staging`, runtime `0.8.0`. That is exactly:
- Android #21: EAS `0455223e-eaad-4920-8e6b-b62853484846` (run 48601529312);
- iOS #23: EAS `2a7d92d8-0dbe-4412-a5f3-ed38f1baec31` (run 48631115206).

Both are from `build/080-c9` `b4a7498d`. No other build has runtime 0.8.0 on that channel: #22 failed, and #18 and
earlier are 0.7.0 or older.

## 1. What was verified (Aux, read-only)

| Item | Result |
|---|---|
| Content | `31002d48` descends from `b4a7498d`. It differs only under `mobile/` (16 files); the workflow and its scripts are byte-identical to the builds' branch |
| Runtime | `appVersion` policy, app version 0.8.0 → runtime **0.8.0** (same as both builds) |
| Native fingerprints, as the workflow computes them (`expo-updates fingerprint:generate`, `APP_VARIANT=staging`) | Locally: Android **`376eae5b…`**, iOS **`5065f50d…`**, **identical at `b4a7498d` and `31002d48`** (CI's Android value may differ in absolute terms: the Firebase file path is a CI/EAS variable; equality is what counts). Combined: live `b1e083cb`, staging `f9a193d7` (the installed builds' recorded value) |
| Tests on `31002d48` | jest 2709/2709; tsc; check:shared; check:bundle iOS+Android; player journeys at 080t: 147 passed, 0 failed, 6 skipped; CI green including stage-compat |
| Production cannot receive it | The workflow refuses the `live` and `pilot` apps unless the run is from `main` (`secret-guard.sh eas-target`, before any secret is used). This run is from `fix/080-ota-corrections`, so only `staging` can pass. `staging` maps only to GitHub environment `eas`, EAS environment `development` and channel `staging` (`eas-app-env.sh`), and the job re-checks that pairing (`eas-in-job`). The live app's channels (`preview`, `pilot`) are never named by this run |
| Push and online payment stay OFF | Both switches are read from the JavaScript bundle (`EXPO_PUBLIC_PUSH`, `EXPO_PUBLIC_FEE_PAYMENTS`). **This 0.8.0 workflow has no gate for them** (the 0.9.0 tree's `ota-guard.mjs` came later). The update takes EAS `development` variables, so step 0a is required. Behind it, the server: `push_delivery` off refuses device registration, and native payments answer 503 |

**Gaps that only Paul (or Main) can close, read-only:**
1. **Branch rule:** I cannot read the `eas` environment's allowed branches. If `fix/080-ota-corrections` is not allowed,
   step 1 stops at once with "not allowed to deploy to eas", and nothing runs. Then choose one, **each a separate
   authorization**:
   - (A) Paul adds the branch `fix/080-ota-corrections` to *Settings → Environments → eas → Deployment branches*, and removes it after step 4;
   - (B) fast-forward `build/080-c9` from `b4a7498d` to `31002d48` (no settings change; the builds' branch then records what the phones run). That is a merge-like action.
2. **Which builds match:** the workflow's gate proves that *some* finished staging build has these fingerprints. It does
   not pin #21 and #23. Step 0b closes that by looking at the build list.

## 2. Procedure (nothing below is authorized yet)

**0. Read-only checks, right before step 1 (Paul):**
- **0a.** expo.dev → courtbook → **Environment variables** → environment **development**. Confirm **none** of these exist:
  `EXPO_PUBLIC_PUSH`, `EXPO_PUBLIC_FEE_PAYMENTS`, `EXPO_PUBLIC_PAYMENT_PAGE_HOSTS`, `EXPO_PUBLIC_E2E`, `E2E_BUILD`. Take a screenshot. If any exists: **stop**.
- **0b.** expo.dev → courtbook → **Builds**, filter channel `staging`. The finished builds with version 0.8.0 are exactly
  `0455223e…` (Android) and `2a7d92d8…` (iOS). Take a screenshot. Any other 0.8.0 staging build: **stop** and tell me.
- **0c.** Main confirms (read-only) that staging's `push_delivery` is **off**.

**1. Check (publishes nothing):**
- Open <https://github.com/paulsaad/courtbook/actions/workflows/mobile-update.yml> → **Run workflow**.
- Inputs:

  | Field | Value |
  |---|---|
  | Use workflow from | `fix/080-ota-corrections` (or `build/080-c9` if option B was chosen) |
  | action | `check` |
  | app | `staging` |
  | platform | `all` |
  | group | empty |
  | message | empty |
- The run waits for approval of environment `eas`: approve it.
- The log must show:
  - "Branch fix/080-ota-corrections @ 31002d4 · app version 0.8.0 · runtime policy appVersion";
  - target `staging` → environment `eas`, EAS environment `development`, channel `staging`;
  - the database check passes (staging);
  - typecheck and tests pass;
  - "android native fingerprint …: **1 matching** staging build(s)" and "ios native fingerprint …: **1 matching** staging build(s)". The criterion is **1 matching** per platform. The hashes printed may differ from my local values: `app.config.ts` takes the Android Firebase file path from a build variable that exists only in CI and EAS. What I verified locally is that `b4a7498d` and `31002d48` give the same hashes under the same settings. If either platform shows **0 matching**, the step fails by itself: **stop**;
  - no Publish step.
- Send me the run link; I read the full log before step 2.
- Note: like every update run, this re-writes three EAS `development` variables from the GitHub `eas` environment
  (database URL, anon key, `APP_VARIANT=staging`). These are the same values the builds used.

**2. Publish (needs the authorization sentence below):**
- Same page and the same inputs, except **action `publish`**, message `0.8.0 date rollover + payment wording (#448)`.
- Approve `eas` again.
- The run summary lists, per platform, an **update id**, a **group id** and runtime 0.8.0. Send me the summary.
- Staging source maps go to Sentry, as with earlier updates.

**3. On the phones:** open the app, close it completely, and open it again (the first launch downloads, the second runs it).
Profile → About should show:
- Version 0.8.0, Runtime 0.8.0, Channel staging;
- **Code: Update**, with the update id and the publish time.

Then run the retest in §4.

**4. If the branch rule was added (option A):** Paul removes `fix/080-ota-corrections` from the `eas` environment's
allowed branches.

**Authorization sentence (exact):**
> I authorize publishing the 0.8.0 staging update from fix/080-ota-corrections at 31002d48 to channel staging, both platforms.

## 3. Rollback (each needs Paul's word)

- **Back to the code inside the builds** (removes the update from both phones):
  - same workflow, action **`rollback-to-built-in`**, app `staging`, platform `all`, group and message empty, from the same branch;
  - it runs `eas update:roll-back-to-embedded` for channel `staging`, runtime 0.8.0;
  - phones: open, close and open again; About shows **Code: Built-in**.
  - Sentence: *"I authorize rolling the staging channel back to built-in code, both platforms."*
- **Back to this update after a later one:** action **`rollback-to-previous`**, group = the group id from step 2. The
  workflow refuses a group that is not on channel `staging`.
- Nothing on the server changes in either case. The correction has no server part.

## 4. Physical-device retest after the update (D1–D4, plus checks that nothing else changed)

Phones: A17 (Alpha) and iPhone 11 (Bravo). Fixture accounts as in the C8 campaign, or your own tester accounts. D1 and D2
need a real midnight in Beirut. D3 and D4 can be done at the same midnight as D1.

| Row | When | Do exactly | Expected | Blocks |
|---|---|---|---|---|
| U1 | After the update | Profile → About on both phones | Code: Update; update id as in step 2 | yes |
| U2 | Any time | Courts → Device Fee Club → a free time | "Online payment for this club isn't available at the moment. Book at the club's desk or contact the club."; the button reads "Online payment not available" (disabled); no mention of the website; no booking | yes |
| U3 | Any time | Use the app 2 minutes | No notification question; no Pay button anywhere (push and payments still off) | yes |
| D1 | **23:55 Beirut** | A17: Courts open on screen, "Today" selected; leave the phone on, screen awake (or tap it now and then) until **00:02** | By 00:01 at the latest: the first day reads **Today** with the new date; yesterday is gone from the strip; the free times shown are the new day's | yes |
| D3 | 23:55, same time as D1 | iPhone: Courts → choose the day **3 days ahead**; keep Courts open across midnight | After midnight the same day (3 days ahead of yesterday) is still selected, and "Today" moved to the new date | yes |
| D4 | 23:50 | A17 (after D1) or iPhone (after D3): Post a game → a club → **Today** → a time late in the evening; stay on the screen across midnight | After midnight the selected day is the new Today, and the time is cleared (no time selected) | yes |
| D2 | Night → morning | Before going to bed, open Courts on both phones, then press Home (app in the background; do **not** close it). In the morning, open the app from the icon | At once, without closing the app: Courts shows **Today** = this morning's date; Home's "Free times today" and Find a game's "Today" refer to today | yes |

**Stop and send a screenshot if:**
- "Today" shows yesterday's date after 00:02 (D1) or in the morning (D2);
- a past day can still be chosen;
- a chosen later day jumps back to Today (D3).

**Evidence:** one screenshot per row, named `<row>-<A17|iP>`. For D1, take one before 23:59 and one after 00:01.

If D1–D4 pass, the register's date row (D1 FAIL of 12 Dec) is closed for 0.8.0. If any fails: roll back (§3) and send the
screenshots.
