# MatchSlot closed test: pre-test readiness (Main, 20 Dec 2026, afternoon)

Goal: external testers start about 26 Dec, with as little of Paul's time as possible over Christmas.
State at writing:
- int = `9201bb0c`; `release/closedtest` = `dd721601` (frozen).
- Final candidate c4 `aux/094-closedtest-c4` = `614a0665` (c3 `87382c2c` + F4 crash environment): Main ACCEPTED (#517, 20 Dec). Superseded c3.
- Staging DB = 0162, 154 applied, `4c4124b4…`.
- ct-094 set up and verified (#428), exposure checked (#429).

Nothing in this document has been run. Every database, deployment, publication, build and store action below waits
for Paul's GO.

---

## 1. Legal publication: final package and the decisions left

**Text:** `LEGAL-REVIEW-PACKAGE-094.md` (sent 20 Dec) has the four pages in full: privacy, terms, delete-account and
support. Paul accepted F4, L1–L4 and S1 in principle; the governing-law clause is omitted; "Last updated" will be the
publication date.

**What is left to decide (one message is enough):**

| # | Decision | Options | Main's recommendation | Ready to publish as |
|---|---|---|---|---|
| L-1 | **D2, the operator's address** | (a) a postal address you give me; (b) name and email only | (b) for the closed test, and revisit before public launch. Google shows the legal name and country from the Play account, not from these pages | (b): `prep/094-legal-web-d2b` `31322d8a` ("MatchSlot is run by Paul Saad personally. You can reach us at matchslot.contact@gmail.com."); legal-site rehearsal 9/9, legal tests green. (a): you send the address and I put it in |
| L-2 | **Final review of the full text** | approve as sent, or list changes | approve | — |
| L-3 | **Where MatchSlot is operated from** (a fact, for counsel only) | confirm the country | it does not change the closed-test text | — |
| L-4 | **GO AUTH-LEGAL-WEB** | — | — | see the steps below |

**Not decided now, and nothing blocked by them:**
- retention periods (D4, draft 0163);
- which data-protection law applies (counsel, before public launch);
- governing law (no clause for now);
- tester data after the test.

**Publication steps after L-1, L-2 and L-4.** Each step names who does it.
1. Main merges into `legal-web`: the review fixes (`590ac064`, `8e3b50e3`, `4a0198f5`), the D2 choice, `LEGAL_STATUS = "final"` and `LEGAL_UPDATED` = that day. Then the legal-site rehearsal must pass 9/9 and CI must be green.
2. Paul switches off the build block, because the `matchslot-legal` project refuses every build today. Read on 20 Dec:
   - Build Command override = `echo "matchslot-legal builds only from legal-web" && exit 1`;
   - Ignored Build Step = skip unless the branch is `legal-web`.

   Click path: Vercel → `matchslot-legal` → Settings → Build and Deployment → Build Command → turn **Override** off → Save. Leave the Ignored Build Step as it is: it keeps every other branch out.
   If you prefer, you can tell me "switch it", and I make that one change in your browser. That works only while your computer is on.
3. Vercel builds `legal-web`. Main redeploys only if no build starts.
4. Main checks from outside: the four pages answer 200; there is no draft notice; nothing is marked; the date is shown; there is no noindex; and every other address goes to /support. Then Main runs the app's own gate, `check-legal-pages --mode fail`.
5. Rollback: in Vercel, Promote the previous deployment. Pages still in draft only block builds; they break nothing.

**Why this goes first:** the closed-test build checks the live pages in **fail** mode
(`mobile-build.yml`: `fail` for every app except `staging`). So **both** the Android and the iOS closedtest builds stop
until the pages are final.

---

## 2. Apple token revocation: shortest procedure

You need this only before **external** TestFlight (Beta App Review) or the App Store. It is not needed for the Android test or internal TestFlight. You can do it any time; it takes about 10 minutes on your laptop.

1. Vercel → `courtbook-staging` → Settings → Environment Variables. For each row below: **Add** → Key → Value → Environment **Preview**, branch **`staging-web`** → tick **Sensitive** where shown → Save.

   | Key | Value |
   |---|---|
   | `APPLE_TEAM_ID` | developer.apple.com → Account → Membership details → Team ID |
   | `APPLE_KEY_ID` | developer.apple.com → Keys → the "Sign in with Apple" key → Key ID |
   | `APPLE_SIGNIN_KEY` (Sensitive) | the whole `.p8` file of that key, BEGIN and END lines included |
   | `DELETION_INTENT_SECRET` (Sensitive) | a new random value, made with the PowerShell line below |
   | `APPLE_TOKEN_KEY` (Sensitive) | another new random value, made with the same line |
   | `APPLE_TOKEN_KEY_ID` | `k1` |

   Random value (PowerShell; run it once for each of the two):
   ```
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
   ```
   `APPLE_CLIENT_ID` is already set; leave it.

   **If the `.p8` file is lost:** go to Keys → + → tick Sign in with Apple → Configure → App ID `app.matchslot.mobile` → Register → Download. Then use that key's ID for `APPLE_KEY_ID`.
2. Tell me only: **"Apple settings saved on staging"**. Never send a value.
3. Main does the rest, with your GO:
   - redeploys staging-web (same code);
   - checks that `POST /api/account/apple-delete` with no sign-in answers 401 (503 would mean not configured);
   - adds row I10 (a throwaway Apple ID deletes its account, and Apple's list no longer shows MatchSlot) to your iPhone checks.

Full reference: `APPLE-REVOCATION-SETUP-094.md`. Production gets its own values later, with a separate GO.

---

## 3. Synthetic phone numbers T01–T20: available

- **T01–T20 are clear; no new database run is needed.**
- The evidence: ct_094_check matches the digits of every profile phone against `^9100000000[0-9]{2}$`, which covers 00–99, so it includes `+91 00000 00016…20`. Run #427 (20 Dec, 07:52Z) found **0** profiles using any of them.
- Setup #428 gave no phone to any test account (14 of 14 confirmed with no phone).
- staging has 9 real accounts (#429 X9).
- **If one is taken anyway:** the database refuses a duplicate phone (`profiles.phone` is unique since 0001), and the tester only sees "number already used". Nothing is sent to these numbers: MatchSlot has no SMS sender, and phone sign-in is not used. Give that tester a spare number (T21+ uses the same pattern, also covered by the check).
- Confirmed to Aux on #517; T16–T20 may be assigned.

---

## 4. Test data from 26 Dec through the 14 days

**What exists now** (from the 20 Dec first refresh, in Beirut dates):
- desk walk-ins on every day from 20 Dec to 2 Jan;
- open games at each of the six clubs on 22 Dec, 25 Dec, 29 Dec and 1 Jan.

Without a refresh:
- from 3 Jan, the courts would be fully free (booking still works, but they look empty);
- after 1 Jan, there would be no test games.

**A defect found and fixed today (not yet on int).**
- **The problem:** `post_match` allows ten upcoming games per organizer, and refresh.sql chose the organizer with a fixed hash. Simulated with the real `hashtext`, a refresh on **26 Dec would give 13 games to one test player**. `too_many_games` would then roll the whole refresh back. No harm to data, but no new data either.
- **Fix:** `fix/094-ct-refresh-balance` `54935afa` + `df44d41d` (advisory lock; preservation rehearsal 33/33, MAIN-24H-REPORT §6).
  - Each game goes to the test player with the fewest upcoming games.
  - A game that still cannot be posted is skipped and counted, and verify reports the club as short of games.
  - Rehearsal 23/23, including the new S7b and S7c.
- It changes only `refresh.sql` (and its pinned hash). It touches no app code, no migration and nothing in the release. **Apply it to int after the builds** (GO "int refresh-balance"), so the pre-build stage record stays at `9201bb0c`.

**Plan (one approval in the GitHub mobile app each):**

| When | Action | Result |
|---|---|---|
| After the builds, before testers start (e.g. 25–26 Dec) | int refresh-balance (GO), then `ct_094_refresh` (approve) | walk-ins to about 8 Jan; games every few days to about 7 Jan |
| About 2 Jan | `ct_094_refresh` (approve) | walk-ins to about 15 Jan; games to about 14 Jan, covering the end of a test that starts as late as 1 Jan |
| Only if the test start slips past 1 Jan | a third refresh 7 days after the second | — |

Main dispatches each refresh and sends the approval link; you approve on your phone. Never between a stage_attest and the builds.

**Why a refresh cannot destroy tester data** (checked line by line in refresh.sql):
- It **only inserts**. There is no update or delete statement in it.
- **Walk-ins:** `staff_book_req` for a slot. A slot a tester holds is refused by the database's exclusion constraint and skipped (rehearsal S7: the tester's booking is untouched).
- **Games:** `post_match` creates a game with no court booking, by a test player, only on a day with no test game at that club.
- **Joins:** `join_match` runs only on the game it has just posted.
- **Tester bookings, games and chats are never read for change.** It sends no chat messages and no notifications: push is off for the closed test.
- The runner refuses anything else: `ct-094.sh` pins the file's sha256 and refuses another phrase, the live project, or a database without the staging marker.
- Removal is separate (`ct_094_remove`, its own phrase) and is not planned until you end the test.

---

## 5. Final pre-build database verification

**Preconditions:**
- legal pages published and the gate passing (section 1);
- `release/closedtest` = `614a0665` (done 20 Dec);
- int still `9201bb0c`;
- no staging-db run pending.

| Step | Who | What | Pass |
|---|---|---|---|
| 1 | Main | Confirm no staging-db run is queued or running, and int = `9201bb0c` | both true |
| 2 | Main, then you approve the gate | `stage_attest` (read only) at int | staging=0162, applied 154 contiguous, sha `4c4124b4284af43b…87d9f7`, run at `9201bb0c` |
| 3 | Main | Freeze: no staging-db dispatch until the builds finish (at most 24 h) | — |
| 4 | Aux (build GO) | Free checks-only run, then the Android and iOS closedtest builds from `release/closedtest` | the build's own gates pass: legal pages final, B′ (the attested `9201bb0c` is an ancestor, the attestation is under 24 h old), fingerprints Android `d86296ce…` and iOS `25230d0e…` |
| 5 | Main | Record the artifacts. Then int refresh-balance and the first refresh (section 4) | — |

**Optional, and not recommended now:** a read-only `ct_094_check` before step 2. #428 and #429 already proved the data, so it would add one more approval for you. If a check is ever needed, it must run before step 2, never between steps 2 and 4.

**Stop rule:** if any value in step 2 differs, nothing is built. I report the actual state and do nothing else without your approval.

---

## 6. Blockers, by platform

**Shared (both platforms):**

| # | Blocker | Who | State |
|---|---|---|---|
| S1 | Legal pages final and public (section 1) | Paul decides, Main publishes | waiting for L-1, L-2, L-4 and the Vercel switch |
| S2 | `release/closedtest` → `614a0665` | — | **done** 20 Dec 10:42Z (Paul's GO, Aux) |
| S3 | Build GO (checks-only, stage_attest, builds) | Paul GO and one gate approval | after S1 and S2 |
| S4 | ct-094 test data | — | **done** (#428, #429); refresh plan in section 4 |

**Android closed testing (Google Play):**

| # | Blocker | Who |
|---|---|---|
| A1 | Play Console App content, with Aux's corrections (Data safety "Personal info → Other info"; the deletion retention statement) | Paul, using Aux's exact steps |
| A2 | Closed-testing track; countries **India + Lebanon**; tester list = the 99tests Google-account emails | Paul (the emails come from 99tests) |
| A3 | Upload the AAB from the build and send it for review | Paul (or Aux through EAS Submit, with a GO) |
| A4 | Google's review, which can take days; Google decides | — (the critical path: submit by about 22–23 Dec for 26 Dec) |
| A5 | Your Galaxy A17 check (DEVICE-ACCEPTANCE-093, rows A1–A12), on the Play build | Paul |
| A6 | Handout placeholders: opt-in link, bug form, start date; then send it | Paul / 99tests |
| A7 | The 14 days with at least 12 opted in, for production access later | testers (monitor weekly) |

**iOS TestFlight:**

| # | Blocker | Who |
|---|---|---|
| I1 | The iOS build from the same run (S3) | Aux |
| I2 | EAS Submit to App Store Connect | Aux, with a GO |
| I3 | Export compliance answer and the internal group in App Store Connect; add internal testers (team members only) | Paul |
| I4 | **Only for external testers:** Beta App Review, which needs Apple revocation (section 2) and the review notes (STORE-093) | Paul, then Apple |

Internal TestFlight needs neither I4 nor section 2. The 99tests testers use Android; iOS is internal unless you decide otherwise.

---

## 7. Your actions, in order

Steps 1–4 can be one message from your phone. Steps marked 📱 are an approval in the GitHub app.

1. **Decide L-1** (D2: "b" or an address), **L-2** (text approved) and **L-4** (GO AUTH-LEGAL-WEB).
2. ~~GO release branch~~ done (`614a0665`, 20 Dec). Instead: confirm `LIVE_CRASH_REPORTING` (GitHub → Settings → Secrets and variables → Actions → Variables: absent or not `on`).
3. **GO** build: checks-only, stage_attest, then the Android and iOS closedtest builds.
4. **GO** int refresh-balance after the builds, and the refreshes on the plan in section 4.
5. **Vercel:** turn off the Build Command override on `matchslot-legal` (section 1, step 2), or tell me "switch it".
6. 📱 Approve the `stage_attest` gate (I send the link).
7. Approve any build gate Aux sends.
8. **Play Console:** App content corrections, the closed-testing track, India + Lebanon, the tester emails, upload, send for review (A1–A3). Aux sends exact clicks.
9. **App Store Connect:** export compliance, internal group (I3).
10. **Galaxy A17** acceptance on the Play build (A5).
11. Fill the handout placeholders and send it (A6), when Google approves.
12. 📱 Approve the first `ct_094_refresh` (about 25–26 Dec).
13. 📱 Approve the second `ct_094_refresh` (about 2 Jan).
14. Later, only before external iOS testers: Apple settings (section 2), then "Apple settings saved on staging".

The fastest route to 26 Dec is steps 1–3 and 5 by **21–22 Dec**. Google's review is the part nobody controls.
