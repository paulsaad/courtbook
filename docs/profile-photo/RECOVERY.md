# Profile photos: recovery when moderation is unavailable (0111)

**Rule: pre-approval is mandatory and is never switched off to recover.** If moderation cannot run (no moderator available, the review page broken, a moderation defect), new photos are **paused**, not let through.

## Pause (forward recovery)
- **Who:** run only with Paul's approval, in the Supabase SQL editor of the affected project.
- **Script:** `supabase/recovery/0111_pause_photo_uploads.sql`. It changes one setting (`app_settings.photo_uploads_paused = on`) and nothing else.

| | While paused |
|---|---|
| New upload (website or app) | Refused: HTTP **503** "New photos are paused for now. Your current photo hasn't changed. Please try again later." Nothing is stored. |
| Approved photos | Shown exactly as before, to the same people |
| Pending photos | Kept; still in the moderators' queue; can still be approved or declined |
| Decision log (`photo_decisions`) | Untouched |
| Removing one's own photo, account deletion | Work as before |
| Players | Cannot change the setting (tested: R4) |

- **Resume:** not part of any release step. Uploads stay paused until automated screening (#222) is implemented and accepted (review of base -d, 4 Dec). `supabase/recovery/0111_resume_photo_uploads.sql` remains only as the local-development inverse of the pause.
- **If a bad photo was approved:** a photo moderator hides it from the report (0101, unchanged). The record of the approval stays.

## What is NOT a recovery
`supabase/rollback/0111_down.sql` is a **local-development undo only**:
- it would make every new photo public at once;
- it would drop pending photos and the decision log.

It refuses to run unless the session sets `matchslot.undo_0111 = 'local-development-drops-moderation'`. It is in no workflow and must never be run on staging or live.

## Tests
`supabase/tests/races/photo_preapproval.sh`:
- **R1–R5:** pause, then resume;
- **R8:** the undo refuses and changes nothing.

Route: `uploads_paused` → 503.
