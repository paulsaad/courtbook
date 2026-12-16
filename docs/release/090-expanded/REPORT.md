# MatchSlot 0.9.0 expanded scope: mobile onboarding, club registration, OTA eligibility and store readiness (Aux, 16 Dec)

**Nothing was merged, built or published.**
- No OTA was published, no migration was applied, and no store, signing, push, photo or payment setting was changed.
- No tester was enrolled.
- The existing OTA (c1, #508) is on hold, as instructed.

## 1. Revisions

| What | PR | Branch | Head | Base |
|---|---|---|---|---|
| Combined 0.9.0 candidate (Main) | #508 | `cand/090-c1` | `e4af0b01` (contract C `529982b9`) | int `58318699` |
| **Expanded mobile (this work)** | **#510** | `aux/090-onboarding` | **`274ddd0e`** | c1 `e4af0b01`, so #500 and #506 are included |
| Map fallback (preserved) | #506 | `aux/090-ota-3` | `95a11186` in c1 (+ tests `215c003b`) | int |
| Website staff navigation (Main, preserved) | #500 | `fix/090-club-nav-access` | `7c1ce0f4` / `122ba5e8` | int |
| Shared registration contract (proposal for Main) | in #510 | `supabase/drafts/0151_club_applications.sql` | | |

**Answers to Main on c1** (#508 comment 7765837939):
- Fingerprints and preflight are confirmed on `e4af0b01`.
- Contract C is confirmed.
- The OTA must be published from the record commit on int (gate rule B).
- The full list of stage-gate conditions was sent.

## 2. What was built (#510, JavaScript only)

**WS1: first-launch choice.**
- **Layout:** the MatchSlot emblem, **MatchSlot**, **FIND · BOOK · PLAY**, then **Player** (primary button), **Club Owner** (secondary, same size) and "I already have an account · Sign in" (quiet).
- **When it shows:** once per phone, only before anyone has signed in on it. A signed-in user, for example after an update, never sees it.
- **What it does:** it opens a journey (Player → browse; Club Owner → register a club; Sign in) and grants nothing.
- **Design:** no explanations, cards or decoration.

**WS2: self-service club registration.** Shared contract: draft 0151, Main to own.
- **Form** (saved on the server as a draft):
  - club name;
  - sports, from the catalogue;
  - number of courts;
  - governorate → district → town;
  - address;
  - an optional map point, chosen on the same free map (no location permission);
  - club phone and e-mail;
  - your role (owner, or authorised by the owner);
  - commercial registration or municipal licence number;
  - a declaration;
  - a note.
- **Review before sending:** lists what is still missing; Send stays disabled until it is complete.
- **Status:** Draft, In review, Changes requested (with MatchSlot's message), Not approved (final, or editable if MatchSlot allows resubmission), Approved (→ Set up your club), Withdrawn.
- **Withdrawal** asks first.
- **Safety of the flow:**
  - A lost first save never makes two applications (request id).
  - A change made on another device is detected (version) and reloaded.
  - Before 0151 is on the server, every screen says "Not available yet".
- **Ownership verification uses no upload.** Photo uploads stay off. Instead: a registration or licence number, plus the declaration, plus a phone call by MatchSlot. **Paul to confirm** (§9).

**WS3: one account, both roles.**
- Profile shows "Register a club" (no applications) or "Club applications" (with the open one's status). It is hidden while the server lacks registration.
- "Register another club" is on the applications list.
- The existing **Club workspace** entry still appears only when the server lists a membership. Approval adds the membership on the server.
- Switching between player and club mode is the existing workspace entry plus "Switch club". Nothing is decided on the phone.

**WS4: owner onboarding.**
- An approved club is hidden and not yet approved for bookings: the existing 0148 rules.
- For managers and owners, the Overview of an unpublished club now leads with **Set up your club**: the server's onboarding state, items to do and done, and **Open the setup checklist**.
- Phone versus website, as today:

| Owner task | Phone | Website |
|---|---|---|
| Hours, special days, recurring closures | yes | yes |
| Close / reopen courts, reservations, walk-ins, arrivals, desk payments, voids, drawers, daily close, reports, team (invite, roles, remove) | yes | yes |
| Club information, contact, description, facilities | read | edit |
| **Add / configure courts, prices** | **read only** | edit |
| Photos | no (uploads off) | no (off) |
| Publication | MatchSlot reviews and publishes | same |

- **Genuine limitation:** an owner cannot yet create courts or set prices from the phone, so a new club cannot be made bookable from a phone alone.
- The server side exists: RLS on courts and price rules for rank ≥ 2, plus 0148 setup logging. The missing part is the phone editors (new screens, JavaScript only).
- **Not built in this pass:** that is the next item if Paul wants "run the club entirely from a phone" in 0.9.0 (decision 3).

## 3. Tests

| Suite | Result |
|---|---|
| `localdbClubApplications`: real 0.9.0 database + draft 0151, through the app's own client and club-mode client | **7/7** |
| `clubRegistrationScreens`: form, double save, review / missing, 4 statuses, withdraw, Profile entry, "not available" | **10/10** |
| `introChoice`: words and order, each choice, once only, never for a signed-in user, never while unknown | **6/6** |
| Full mobile suite, first run on #510 | 3,914 pass, 6 fail. All 6 were mine: the allowlist, requirements list and layout-test mock for the new screens, and an em dash. All fixed. |
| Affected suites after the fixes | **49/49** |
| Full mobile suite after the fixes (`274ddd0e`) | **3,915 pass, 5 fail, 7 skipped.** The 5 failures are the release guards refusing this app on purpose (§3a) |
| Profile, legal, brand and punctuation suites after the legal links | **51/51** |

**What the local-DB test proves:**
- A lost create retried with the same id makes one row.
- An incomplete application is refused.
- A stale version is refused.
- Another person cannot read, change or withdraw it, nor call the admin decision.
- There is no table grant.
- A point outside Lebanon, an invalid phone number, an unknown field and a signed-out caller are each refused.
- **Request changes → edit → resend → approve:**
  - the club is created **hidden and unapproved**, with the applicant's town, point and phone;
  - the applicant is **owner**, logged once in `club_access_log`;
  - club mode lists the club as owner, with onboarding state draft or incomplete;
  - a player cannot see the club.
- Reject is final unless resubmission is allowed. A resubmittable rejection can be edited and sent again.
- A decision needs a note.
- At most 3 open applications per account; withdrawing frees a place.

### 3a. The official safeguards refuse #510 until 0151 is in the stage (intended)

`buildGuard` (2 tests) and `otaGuard` (3 tests) run the **real** build and update guards on the real tree.
- The guard's message: *"stage s8: after the hardening a client could no longer call my_club_applications, save_club_application, submit_club_application, withdraw_club_application (not in its client list)"*.
- So neither a build nor an OTA of #510 can pass until 0151 is numbered into the stage and its client grants are in the inventory.
- These failures are the safeguards working. They are not fixed by weakening the tests. They turn green when Main's numbered 0151 is in the tree.

## 4. WS5: approved corrections preserved

#510 is built on c1, so every earlier approved correction is in it unchanged:
- map and free-map architecture, with the #506 failure fallback;
- the Apple card relocation;
- the visual and layout corrections;
- player / club-workspace separation;
- messages and counters;
- booking and matchmaking.

The full suite re-runs every earlier acceptance test. No paid service, new dependency or permission was added. `package.json`, `app.json` and `app.config.ts` are unchanged.

## 5. WS6: safety and moderation (verified in code and tests; device check in the checklist)

| Function | App | Server |
|---|---|---|
| Report a message | chat → long-press a message (or its accessibility action) → "Report or block" (reasons: spam, abuse, inappropriate, danger, other; note ≤ 500) | `report_content` |
| Report a player | player sheet / game → Report (including "inappropriate profile photo") | same |
| Report a game | game detail → Report | same |
| Report a coach | coach page | same |
| Block / unblock a player | after reporting, from the player, and Profile → blocked players | `block_player`, `unblock_player` |
| Moderation | MatchSlot on the website: `admin_reports`, `admin_resolve_report`, `admin_hide_message`, `admin_suspend` / `admin_unsuspend`, an append-only moderation log, report retention | 0074, 0082 |
| Outcome for the user | a suspended account is told (`my_account_status`); reporters get a thank-you and the danger notice | |
| Content rules | Community rules (`COMMUNITY_RULES`) in a rules sheet in game chat and games (`SafetySheets`) | |

**Google Play "chat moderation":**
- The app can accurately say that users can report messages and users, block users, and that MatchSlot reviews reports and can remove messages and suspend accounts.
- The moderation is **manual**: there is no automatic filtering. Answer the questionnaire that way. Do not claim automated moderation.

**Age.** Today the server asks **18+** (`confirm_age p_is_18_or_over`, 0080). Nothing was changed.

| If Paul chooses | Needed |
|---|---|
| **18+ (current)** | Store: age rating for adults / "not designed for children"; the age gate stays; no Families policy. Nothing to build. |
| **13+** | Server: `confirm_age` with a 13 threshold and a stored birth year or band. Chat: limits for 13–17 (e.g. no direct contact with adults outside games), stricter report priority. Store: target audience includes teens → Play's Families / teen requirements, content rating questionnaire, privacy policy section on minors. Legal review in Lebanon for minors' data. Main + Aux, next release at the earliest. |

## 6. WS7: privacy and account deletion

**What works:**
- **Privacy policy and Terms:**
  - Before this work they were reachable **only at sign-in** (`lib/legal.ts`).
  - Fixed in #510: two quiet links under Help & Feedback in Profile, for everyone, signed in or not. This is the existing component and style.
- **Delete account:** Profile → Delete account, with one confirmation. The confirmation lists:
  - what is cancelled (upcoming bookings, games you organise);
  - what is deleted;
  - what is kept without your name (past bookings and payments).
- **Club staff:** refused in the app ("You are staff at a club … contact support"). This protects the last owner.
- **Club applications:** a deleting account cannot start or change an application (`account_closing`), and its applications are removed with the profile.

**Gaps to decide** (§9):
- **D-1 Apple token revocation is OFF.** Deletion of a Sign-in-with-Apple account runs the Apple revocation only when `EXPO_PUBLIC_APPLE_DELETION=1` (draft E1). App Store review expects the Apple tokens to be revoked when the account is deleted.
- **D-2 Staff cannot delete in the app.** Both stores require that deletion can be **started** in the app.
  - A self-registered owner is staff, so the current answer "contact support" is a store risk.
  - Proposal: let staff submit a deletion **request** in the app that MatchSlot completes, with an ownership handover.
- **D-3 Public deletion URL:** the app already names `https://matchslot.app/delete-account`, and the website has `src/app/delete-account`. Main to confirm it is live on the production domain and works without the app (Play requires that).

**Data inventory (for Play Data safety and the App Store privacy labels):**

| Item | Detail |
|---|---|
| Native SDKs | Expo (router, updates, secure-store, location, notifications, image-picker / manipulator, file-system, apple-authentication, auth-session, web-browser, haptics, image, font, splash, crypto, application, constants, linking, system-ui, status-bar, task-manager), MapLibre, Sentry, Supabase JS, NetInfo, gesture-handler, safe-area, screens, svg |
| Android permissions | internet; coarse location (Near me, only when asked). **Blocked** in the config: fine and background location, camera, microphone, storage and media reads, system alert window |
| Data collected | account e-mail; name; phone (optional); sports and levels; favourite clubs; playing areas; bookings and payments recorded by clubs; game and chat messages; reports and blocks; coarse location while in use (not stored); crash reports (Sentry: no user, no IP, scrubbed); push token only if push is switched on (off) |
| Club applications (new) | club name, address, point, club phone and e-mail, applicant role, registration / licence number (business data, not personal ID) |
| Third parties | Supabase (database, auth); Sentry (crashes); Expo (updates delivery); map tiles from the free OpenFreeMap host (no key; tile requests carry the IP); Apple and Google sign-in |
| Not used | advertising, analytics SDKs, tracking, data sale |

## 7. WS8: OTA eligibility (proven against the installed identities)

| Check | Builds 4 / 5 (`58318699`) | #510 `274ddd0e` |
|---|---|---|
| version / runtime | 0.9.0 / 0.9.0 (`appVersion`) | 0.9.0 / 0.9.0 |
| staging android | `858f6a5aacd2…` | `858f6a5aacd2…` |
| staging ios | `36abc53a4268…` | `36abc53a4268…` |
| manifest staging / pilot | `8bc51445` / `76f56534` | `8bc51445` / `76f56534` |
| native dependencies, config, plugins, permissions | — | none changed (files outside `app/`, `components/`, `lib/`, tests, `release/requirements.json` and `supabase/drafts/`: none) |
| channel / app id | staging / `app.matchslot.mobile.staging` | unchanged |
| preflight faults | 32 / 32 | (same config) |

**Verdict: natively OTA-compatible with Android 4 and iOS 5. No new build is needed for the mobile changes.**

The OTA is not publishable until the backend has 0151:
- **mobile-stage-compat** refuses the app while its four new functions are absent at the stage. That is intended: the app never ships calls the database lacks.
- **The stage gate** (rule B) requires publishing from int at a record commit. Rule E requires the attested inventory to equal the commit's migrations.

**Order:**
1. 0151 is numbered and reviewed (Main).
2. The contract is amended.
3. Freeze amendment: int ← c1 + #510 + 0151.
4. 0151 is applied to staging (Main, with backup).
5. `stage_attest` and the record commit.
6. OTA `check`, then `publish` from int (WS12 procedure, with this commit).

**Offline / failed update and rollback:** unchanged from #506 qualification.
- Interrupted downloads keep the current code.
- An update that cannot start falls back to the built-in code.
- `rollback-to-built-in` and `rollback-to-previous` work.
- Registration screens on a phone that never gets the update simply don't exist. A phone with the update but a server without 0151 shows "Not available yet".

## 8. WS9–WS12: store preparation (documents only; nothing uploaded)

**WS9 Production builds versus staging installs.**
- **Live identity** (`app.json`, enforced by `config/buildGuard.js`, 101/101 guard tests):
  - name **MatchSlot**;
  - Android `app.matchslot.mobile`, iOS `app.matchslot.mobile`;
  - scheme `matchslot`;
  - live database project `lgujfbwunokobjxlvpuf`.
- **Store profiles:** `pilot` (store, channel `pilot`) and `production` (store, channel `production`, app bundle).
- **Staging is a separate app:** `.staging` identifiers, "MatchSlot Staging", the staging database. It can never be uploaded as production: a different package, and the guard refuses the wrong IDs.
- **Before production builds are qualified independently:**
  - live signing keys (Android upload key in EAS; iOS distribution certificate / profile for `app.matchslot.mobile`);
  - the live Firebase file;
  - live store URLs and legal pages final;
  - the production database at the 0.9.0 + 0151 stage.

**Google Play procedure:**
1. Paul authorizes a `production`-profile build.
2. Upload the .aab to **Internal testing**.
3. Promote it to **Closed testing** (WS12).
4. Request production access after 14 days with ≥ 12 testers continuously opted in.
5. Production rollout at 20 % → 100 %.

**App Store procedure:**
1. Paul authorizes a `production` build.
2. Upload it to App Store Connect (TestFlight internal testing → external testing, with Beta review).
3. Submit for review with the reviewer accounts (WS10) and notes:
   - payments are recorded at the club;
   - no in-app purchase;
   - Sign in with Apple is present, with deletion (D-1).

**WS10 Reviewer accounts (Main, not yet created).**
- **"Reviewer Player":** password sign-in (E7). Can browse clubs, make a reservation at the **demo** club (payments simulated / at the desk), join a demo game and use its chat.
- **"Reviewer Club Owner":** owner of a demo club with sample bookings. Club workspace with the restricted features visible.
- **Rules:** no real customers, no admin rights, no access to any real club. Passwords are stored only in the store consoles.
- A local rehearsal script mirroring Main's `TEST-ACCOUNTS.md` is the test. To do once Main has the accounts plan.

**WS11 Listing drafts.**
- **Title:** MatchSlot
- **Short description (≤ 80):** "Book sports courts, find players, and run your club in Lebanon."
- **Full description**, outline:
  - For players: find clubs and free times; book in seconds; join or post games; chat with your game; favourite clubs.
  - For clubs: register your club from the app; once approved, manage reservations, walk-ins, closures, staff and daily money from your phone; MatchSlot reviews every club before it goes live.
  - Safety: report and block, community rules.
  - Payments are made at the club.
- **Category:** Sports. **Tags:** padel, tennis, football, booking.
- **Languages:** English only today. The app has no translation layer; Arabic names and addresses display correctly (LTR layout plugin, Arabic text rendered in place). Arabic UI and RTL layout would be a new feature (decision 6).
- **Graphics:** the approved icon set (project files `02_iOS`, `03_Google_Play`, `04_Android`) and the feature graphic from the approved master.
- **Screenshots:**
  - Shot list (phone, portrait, from the **staging app on the A17 and iPhone 11 after the update**, approved screens only): (1) first-launch choice, (2) Courts list, (3) club page with free times, (4) booking confirmation, (5) games, (6) chat, (7) Register a club, (8) application status, (9) club Overview with Set up your club, (10) calendar.
  - **Not produced here:** there is no emulator here and the tile host is blocked. A web render would not be an actual app screen.

**WS12 Closed testing.**
- **Recruit 15–20 testers:** players and 2–3 club owners. Collect Gmail addresses (Play requires Google accounts) in one Google Group.
- **Release:** Closed testing track; testers opt in through the link, then install from Play.
- **14-day continuity:** nobody leaves the group; track daily opt-in counts from the Play Console.
- **Checklist:** the player and club-owner items of §10.
- **Feedback:** Play's private feedback, plus one shared issue sheet (date, phone, step, expected, seen, screenshot).
- **Defect process:**
  1. Triage daily.
  2. A JavaScript fix → OTA to the closed-testing channel (each with Paul's authorization).
  3. A native fix → a new build to the same track. A new build does not restart the 14 days for already-enrolled testers.
- **Final report:** tester count by day, issues opened and closed, crash-free sessions (Sentry), open risks.

## 9. Outstanding product decisions (Paul)

1. **Ownership verification:**
   - proposed: registration / licence number + declaration + MatchSlot phone call, no uploads;
   - or a document upload, which means switching photo/file uploads on.
2. **0.9.0 now includes a schema change (0151).** This reopens the frozen 0.9.0 schema (`ae0d9b04` → new), with a new staging migration and attestation. Alternative: ship c1 now and registration as 0.9.1.
3. **"Run the club entirely from the phone":** add phone editors for courts and prices (JavaScript, server exists) in 0.9.0, or keep them on the website.
4. **Minimum age:** 18+ (current) or 13+ (§5 table).
5. **Deletion:**
   - switch on the Apple revocation (D-1);
   - allow staff deletion requests in the app (D-2).
6. **Languages:** English only for the store launch, or Arabic UI (a new feature).

## 10. Physical-device acceptance (A17 and iPhone 11, after the update)

**Stop and report** if the app closes, anything is created twice, or another account's data appears. Note the step, the phone and the time.

1. **First launch:** uninstall, install, open, without signing in. Expect MatchSlot / FIND · BOOK · PLAY / **Player** / **Club Owner** / "I already have an account · Sign in". Tap **Player**: Courts opens. Close and reopen: the choice does not appear again.
2. **Club Owner path:** on the second phone, fresh install → **Club Owner** → sign in → the form opens.
   - Fill everything except the declaration → **Review application**. Expect "Still needed: Your declaration" and Send disabled.
   - Go back, tick the declaration → Review → **Send for review**. Expect **In review**.
3. **Existing player becomes an applicant:** Profile → **Register a club** → save a draft → Profile shows **Club applications** with "Draft".
4. **MatchSlot decisions** (Main's admin screen; you as admin):
   - request changes → the phone shows **Changes requested** with your message → Edit → Send;
   - then approve → the phone shows **Approved** → **Set up your club** → club workspace → **Set up your club** card.
   - The new club is not visible to players.
5. **Reject:** another application → reject without resubmission. The phone shows **Not approved**, no Edit.
6. **Role check:** the applicant, before approval, has no Club workspace in Profile. After approval it appears. Remove the owner on the website (another admin) → the workspace closes within one refresh.
7. **Map point:** in the form, **Set on the map** → move the map → **Use this point**. In airplane mode the picker says the point is optional.
8. **Offline:** airplane mode on the form → Save draft → a connection message, nothing lost on screen. Online → Save works once (one application in the list).
9. **Safety:** in a game chat, long-press a message → **Report or block** → Report → thank-you. Block the player → their messages show as hidden. Open the rules sheet in the chat.
9a. **Legal:** Profile (signed out and signed in) → **Privacy policy** and **Terms of use** open the website pages.
10. **Delete account** (test account): Profile → Delete account → read the consequences → confirm. As a club owner: expect the "contact support" message (D-2).
11. **Small screen, largest text:** the first-launch choice and the form. Nothing cut off; the keyboard does not cover fields.
12. **The #506 map checks** (P2–P6 of the previous checklist).

## 11. Proposed integration and release sequence

1. Main reviews 0151 and owns it: number, admin screen, deletion URL, reviewer accounts.
2. Paul decides §9.1, §9.2 and §9.3.
3. Independent review of #510 (and 0151).
4. Combined candidate: c1 + #510 + 0151, with an amended contract (mobile tree, `requirements.json` / manifest, migrations, schema fingerprint).
5. **Authorizations, in order:**
   1. freeze amendment;
   2. apply 0151 to staging, with backup;
   3. `stage_attest`;
   4. record commit;
   5. website deploy;
   6. OTA `check`;
   7. OTA `publish` from int;
   8. phone acceptance (§10).
6. **Store track:** production builds, then Play internal → closed testing (14 days, 15–20 testers) → production access; TestFlight → App Store review.
