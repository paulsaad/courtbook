# Coaches: reporting and safeguarding (5 Dec)

## What exists, with this change (draft PR "safety/coach-report")
- **Report a coach:**
  - any signed-in player can report a coach from the coach's page, with no shared game needed;
  - reasons: spam, abuse or harassment, inappropriate, threat or danger, something else;
  - an optional note;
  - "Threat or danger" shows the emergency sentence ("contact the police or emergency services now").
  - Migration `supabase/migrations/0116_coach_reports.sql`; tests `supabase/tests/safety/coach_reports.sh` (21 checks). Only a coach the reporter can see in the directory (listed and club-approved, or the reporter is an admin) can be reported. A safety concern escalates an open ordinary report from the same reporter, and admins are told at once.
- **Admins are told at once** in Activity:
  - always for a safety concern;
  - otherwise one unread notice at a time;
  - the notice names nobody.
- **Admin actions (existing):**
  - the report names the coach's account, so the Reports page can suspend it;
  - an admin can switch the coach listing off (`coaches.active`);
  - the snapshot keeps the coach's name and bio as reported.
- **Not told:** the coach is never told who reported them.
- **App (Aux):** the same entry on the native coach screen, calling `report_content('coach', <coach id>, reason, note)`.

## Safeguarding position for the controlled pilot (18+ only)
- Every account is 18+ (age confirmation is enforced), so no coach can be matched with a minor through MatchSlot.
- Lessons are arranged outside the app (WhatsApp); MatchSlot does not process lesson payments or host coach–client messages.
- Coaches are listed only after a club approves them (`coach_clubs.status = 'approved'`).
- Reports with immediate admin notice, account suspension and listing removal are the controls.

## Required before any under-18 access (13+ is not implemented)
- Counsel on coach vetting: identity, qualifications and criminal-record checks where lawful in Lebanon. Decide whether MatchSlot or the club is responsible.
- No contact between a coach and a minor except through a guardian. This needs the guardian model in the 13+ proposal.
- A written escalation procedure (S3), with response times for "Threat or danger" reports.
- Store declarations updated for minors.
