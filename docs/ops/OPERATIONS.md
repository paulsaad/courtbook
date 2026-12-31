# Running MatchSlot after launch (Main, 30 Dec)

## 1. The first real clubs
Paul's clicks: `docs/club/090/ONBOARDING-FIRST-LEBANESE-CLUB.md`. The club's own list and the paper book: `docs/release/ONBOARDING-FIRST-CLUB-090.md`.
Staff: `docs/onboarding/STAFF-GUIDE.md`. Collect first: address and map point, phone, courts with sport, hours per weekday, booking lengths,
prices per court and time, notice for free cancellation, owner's e-mail, staff's e-mails, logo and photos, **every booking already on paper**.
1. The owner registers the club in the app or on the website; you call the club's number, then approve. It stays hidden.
2. Owner or manager: hours and rules, courts, prices, contact, photos. The panel names what is missing; publishing is refused until it's done.
3. The owner invites managers and receptionists.
4. Reception enters all paper bookings while the club is hidden. "Slot taken" means it was double on paper.
5. You compare calendar and paper book together, then the owner publishes.
6. You book and cancel once from your own phone.
Proved on a rolled-out copy of production with the demo clubs hidden (`new_club_lifecycle.sh`, 12 checks): hidden until ready, only owner
and manager set it up, only the owner publishes, a price, hours or notice change never alters an existing booking.
Payment is at the club. Online fees can't be switched on for a real club: no provider exists.

## 2. Test data can't appear
| Where | Protection |
|---|---|
| Existing demo clubs in production | hidden as the first unit of group B: a visitor finds none of them, their courts, coaches, games or prices. What remains readable is a list of occupied times without any name |
| Reviewers' club | demo too; only its own staff see it |
| Staging's data | another project; the production app and website hold only production's address |
| Fixtures and seeds | refuse to run where `staging_meta` doesn't exist |
Check any time, signed out: matchslot.app shows no club until the first real one is published.

## 3. What watches it
| Signal | From | Goes to |
|---|---|---|
| Website or database down | Sentry uptime on `/api/health` | e-mail |
| A new website error; a burst of failed bookings or sign-ins | Sentry, project `courtbook-web` | e-mail |
| An app crash | Sentry in the 1.0.0 app, no names or messages | e-mail |
| Account deletion stopped | Sentry cron `deletion-retry`; also live-db `worker_check` | e-mail |
| Notifications stuck | `switches/push-status.sql`, row 8 | look daily in week 1 |
| Sign-in e-mails failing | no automatic alarm on production. Resend → Emails shows failures | look daily in week 1 |
Before launch: the uptime check moves from the old address to `https://matchslot.app/api/health` after the domain step.
**Day-by-day, first two weeks, 5 minutes:** Sentry; Resend; support inbox; `push-status.sql`; ask the club one question.

## 4. Backups
| What | How often | Kept |
|---|---|---|
| Supabase's own (Pro) | daily, by itself | 7 days |
| Our verified one, `db-backup.yml`, source live | launch day: three. Then **every Monday**, and before every production migration | encrypted, two places of Paul's; the GitHub copy is deleted after both are checked |
| **Club photos** (files; no database backup holds them) | **Club photos backup**: before the first real club is published, then every Monday, and after a club changes its photos | as above |
| Restore rehearsal | before launch, then every three months | the time it took |
Our backup starts by hand, because it needs the production address for that session and Paul's approval: an unattended one would
need that address stored permanently. Players' profile photos are stored in the database and are in every backup. Club photos are files: after a restore they are still there unless
somebody replaced them since; a lost one is uploaded again from the copy, by the club or under its exact name.
At most one day can be lost with daily backups. Restoring to any minute costs about $100 a month more; not needed for one club.

## 5. Support
- Address: the support e-mail on the website. Answer the same day; a club on match day by phone.
- What to ask and check: `docs/pilot/SUPPORT-TROUBLESHOOTING-090.md`. Record and rank: `docs/pilot/ISSUE-TRIAGE-090.md`.
- Two bookings on one court, or somebody sees another person's data: stop first (hide the club, or the switches), then look.
- Breakdown: `runbook.md`.
- Reports about people and photos: Admin → Reports; aim for the same day (Apple expects an answer within 24 hours).
