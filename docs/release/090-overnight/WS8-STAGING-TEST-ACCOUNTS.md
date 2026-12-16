# WS8: dedicated staging test accounts for club management (plan only; nothing created)

**Purpose.** Paul tests the real club-management experience (website, Android, iPhone) as each role, without touching his platform-admin account.

**Scope.** Staging only: project `pwznauyioqykdwodwpvx`, website `https://staging.matchslot.app`, and the staging apps (Android build 4, iOS build 5).

**Authorization.** Each step marked **AUTH** needs Paul's yes. No step changes his admin account, a migration, a switch or a workflow.

## The six people

Email addresses use plus-addressing on Paul's own mailbox, so every sign-in code arrives in his inbox. Example: `paul+ms-owner@<your domain>`.

| Who | Email | Membership | Created how |
|---|---|---|---|
| Club owner | `+ms-owner` | **owner** of the demo club `batroun` | platform admin assigns the owner (step 3) |
| Manager | `+ms-manager` | **manager** of `batroun` | the owner invites; the person accepts; the owner confirms (step 4) |
| Receptionist | `+ms-reception` | **receptionist** of `batroun` | the owner or manager invites; same flow |
| Ordinary player | `+ms-player` | none | signs in once |
| Platform admin | Paul's existing account | none (unchanged) | nothing to do |
| Staff of another club | `+ms-other` | **owner** of a hidden test club `ms-test-club-b` | the admin creates the club and assigns its owner (step 5) |

**Why another club's OWNER.** It is the strongest cross-club identity: full rank elsewhere, none at Batroun. Tonight's audit found tests that used a receptionist here and so passed for the wrong reason.

## Procedure

### Step 0 (read only)
On the website as admin, open `/admin/clubs/batroun` and note:
- whether Batroun already has an owner (the onboarding panel shows it);
- which accounts are its staff.

If it already has an owner, step 3 becomes an ownership transfer: that owner requests it, and the admin approves.

### Step 1 (AUTH 1): create the five accounts
In Supabase (staging project), go to **Authentication → Users → Add user → Create new user**. For each account:
- enter the email and a password (from the password manager, at least 16 characters);
- tick **Auto confirm user**.

The password is needed for the staging apps (the staging-only password sign-in). The website signs in with an emailed code, which arrives in Paul's inbox.

### Step 2: finish each account
Sign in once with each account on the website. Answer the 18+ question and accept the rules.

### Step 3 (AUTH 3): make `+ms-owner` Batroun's owner
- **Where:** as admin, `/admin/clubs/batroun` → Onboarding → **Assign owner by email**.
- **Reason:** "staging test owner (WS8)".
- **Recorded:** `admin_set_club_owner_by_email`, written to the club access log with the reason.

### Step 4: the manager and the receptionist, by the real flow
1. Sign in as `+ms-owner` → Batroun → **Team** → invite a **Manager**. Copy the link; it is shown once.
2. Open the link signed in as `+ms-manager` and accept. Expect "the club will confirm".
3. As the owner, Team → **Confirm**.
4. Repeat for **Receptionist** with `+ms-reception`. This time, test that the manager can invite receptionists but not managers.

This flow is itself an acceptance test of invitations.

### Step 5 (AUTH 5): the other club
1. As admin, `/admin` → **New club**: name "MatchSlot Test Club B (staging)", slug `ms-test-club-b`.
   - Leave it **unpublished and unapproved**, so players never see it.
2. Assign `+ms-other` as its owner, with reason "staging cross-club test (WS8)".

### Step 6: the apps
Install or keep the staging apps (Android 4, iOS 5). Sign in with each account's password. Club workspace appears on Profile for the owner, manager and receptionist only.

## Expected permissions to check

Website, at desktop width and on a phone.

| | Overview | Calendar | Bookings | Money | Payments | Reports | Settings | Team | Hours, set-up | Customers |
|---|---|---|---|---|---|---|---|---|---|---|
| Owner | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ invite manager/reception | ✔ | ✔ |
| Manager | ✔ | ✔ | ✔ | ✔ | owner's | ✔ | ✔ | reception only | ✔ | ✔ |
| Receptionist | ✔ (no money figures) | ✔ | ✔ | ✔ record, void own | owner's | managers' | managers' | — | — | ✔ |
| Player | not found | refused | not found | not found | refused | not found | refused | not found | not found | not found |
| Admin (Paul) | not found (D-A1) | ✔ read, recorded | not found | not found (OD-3) | ✔ platform money | not found | ✔ | not found | not found | not found |
| Club B's owner | not found | refused | not found | not found | refused | not found | refused | not found | not found | not found |

**Key:**
- "owner's" / "managers'": the page says whose section it is.
- "not found" / "refused": the club's pages do not open; nothing of Batroun is shown.
- **Navigation:** every link in a person's navigation must open (the #500 fix).

**The app** follows the same ranks. The desk shows only what the rank allows, and the "on the website" links appear for managers and owners only.

## Cleanup (AUTH C)
1. **Bookings.** Cancel any test bookings made by these accounts, through the desk or by the player.
2. **Manager and receptionist.** As the owner, Team → remove them. (Recorded; the next page they open is "not found".)
3. **Batroun's owner.** The last owner cannot leave (refused, by design). Either keep `+ms-owner` as Batroun's permanent staging test owner (recommended), or transfer ownership to whoever owned it before step 3.
4. **Club B.** It stays unpublished; nobody but its owner and the admin sees it. It may be left in place.
5. **Accounts.** Optionally delete the five accounts. Each one requests deletion from Profile, and the deletion worker processes it. The data stays separate from Paul's own.

**Effect on the release.** These are data changes only. They do not touch `staging_meta.applied`, the stage attestation, the frozen branch or any build.
