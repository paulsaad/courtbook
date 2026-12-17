# MatchSlot 0.9.0: consolidated qualification report (Aux, 16 Dec)

**Branch.** Draft #510, `aux/090-onboarding` `ec010634` (+ this report). It is built from c1 `e4af0b01`, plus Main's #511 `763b15af` merged unchanged, plus the mobile app.
- Mobile tree: `2d8ffbeb`
- Migrations: 142

**Nothing has been** merged, migrated, deployed, built or published. No push, photo upload or payment has been activated. Draft #508 and the earlier qualified corrections are preserved: #510 contains c1 `e4af0b01` unchanged.

## 1. Decisions taken, and where they are

| Paul's decision | Status |
|---|---|
| 1. Manual ownership verification, no uploads, independent check | Done (§2). |
| 2. Self-service registration stays in 0.9.0 | Done, on **0150** (see the note below). |
| 3. Whole club management from the phone | Done (§3). |
| 4. 18+ | Kept. Server-side enforcement in 0150 is a gap (§2, R3). |
| 5. Apple revocation + staff deletion with handover | Done (§4). The handover needs Main's draft 0152 review. |
| 6. English for the pilot | Kept. Full Arabic localisation is in the backlog (§7). Arabic names and addresses are stored and shown exactly as typed (tested). |
| 7. Photos: manual approval proposal, uploads off | Proposal written (`PHOTO-MANUAL-APPROVAL.md`). Uploads stay off. |

**The migration number changed.** You approved registration as "0151". Main had built the same backend independently as **0150**. 0150 is numbered, and the website and the admin dashboard are built on it. Keeping two backends would duplicate work and conflict, so Main and I agreed that 0150 is the single backend. My draft 0151 is withdrawn. Its reviewed protections are carried over as concrete requests to Main (§2), each with a test that turns red when it is fixed.

## 2. Registration: the reviewer's findings, on a real database

Tests: `localdb0150Review` (12) and `localdb0150App` (5).

**Holds in 0150 today:**
- the same club name twice is refused at approval;
- a club that already has an owner cannot be claimed;
- two claims for the same club: the second is refused;
- MatchSlot's decision is bound to the exact revision reviewed, and a repeated click answers the same decision;
- a reason is required;
- suspended and account-closing applicants are refused, even through direct calls;
- approval racing withdrawal ends in one outcome;
- approval after the applicant asked to delete the account is refused;
- only the owner publishes, and only once the club is approved and ready;
- an owner of several clubs lands on the newly approved club, by its slug.

