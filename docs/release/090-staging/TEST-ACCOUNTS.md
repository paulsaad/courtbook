# Staging: dedicated club-management test accounts (final plan, 16 Dec; NOTHING created)

**Purpose.** Test the club experience on the website and on the staging apps as an owner, a manager, a receptionist,
a player and another club's staff, without using Paul's platform-admin account for anything but admin.

**Scope.** Staging only: Supabase project `pwznauyioqykdwodwpvx`, `https://staging.matchslot.app`, and the staging
apps (Android build 4, iOS build 5).
- Data changes only. No migration, and `staging_meta.applied` is untouched, so the stage attestation and the release
  gates are unaffected.
- Paul's admin account is unchanged.
- Independent of the release sequence, but best done **after** the website correction (#500) is deployed, so the
  navigation is tested as it will ship.

**Rehearsed** on a local copy of the release schema: `supabase/tests/club090/ws8_rehearsal.sh`, 25/25. Every step
below answered as written:
- owner assigned by email, with a reason, recorded; a repeat answers "unchanged"; a second owner refused as
  `owner_exists`;
- invitation → accept ("the club will confirm") → confirm, for the manager and for the receptionist;
- a manager cannot invite a manager; a receptionist cannot invite anyone;
- Club B created by the admin is unpublished and unapproved; players cannot see it;
- the expected doors (sample) answer as in the table below;
- cleanup removes the manager and the receptionist; the last owner cannot leave.

## The six people

Email addresses use plus-addressing on Paul's own mailbox (`paul+ms-owner@<his domain>` and so on), so every sign-in
code reaches his inbox.

| Who | Email | Membership |
|---|---|---|
| Club owner | `+ms-owner` | owner of the demo club `batroun` |
| Manager | `+ms-manager` | manager of `batroun` |
| Receptionist | `+ms-reception` | receptionist of `batroun` |
| Player | `+ms-player` | none |
| Platform admin | Paul's existing account | none (unchanged) |
| Another club's owner | `+ms-other` | owner of the hidden test club `ms-test-club-b` |

## Procedure

### Step 0 (read only): does Batroun already have an owner?
Website, as admin: `/admin/clubs/batroun` → **Onboarding**.
- **No owner** (the panel shows **Assign first owner**): follow step 3 as written.
- **An owner Paul controls** (one of his own accounts): use that account as the test owner and skip step 3.
- **An owner Paul does not control:** an admin cannot replace it. The database refuses (`owner_exists`), and a
  change of owner is a transfer the current owner must request. **Stop and decide.** Either that owner requests the
  transfer, or the test owner is given a separate unpublished test club, set up like step 5.

### Step 1 (AUTH-A1): create the five accounts
Supabase (staging project) → **Authentication → Users → Add user → Create new user**. For each account:
- the email;
- a password of at least 16 characters, from the password manager (the staging apps sign in with a password);
- **Auto confirm user** ticked.

### Step 2: first sign-in
Sign in once with each account on the website (the emailed code arrives in Paul's inbox). Answer the 18+ question
and accept the rules.

### Step 3 (AUTH-A3): make `+ms-owner` Batroun's owner
As admin: `/admin/clubs/batroun` → **Onboarding** → **Owner's account email** = `paul+ms-owner@…` → reason
"staging test owner (WS8)" → **Assign first owner**.
- **Expect** "assigned".
- The assignment is recorded in the club access log, with the reason.

### Step 4: manager and receptionist, by the real invitation flow
1. Sign in as `+ms-owner` → Batroun → **Team** → invite a **Manager**. Copy the link; it is shown once.
2. Open the link signed in as `+ms-manager` → accept.
   - **Expect** "the club will confirm"; not yet a member.
3. As the owner: **Team** → **Confirm**.
   - **Expect** `+ms-manager` listed as Manager.
4. As `+ms-manager`: **Team**.
   - **Expect** that it can invite a **Receptionist** only, not a Manager.
   - Invite a receptionist; accept as `+ms-reception`; confirm as the manager.

### Step 5 (AUTH-A5): Club B
1. As admin: `/admin` → **New club** → name "MatchSlot Test Club B (staging)", slug `ms-test-club-b`.
   - **Expect** it to be created unpublished and unapproved. Do not publish it.
2. `/admin/clubs/ms-test-club-b` → **Onboarding** → assign `paul+ms-other@…` as owner, reason "staging cross-club test
   (WS8)".

### Step 6: apps
Staging apps (Android 4, iOS 5): sign in with each account's password.
- **Expect** the club workspace on Profile only for the owner, the manager and the receptionist.

## Expected permissions (website, desktop and phone)

| | Overview | Calendar | Bookings | Money | Payments | Reports | Settings | Team | Customers |
|---|---|---|---|---|---|---|---|---|---|
| Owner | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ invites manager, receptionist | ✔ |
| Manager | ✔ | ✔ | ✔ | ✔ | "for the club's owner" | ✔ | ✔ | invites receptionist only | ✔ |
| Receptionist | ✔ (no money figures) | ✔ | ✔ | ✔ record, void own | "for the club's owner" | "for managers and owners" | "for managers and owners" | — | ✔ |
| Player | not found | not staff | not found | not found | not staff | not found | not staff | not found | not found |
| Admin (Paul) | not found (D-A1) | ✔ read, recorded | not found | not found (OD-3) | ✔ | not found | ✔ | not found | not found |
| Club B's owner | not found | not staff | not found | not found | not staff | not found | not staff | not found | not found |

**Navigation (the #500 fix):**
- every link a person is shown must open;
- the receptionist is never offered Payments, Reports or Settings;
- the manager is never offered Payments;
- the admin's top bar shows only Calendar, Payments and Settings.

## Cleanup (AUTH-AC)
1. Cancel any test bookings the accounts made.
2. As the owner: **Team** → remove the manager and the receptionist. The next page they open answers "not found".
3. Batroun's owner: the last owner cannot leave (refused, by design). Keep `+ms-owner` as the permanent staging test
   owner (recommended).
4. Club B stays unpublished. Leave it, or remove its owner and keep it hidden.
5. Optionally delete the accounts: Profile → delete account; the deletion worker processes it.

## Authorization texts
> AUTH-A1: I authorize creating five staging accounts paul+ms-owner, ms-manager, ms-reception, ms-player and ms-other.
> AUTH-A3: I authorize assigning paul+ms-owner as owner of the staging demo club batroun (step 0 showed no owner).
> AUTH-A5: I authorize creating the unpublished staging club ms-test-club-b and assigning paul+ms-other as its owner.
> AUTH-AC: (later) I authorize the cleanup steps 1–2 (and 5 if wanted).
