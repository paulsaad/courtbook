# Profile photos: the retention decision for Paul, and the pilot moderation procedure (4 Dec)

**Update 4 Dec:** Paul set the direction: rejected images removed immediately (built), and 90 days for decision records (proposed). The draft policy, privacy text and build design are in `RETENTION-POLICY.md`. R1 below is superseded by it; R2–R5 stay open as listed there.

**Not decided and not activated.** This lays out the choice. The facts come from `MODERATION.md` and the migrations 0101 and 0111.

## What is stored today, and for how long (built)

| Record | Content | Size | Kept until (built) |
|---|---|---|---|
| Approved photo (`player_photos`) | the picture others see | WebP, at most 64 KB | the player removes it, replaces it, or the account's data step |
| Pending photo (`player_photo_pending`) | the picture waiting for review | at most 64 KB | approval, decline, replacement, removal, or the data step. **No time limit today** |
| Decline marker (`player_photo_declined`) | version and time, **no image** | tiny | the next upload, approval or removal, or the data step |
| Decision log (`photo_decisions`) | player id, version, decision, reason code, moderator id, time; **no image, no text** | tiny | **forever today.** It outlives both accounts by design. Anonymising is not built (issue #201) |
| Reported-photo evidence (`photo_evidence`) | a copy of the photo at report time | at most 64 KB | the report's 180-day rule (0082), unless on legal hold |

**Storage:** photos live inside the database, not in a file store.
- 1,000 players with an approved and a pending photo: at most about 128 MB. A realistic WebP is 10–30 KB, so about 20–60 MB.
- The Supabase Free plan database limit is 500 MB. At pilot scale photos are not the constraint. Re-check before a public launch.

## The decisions needed (each needs Paul, and those marked ⚖ legal confirmation)

| # | Question | Options | Recommendation (not a decision) | Privacy consequence |
|---|---|---|---|---|
| R1 ⚖ | How long is the decision log identifiable? | (a) 180 days, like closed reports; (b) 1 year; (c) indefinitely (today) | **(a) 180 days, then anonymise** (`MODERATION.md`) | (c) keeps moderator and player ids forever after deletion: hard to justify under data minimisation. (a) still covers disputes |
| R2 ⚖ | Anonymise at once on an erasure request? | yes, unless a dispute or legal hold needs it / no | **yes, with that exception** | keeps the deletion promise of the privacy policy |
| R3 | A pending photo nobody reviews | (a) keep until reviewed (today); (b) auto-decline after N days and delete the image | **(b) 14 days**, once built: a short server job, not tonight | (a) can hold an unreviewed image indefinitely |
| R4 ⚖ | Reported-photo evidence | today 180 days with the report, or a legal hold | keep, if counsel confirms | — |
| R5 | Release photos publicly (to players) before R1 is built? | no (today's rule) / yes with a policy note | **no**. #201 stays a release blocker for publishing photos | — |

**What R1 and R3 need, if chosen:** one server-only anonymising function (the single exception to the append-only log) and a daily job. Each is a reviewed change with tests. Neither exists yet.

## Minimum operational procedure for a small pilot

1. **One moderator, plus one backup**, each an admin who signs in on the environment and passes the operational gate (F5).
2. **Uploads stay held** until O1 (the moderator sees "Photos to review") and Paul approves the resume (A6).
3. **Daily**, the moderator opens `/admin`. The backlog line shows the count and the oldest wait, red after 24 h. They review `/admin/photos`:
   - approve, or decline with a reason code;
   - never their own photo (the database refuses that).
4. **Away or unable to keep up:** pause uploads with `0111_pause_photo_uploads.sql` (approved photos stay visible). Resume when back.
5. **A report about a photo** goes through `/admin/reports`, as today. The evidence copy is kept under the report's rules.
6. **Monthly:** confirm that the moderator list is still right (people who left are removed).