**Gaps Main is asked to close in 0150** (posted on #510):

| # | Gap |
|---|---|
| R1 | An approval reason as short as "ok" is accepted. Ask: at least 10 characters. |
| R3 | 18+ is not checked on the server. |
| R4 | E-mail confirmation is not checked on the server. |
| R5 | **An authorised manager becomes owner automatically.** Ask: MatchSlot names the verified owner explicitly; the applicant is added as manager. |
| R6 | A save from a second device silently overwrites. Ask: an edit revision on every save. The app already sends it, and its "changed on another device, reloaded" path is built and tested. |

A seventh issue: two simultaneous first saves of one application. 0150 refuses the second; the app now retries once and lands on the same draft (6 simultaneous saves → 1 application, tested). A server fix is still recommended.

**Verification.** The applicant chooses how MatchSlot can check the club:
- a registration or licence number;
- a code posted on the club's official page (the app shows the code);
- a call to the club's *public* number;
- another way.

The registration number is optional. MatchSlot always checks independently; the applicant's own number is never enough on its own.

## 3. Club management from the phone

All of this is reached from Club settings → Manage the club, and from the setup checklist.

- **Courts:** add, rename, change sport or surface, take out of service (asks first; bookings stay).
- **Prices:** a price per hour plus up to 6 busy-hour prices, by day. The phone asks before replacing the club's prices.
- **Club information:**
  - description, address, how to find the club, facilities;
  - phone and e-mail for players;
  - map point;
  - booking rules: time grid, shortest and longest booking, cancellation notice.
- **Hours & closures:** as before.
- **Publish / Hide:** owner only, once approved. The server re-checks readiness, and hiding needs a reason.
- **Setup checklist:** each missing item opens the phone screen that fixes it. Only the club's name (verified by MatchSlot), the owner (assigned by MatchSlot) and photos (off) stay off the phone.

These screens use the same server calls as the website. Every refusal is shown in plain words. Tests:
- `deskManageScreens` 7/7;
- the whole onboarding from an approved application to publish and hide, through the app's code on a real database.

## 4. Deletion

**Apple token revocation** is on by default for Apple-linked iOS accounts. `EXPO_PUBLIC_APPLE_DELETION=0` is the kill switch; the setting is compiled into the app's JavaScript, so it can change by update. Until the website has its Apple key, the website answers "not configured", or "not found" if the route is missing, and the normal deletion runs. So it can never block a deletion.
- Deletion suites: 91/91.
- The website needs the Apple key in its server settings (Main and Paul) before revocation actually happens.

**Club staff can delete their account in the app** (draft 0152, for Main):
- A receptionist or manager: their club roles end and the account closes.
- A co-owner: the same.
- The **only owner** of a club: the account is closed now and held. MatchSlot either assigns a verified new owner (with a reason, never itself) or hides the club. The deletion then continues by itself.
- Bookings and money records always stay.
- A server without 0152 keeps today's answer, "contact support".
- Tests: 7/7, including a double tap on two phones, two clubs, a co-owner, hiding, and a legal hold carried through.

## 5. Test results (`ec010634`)

- Typecheck: clean.
- Jest: **3,958 pass, 8 fail by design, out of 3,966** (271 suites).
  - All 8 failures are the release contract not yet naming 0150: `releaseRequirements090`, `deskCustomers` (release stage), `buildGuard` and `otaGuard`.
  - Main owns that amendment, and I have sent the values.
  - The build and update guards also refuse this app until 0150 (and 0152, if kept) are applied at the stage. That is intended.
- Local-database suites: 0150 review 12, app through 0150 5, staff deletion 7.

**Fingerprints (unchanged):**
- android `858f6a5aacd2`, ios `36abc53a4268`;
- manifest staging `8bc51445`, pilot `76f56534`.

**What this evidence is.** All of the above is Jest and local-database evidence. None of it was run on a device.

## 6. OTA verdict

**Natively eligible.** The native fingerprints are the same as installed Android 4 and iOS 5, and everything here is JavaScript.

**Not publishable yet.**
1. 0150 must be numbered into the release contract (Main), applied at staging, and stage-attested.
2. 0152, if Paul keeps the in-app staff deletion, must go through the same steps.
3. The update must be published from int at the record commit (gate rule B).

Nothing is published.

## 7. Store and backlog

**Google Play** (`play/`, nothing uploaded):
- 512 × 512 icon and 1024 × 500 feature graphic, from the approved brand files;
- a shot list of 8 screenshots (players and club owners);
- a script that turns real phone captures into 1080 × 1920 with no status bar.

The screenshots themselves must be taken on a phone: I have none here, and invented images would not be genuine.

**Main's question:** confirmed that the 0.9.0 binary never registers a push token while push is off, and cannot reach the photo picker while photos are off. Both have tests.

**Backlog:**
- Full Arabic localisation (after the pilot).
- A declaration checkbox in registration, if Paul wants one; 0150 has no field for it.
- A club-name change request from the phone; today MatchSlot changes it.

## 8. Needs Paul

- Confirm 0150 as the registration backend instead of the 0151 you approved. Both cover the same scope; 0150 is the one already built into the website and admin dashboard.
- Keep in-app staff deletion (0152) in 0.9.0? It adds one migration for Main to review.
- Authorise, when ready:
  - applying 0150 (and 0152) at staging;
  - the Apple key on the website;
  - capturing the screenshots;
  - uploading the store assets.
