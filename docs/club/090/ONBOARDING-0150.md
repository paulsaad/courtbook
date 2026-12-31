# Club-first onboarding: self-service registration, review, ownership, publication, reports (stage s9: 0150–0153)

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
| `.github/tests/staging-0150-steps.sh` (workflow refusals, s9 order and phrases, apply 0150–0153 with postchecks, re-run) | 16 / 16 |
| Browser journey `club_apply` (K1–K7, phone and desktop) | 19 / 19; control: without `admin_decide_club_application` it fails at K5 |
| Website tests (vitest), types, lint | see the consolidated report |

## Paul's decisions (16 Dec)
- **Admin notification address:** `matchslot.contact@gmail.com` (Paul, 17 Dec; was courtbook.contact@gmail.com). It is set as `ADMIN_NOTIFY_EMAIL` in the website's
  server environment (staging first) at the staging website step, with its own GO. Until then nothing is sent, and the
  admin page says e-mail is not set up; applications still arrive in the queue.
- **Mandatory declaration** (0150, wording v1): "I confirm that I am authorised to act on behalf of this club, and that
  the information in this application is accurate. I understand that MatchSlot verifies it independently." It is given
  with step 3, cleared if withdrawn, and listed as missing until given. MatchSlot's independent verification stays
  required at approval.
- Countries: Lebanon only (`club_countries`); another country is one row once Paul enables it.

## Independent-review corrections (16 Dec)
| Item | Where | Evidence |
|---|---|---|
| Revisions mandatory on the server | 0150 `club_application_save`: a save of a named application without `revision` → `revision_required`; an older one → `stale_revision` | `club_applications.sh` R6 |
| Manager-specific approval wording | status page, decision panel (button, result), set-up page note | vitest; journey K6 |
| Concurrent hand-over resolution | 0151: resolutions of one person serialised on the deletion row; a different decision on a resolved hand-over → `already_resolved` | `staff_deletion.sh` S15 (control without the lock: FAIL), S16 |
| Booking-policy verification | a self-registered club, applied → approved → set up → published by its owner, then the rules its page states are checked against the database (lengths, window, cut-off at booking, later stricter or more lenient cut-offs, who may change them). **Found:** no upper bound on the cut-off (500 h accepted). 0152 bounds it to 168 h | `booking_policy.sh` 11/11 (control without the bound: P10 FAIL) |
| Report this club (Paul's decision 6) | 0152: `report_content` kind `club`; website button on club pages; admin board "Open the club" | `club_reports.sh` 7/7, vitest |

## Paul's pre-integration items (16 Dec, evening)
| # | Item | Where | Evidence |
|---|---|---|---|
| 1 | First-save retry protection (Aux's, qualified on b903ff13) | 0150 `club_application_save`: a repeated first save (same request id) only answers the draft at revision 1 (`replayed: true`) and writes nothing; after any edit it is refused (`stale_revision`) | `club_applications.sh` A1b, A1d, A1e (control without it: 3 FAIL) |
| 2 | Declaration reconfirmed when details change | 0150: a step-1 or step-2 save that changes any club detail clears it (an unchanged re-save keeps it); the answer carries `declared`. Website: any edit of steps 1–3 unticks the box; the answer never re-ticks it | A5b, A5c (control: 4 FAIL); vitest (control: FAIL) |
| 3 | Club reports opened by the club's id | 0152 `admin_report_clubs(uuid[])`, admin only; the admin board links by its slug, never by parsing the report's text; `admin_reports` unchanged (0041–0135 stay re-applicable, core 106a) | `club_reports.sh` C6b, C6c (rename) |
| 4 | Legal-only `/delete-account` | no profile link there (no sign-in on that site): the app path or e-mail | vitest |
| 5 | Permissions function by function; functional cancellation | `s9_permissions.sh` (every 0149 function keeps its grants; 15 client functions signed-in only; 15 helpers service role only; nothing else; 286); `booking_policy.sh` (default 6 h; owner 6 → 24 h; earlier booking keeps 6 h, a booking under 24 h owes) | 5/5 (control: stray grant caught); 12/12 (controls: no bound, current-notice only, both caught) |

Client-callable functions at the end of s9: **286** (0149's 271 + 12 of 0150 + 2 of 0151 + 1 of 0152). The default
cancellation notice stays 6 h; 168 h (7 days) is the database's ceiling, not a default.

## 0151: deleting a staff account, and the club's hand-over
- Reception and managers (and an owner of a club with another owner): Delete account ends their club roles (logged as
  "left") and the normal deletion runs. Bookings and money records stay with the club, without the name.
- A club's **only** owner: the account is closed at once and held; the club keeps working; MatchSlot resolves the
  hand-over on /admin/deletions (a verified new owner found by e-mail, or the club taken off MatchSlot), then the
  deletion continues by itself. A club that gained another owner meanwhile closes the hand-over as `owner_present`.
- Platform admins are still refused (another admin removes the role first).
- It is inside `close_my_account`, so the app, the website and the Apple deletion route (token revocation) all take it.
