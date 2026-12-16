# Club-first onboarding: self-service registration, review, ownership and publication (0150 + 0151; WS2–WS6, WS11, WS14)

Branch `club/090-onboarding` on #508 (`e4af0b01`). Two migrations after the 0.9.0 base (0136–0149, unchanged):
`0150_club_applications.sql` (with Aux's review fixes R1, R3–R7 folded in) and `0151_staff_account_deletion.sql` (Aux's
draft 0152 rev 2, numbered, with Main's worker fix). Website otherwise. Payments, push and photos stay off.

## The journey

| Who | Where | What |
| --- | --- | --- |
| Anyone | Home page: **Player \| Club Owner** switch under the slogan; top bar **For clubs**; "MatchSlot for clubs" in How it works | Choosing Club Owner only opens `/for-clubs`; it grants nothing |
| Visitor | `/for-clubs` | What a club gets, how it works (Apply → Set up → Publish), how ownership is checked, **Register your club**, **Manage your club** |
| Signed-in person | `/for-clubs/apply` | Three steps, saved per step: **club** (name, country, sports, description), **location and contact** (town, address, map point, phone, email, optional website and social page), **ownership** (name, phone, role at the club, one check: code on the club's official page, call to the club's public number, registration number, or other). Then Review and Send |
| Applicant | `/for-clubs/applications` | Status (Draft, Under review, Changes requested, Approved, Not approved, Withdrawn), MatchSlot's reason, Edit, Withdraw, **Set up your club** once approved |
| MatchSlot admin | `/admin/applications`, `/admin/applications/<id>` | Queue with counts, full details, possible duplicates, history, email delivery state, Approve / Ask for changes / Reject with a reason; approving needs how ownership was verified |
| Approved owner | `/staff/<slug>/setup` | Readiness steps; **Publish to players** only when every step is done; Hide needs a reason |

Existing admin-created clubs keep their path (0148): create, then assign the owner with `admin_set_club_owner`, which
refuses when an owner exists and refuses self-assignment. A person may also **claim** an existing unowned club through
the same form; approval refuses if the club has gained an owner meanwhile.

## Safety properties (database, not pages)

| Risk | Rule | Where |
| --- | --- | --- |
| Clients reading or writing applications directly | RLS on, no policies, no table grants; only the 11 functions | 0150, closing grants check |
| Someone else's application | Every applicant function filters on `auth.uid()`; admin functions require admin and not barred | `club_application_*`, `club_app_admin` |
| Duplicate applications | One open application per applicant + country + normalised name; one per claimed club; max 3 open, 10 a day | unique indexes, rate checks |
| Duplicate clubs | Approval takes an advisory lock on country + normalised name and refuses `duplicate_club`; the admin page lists look-alike clubs and applications | `admin_decide_club_application`, `club_application_matches` |
| Two admins approving at once | Row lock + expected revision; the second gets `already_decided` (same decision replays) or `stale_revision` | suite B7, B11 (two sessions), B4, B5d |
| Approving one's own application | `self_approval` | B6 |
| Too-thin decisions | Reason of at least 10 characters | R1 |
| Minors and unverified addresses | Applicant and owner must have confirmed 18+ and their e-mail (save, submit, approval) | R3/R4, R4b |
| An authorised manager made owner | Never: MatchSlot names the verified owner (found by e-mail, profile locked first); the applicant joins as manager | R5–R5d |
| A save from a stale screen | Every save is a revision; a save naming an older one is refused | R6 |
| Silent overwrite of an owner | Claim approval refuses `club_has_owner`; `admin_set_club_owner` unchanged | B12b–B12d |
| Approval through an email link | The email carries only a link to the signed-in admin page and says so; no token, no action URL | `adminNotify.ts`, test |
| Publication before readiness | Owner publish requires approval + no publish blockers; bookings refused for unapproved clubs (0148) | `club_set_published`, `bookings_need_approved_club` |
| Lost or repeated emails | Outbox with unique dedupe key per submission revision, lease, back-off 5 min × 3ⁿ (≤ 6 h), dead after 12, visible on the admin page, manual retry | `admin_notifications`, `claim_/finish_admin_notification` (service role only) |
| Audit | Append-only events: created, updated, submitted, withdrawn, decisions, club created, owner assigned, emails, erasure, **each admin opening** (once per admin per 10 min) | `club_application_events` |
| Account deletion | Open applications withdrawn; personal and verification fields erased; decisions kept | `club_applications_erase_for` |

## Evidence (local only)

| Check | Result |
| --- | --- |
| `supabase/tests/club090/club_applications.sh` | 61 / 61 |
| Core `supabase/tests/run.sh` with 0150 | 408 checks, 0 failures |
| Every club090 suite on the final release stage + 0150 | see the consolidated report (two pre-existing, stage-bound suites fail identically on #508) |
| `.github/tests/staging-0150-steps.sh` (workflow refusals, apply, re-run, 0151 order and phrase) | 13 / 13 |
| Browser journey `club_apply` (K1–K7, phone and desktop) | 19 / 19; control: without `admin_decide_club_application` it fails at K5 |
| Website tests (vitest), types, lint | see the consolidated report |

## Owner decisions
- **Admin notification address** (`ADMIN_NOTIFY_EMAIL`): not set and not assumed. Until it is set, nothing is sent and
  the admin page says email is not set up; applications still arrive in the queue.
- Countries: Lebanon only (`club_countries`); another country is one row once Paul enables it.

## 0151: deleting a staff account, and the club's hand-over
- Reception and managers (and an owner of a club with another owner): Delete account ends their club roles (logged as
  "left") and the normal deletion runs. Bookings and money records stay with the club, without the name.
- A club's **only** owner: the account is closed at once and held; the club keeps working; MatchSlot resolves the
  hand-over on /admin/deletions (a verified new owner found by e-mail, or the club taken off MatchSlot), then the
  deletion continues by itself. A club that gained another owner meanwhile closes the hand-over as `owner_present`.
- Platform admins are still refused (another admin removes the role first).
- It is inside `close_my_account`, so the app, the website and the Apple deletion route (token revocation) all take it.
