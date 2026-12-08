# Profile photos — moderation before publication (0111, draft #198) — SUPERSEDED

> **Superseded (10 Dec).** This page describes the 0111 pre-approval queue, which 0117 retired. It is kept for history
> only. The approved policy is `POLICY-COVERAGE.md`: **ordinary profile images are allowed, including animals, logos,
> cars and sports**; automatic screening (SafeSearch) runs before publication, and admins act on reports after it. The
> decline reason `not_a_portrait` below no longer applies to anyone. The current moderator guide is §WS20 of
> `READINESS-9DEC.md`. Photo uploads stay paused until the readiness checklist there is complete.


Paul's decision (3 Dec): every new profile photo is checked by a photo moderator before any other player can see it.
Photos stay optional; waiting for approval restricts nothing else.

## Who reviews
- A **photo moderator**: an admin listed in `photo_moderators` (0101), not suspended and not closing. Being an admin is
  not enough. The list is managed in the Supabase dashboard only; every change is logged (0101).
- Never their own photo (refused as `forbidden`).
- No paid moderation service and no automatic image analysis.

## The queue (website: Admin → Photos, `/admin/photos`)
- Lists each pending photo: its version, when it was uploaded, and whether it replaces an approved photo. The
  player's name is not shown: it is not needed to judge the picture.
- **What moderators judge: the picture, not the person.** MatchSlot does not verify identity, and the queue shows no evidence of it.
  - Approve a clear, appropriate photo of one person.
  - Never decline because you think it shows someone other than the player. Impersonation is handled through player reports.
- **Approve** publishes exactly the version on screen, and only once that image has loaded on the moderator's screen (the button stays disabled until then; if it fails to load, the page says so).
- **Decline** needs one reason, all about the picture:

  | Code | Label |
  |---|---|
  | `not_a_portrait` | Not a photo of one person (object, animal, group, drawing, logo, screenshot or advert) |
  | `inappropriate` | Inappropriate (nudity, violence, hate, offensive) |
  | `poor_quality` | Too dark, blurred or small to see a face |
  | `other` | Other |
- If the player has replaced or removed the photo, or another moderator decided first, the action is refused
  (`stale_version`) and nothing changes. Reload to see the current photo.
- A suspended or closing account is not listed, and its photo cannot be viewed, approved or declined (`account_closed`).
- The player is told the result ("approved" / "wasn't approved, choose another"), never the reason or who decided.

## What the player sees
| State (`my_photo().state`) | Profile shows | Others see |
|---|---|---|
| `none` | initials, "Add a photo" | initials |
| `pending` | the new photo, marked "Waiting for approval" | the previous approved photo, or initials |
| `approved` | the photo | the photo (players in shared games only, as before) |
| `declined` | "Your new photo wasn't approved. You can choose another one." | the previous approved photo, or initials |

"Declined" belongs to one version (`declined_version`). A new upload, an approval or a removal clears it, so an old
refusal is never shown against a newer picture or after the player removed theirs.

## Release blocker (tracked)
- **Public release requires the decision-log retention and anonymisation to be built**, once legal confirms the period. Tracked as issue #201.
- Until then photos must not be released publicly, even with pre-approval working.

## Recovery
Forward only: pause uploads (`docs/profile-photo/RECOVERY.md`). `0111_down.sql` is a local-development undo and refuses elsewhere.

## Records, and how long they are kept (subject to legal review)
| Record | Holds | Deleted |
|---|---|---|
| `player_photo_pending` | the waiting image (WebP ≤ 64 KB), version, upload time | on approval (moved to `player_photos`), decline, replacement, removal, and at the account's data step |
| `player_photo_declined` | version and time of the latest refusal; **no image** | on the next upload, approval or removal, and at the data step |
| notifications `photo_approved` / `photo_declined` | a fixed sentence | with the account, like every notification |
| `photo_decisions` | player id, version, decision, reason code, moderator id, time; **no image, no free text** | **not deleted with the account** (see below) |

**`photo_decisions` retention.** Its purpose is accountability: showing which moderator decided what, for a dispute,
a complaint about a moderator, or an abuse investigation. It has no foreign key, so it outlives the player's and the
moderator's accounts, and both ids stay in it.
- **Requirement, pending legal approval:** keep it identifiable for a fixed period after the decision (proposal: the
  same 180 days as closed reports, or longer only if the lawyer gives a reason), then **anonymise**: replace
  `profile_id` and `moderator_id` with a fixed placeholder and keep only version, decision, reason code and time.
  Also anonymise at once on a valid erasure request when no dispute or legal hold needs the record.
- **Not built yet.** Anonymising needs one server-only function that is the only exception to the append-only rule
  (for example a transaction-local setting the trigger accepts, usable only by the server). It will be added once the
  period is decided; until then the log keeps both ids indefinitely, and the privacy policy must not claim otherwise.
- **What "append-only" means here.** No role the application uses (anon, authenticated, service_role) can read or
  write the table at all; the moderation functions insert into it. A trigger refuses UPDATE, DELETE and TRUNCATE, for
  every role including the table owner. It is **not** immutable against the database owner or a superuser: they can
  drop the trigger. Tamper evidence against them would need an external copy, which is not planned.

## Account state and timing (tested in `supabase/tests/races/photo_preapproval.sh`)
- An upload and an approval take a key-share lock on the player's profile row first; closing an account takes that
  row FOR UPDATE (0086). So a closure waits for an upload or approval already in progress, and any upload or
  approval after a closure is refused. Nothing can be written after the data step (K1–K3, control `nolock`).
- Suspension needs no lock: it hides photos at the moment they are read, so a decision that overlaps a suspension is
  the same as one made just before it. Nobody sees the photo while the account is suspended (V1, V2).
- After the deletion is complete the profile row is gone: no photo row of any kind remains and none can be created (X1).
