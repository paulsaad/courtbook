# WP8: operations review for the integrated staging release (3 Dec)

Scope: monitoring and alerts, staff workflows, club onboarding. Reviewed against integration `871398c` plus the open
PRs in the release (#199 M12, #190 rebrand, #203 sports, #170 0103). Findings are numbered; each says what is missing,
why it matters for the pilot, and the smallest fix. Nothing here is configured or changed in any external service.

## 1. Monitoring and alerts

**What exists (code):**
- Fixed-message reports only (`src/lib/monitoring.ts` `SAFE_MESSAGES`), scrubbed events, no personal data; tested.
- Areas: booking, sign-in, media, payments (M12: start, record, provider, reconciliation, conflict), account deletion
  (closing, steps, attention), Apple revocation (E1 and 0112: revoke failed, skipped, unreadable, key unavailable,
  expired, not stored, mark failed).
- Health: `/api/health` (one public read, 3 s). Runbook A4 expects a Sentry uptime check on it.
- Schedules: `deletion-retry` (every 15 min) with Sentry cron check-ins; it also runs the 0112 retention sweep.
  `payments/sweep` exists with **no schedule** (by design until a provider is verified).
- Runbook: `docs/ops/runbook.md` (A1–A4 signals, levels, first steps).

**Findings**

| # | Finding | Why it matters | Smallest fix | Owner |
|---|---|---|---|---|
| M1 | The Sentry alert rules exist only as proposals: deletion attention (R2, `m2-deletion-alert-proposal.md`) and the runbook's A1–A4. Not verified as configured on production | A stuck deletion or a site outage would be seen only by chance | Paul, with approval: create/confirm the rules; I verify read-only (rule list) | Paul / Main |
| M2 | The new **Apple 0112** and **M12 payment** messages are not in any alert rule (`appleRevocationExpired`, `appleTokenKeyUnavailable`, `appleRevokeFailed`, `paymentConflict`, `paymentReconcile`) | Apple requires revocation; a payment conflict is money | Add them to the same email rule as R2 (one rule, message filter "account: Apple" and "payment:") when each feature is activated | Paul (configuration) |
| M3 | **Photo moderation backlog has no signal.** With 0111, a player's new photo waits for a moderator | Players see "Waiting for approval" indefinitely if no one looks | **#208 (draft):** the admin home shows moderators the count and the oldest wait, red after 24 h. Runbook: the moderator checks `/admin/photos` daily. An email after 24 h needs a scheduled job (separate decision) | Main (#208) |
| M4 | **Platform-fault refunds (0114) had no admin screen** | Matters once fee payments are live | **#209 (draft, stacked on #199):** `/admin/payments` → "A problem on our side": booking id or link + reason → confirmation → `admin_platform_fault`. Refusals are worded; an unknown outcome reloads and says to check first. Runbook §7 SQL stays as the fallback | Main (#209) |
| M5 | Sign-in email failures are not alerted | Codes can stop arriving silently (provider cap, SMTP failure) | The website already reports every 5xx from sending a code as `auth: sign-in code could not be sent` (tags `code`, `status`; no address). **Rule N1 below** emails Paul. Paul also checks two limits, read only: Supabase staging → Authentication → Rate Limits → emails per hour (custom SMTP), and Resend's plan daily cap. A rejected send is reported; a later bounce at Resend is not (Resend webhooks would be a separate decision) | Paul (configuration, after approval) |
| M6 | The monitoring test messages still say "CourtBook monitoring test" | Cosmetic, internal only | Rename with the next monitoring change; Sentry filters must follow | Main, later |
| M7 | The retention sweep runs only where `deletion-retry` runs; that schedule is inactive on Preview branches | A Preview with 0112 applied and tokens stored would keep them past 72 h | Release rule (already in `docs/release/CONFIGURATION.md` §4): 0112 only where the schedule is enabled | release gate |

### Proposed Sentry configuration (exact; NOT applied; each rule is Paul's GO)

Project `courtbook-web` (Developer plan: email only, one member). The rules applied on 30 Nov are unchanged:
- A1–A2;
- "Deletion worker missed/failed" (1535309);
- P2 "Deletion needs attention" (1555883).

Every new rule:
- is an **issue alert**, action **send a notification to Paul (email)**;
- has trigger **"A new event is captured"** (every event);
- has filter match **any**, with each filter set to **"The event's message value equals"** the exact fixed text below.

| Rule (name) | Environment | Message filters (equals, any of) | Action interval | When to create |
|---|---|---|---|---|
| **N1 Sign-in code not sent** | `staging`, then a copy for `production` at R5 | `auth: sign-in code could not be sent` | 30 min | now for staging (the staging SMTP is live) |
| **N2 Apple revocation needs attention** | the environment where capture is switched on | `account: Apple token revocation gave up after 72 hours` · `account: Apple token key not configured on this server` · `account: stored Apple token could not be decrypted` · `account: Apple revocation outcome not recorded` · `account: Apple token revocation failed` | 60 min | with 0112 capture (§4 of the release configuration), not before |
| **N3 Payment needs attention** | `staging` for the simulated M12 acceptance; `production` only with G8 | `payment: provider records conflict with a recorded charge` · `payment: reconciliation run needs attention` | 5 min | staging: with M3; production: G8 |

**Test for each rule, after creating it.** Use the same method as T1 on 30 Nov.
1. Send one synthetic event to the rule's environment, carrying only:
   - the fixed message;
   - the environment;
   - `area` and `code=test`;
   - `test=synthetic`;
   - no user.
2. Expect exactly one email for the rule.
3. Then send a control event with a different fixed message. Expect no email for the rule.
4. Leave the synthetic issues unresolved, as with WEB-J.

**Not proposed:**
- an alert on `booking: unexpected error` (noise; A1 covers new issues);
- on `auth: code exchange failed` (seen in normal use when a link is opened twice);
- the photo backlog (#208 shows it in the admin, not by email).

## 2. Staff workflows (club desk)

Walked through against the code and the tests that cover each step:

| Workflow | Where | Covered by |
|---|---|---|
| See the day / week / list; find a booking by name or phone | `staff/[slug]` DayCalendar | browser journey `staff_calendar.mjs`; `staff_day/realistic_day` |
| Book at the desk (walk-in), with price | `staff_book` | journey S2; database races |
| Move a booking (seen-version check) | 0099 staff moves | `staff_moves` suite, races |
| Cancel (club-caused or not); mark a no-show | `cancel_booking` (with `p_club_caused`), `mark_no_show` | `staff_ops`; `staging_cancel`; `DayCalendar.lostAnswer` tests |
| Close courts (blocks) | blocks 0076–0077 | `blocks.sh` |
| Payments page (desk and, with M12, fee status and refunds due) | `staff/[slug]/payments`, admin payments `FeeRefunds` | M12 suites; `owedBack` tests |
| Club settings: hours, courts, prices, contact | ClubSettings | readiness tests; UI-1 fixed (refusal shown under the action) |
| Print the day | PrintDay | rendered with the calendar (no dedicated test) |

**Findings**
- S1. With M12, a **fee_online** club's desk sees fee status but cannot refund; refunds are completed by an admin
  (`complete_fee_refund`, admin payments page). Correct by design (money handled centrally), but the desk must know to
  send players to MatchSlot support: add one line to the desk acceptance checklist.
- S2. Sport labels on the desk calendar now use the catalogue (#203); a deactivated sport's courts still read properly.
- S3. A club-caused cancellation (the desk ticks it) is what makes a fee refund owed under M12; the desk checklist must
  explain the tick. No gap found that blocks the pilot. The existing "club desk acceptance checklist" (steps 1–9) remains the
  acceptance test; add steps for photos (none at the desk) and for fee_online clubs only if one is enabled.

## 3. Club onboarding checklist (per club)

The database's readiness gate (`club_readiness_rows`, 0081/0089) refuses to publish a club until: name, contact,
location (with a map point), hours, courts, prices (and unambiguous), staff, payment mode. The checklist below is what
a person does, in order; the website's readiness box shows the same items.

1. **Agreement:** the club agrees to the pilot terms (court price collected at the club; MatchSlot fee only if
   fee_online is ever enabled; cancellation cutoff).
2. **Admin creates the club** (`/admin` → Add a club): name, URL name.
3. **Club details:** contact phone and email; address, town and **map point**; opening hours; slot length; minimum and
   maximum booking length; cancellation cutoff (hours).
4. **Courts:** one per bookable court, with its **sport from the catalogue** (active sports only), surface, order.
5. **Prices:** rules per court and time band; the readiness check refuses overlapping or ambiguous prices.
6. **Payment mode:** **at the desk** for the pilot (fee_online stays off: §4 of the release configuration).
7. **Staff:** each desk person signs in once (any method), then the admin adds them by email in the club's settings (Staff → Add); "They must sign in once before you can add them".
8. **Photos (optional):** club photos in the club's settings.
9. **Readiness box all green → Publish** (admin).
10. **Desk training (30 min):** the staff calendar walk-through (desk acceptance checklist 1–9), what to tell players
    about cancellations, and where to send questions (support).
11. **First week:** daily look at the payments page and bookings; Paul's WhatsApp line for issues.

## 4. Actions from this review

| Action | Who | When |
|---|---|---|
| Add M3 (daily moderator check) and M4 (platform-fault SQL procedure, two-person) to the runbook | Main | with the release |
| Confirm or create alert rules M1/M2; mailer alert M5 | Paul (approval) | before inviting players |
| Add S1 to the desk checklist | Main | with the release |
| 0111 and 0112 workflow steps (preflight/postcheck) | Main | before M4/M5 (release configuration §1) |
