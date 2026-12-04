# Profile photos: retention policy (draft for review, 4 Dec; not built, not activated)

**Direction from Paul (4 Dec):**
- rejected image content is removed immediately;
- minimal moderation decision records are kept for 90 days (proposed).

This document turns that into a policy, a privacy-text change and an implementation design. It goes to ChatGPT review and legal confirmation (⚖). **Nothing here is applied.** Photo uploads stay held, and the privacy page keeps its "Pending" marker until this is approved and built.

## 1. The policy

| Data | What it holds | Retention (proposed) | Status |
|---|---|---|---|
| **Declined image** (`player_photo_pending` row) | the picture | **deleted at the moment of the decline**, in the same transaction that records the decision | **built (0111)** |
| **Approved photo** (`player_photos`) | the picture others see | until the player removes or replaces it, or the account's data step | built (0101) |
| **Pending image, not yet reviewed** | the picture | until reviewed, replaced, removed or the data step. **R3 is still open:** proposal is auto-decline after 14 days | open decision |
| **Decision record** (`photo_decisions`) | player id, photo version, approved/declined, reason code, moderator id, time. **No image, no free text** | **90 days from the decision, then deleted**, except while a hold applies (§3) | **to build** (today: kept forever) |
| **Decline notice** (`player_photo_declined`) | photo version and time; no image | until the next upload, approval, removal or data step, **and at most 90 days** | 90-day cap **to build** |
| **Reported-photo evidence** (`photo_evidence`) | a copy of an *approved* photo at report time | unchanged: the report's rule (180 days after closing, longer under legal hold) | built (0101); R4 ⚖ |

A pending (unreviewed) photo is seen only by its owner and the moderators. It cannot be reported, so no evidence copy is ever taken of a declined picture. The evidence trigger copies only from `player_photos`.

## 2. What "removed immediately" means, exactly

**Demonstrated** (code, plus DB suite `races/photo_preapproval`):
- `decline_player_photo` deletes the pending row, which holds the image, and records the decision, in one transaction. After it commits, no function, page or API can return that image. Suite case D1: after a decline, the photo state has no pending version.
- The review image is served with `Cache-Control: private, no-store, max-age=0` and `Pragma: no-cache`, so the moderator's browser is told not to keep it.

**Not removed at that moment** (true of any deleted database row; the policy text must not over-promise):
1. **Dead row space.** Postgres reclaims the deleted row's disk space later (autovacuum). It is not readable through the database meanwhile.
2. **Backups taken before the decline** still contain the image until they expire:
   - the verified backup workflow's encrypted copy: GitHub artifact, **30 days** by default (`keep_days`);
   - Paul's two offline copies of each kept backup: **retention to be set by Paul** (proposal: 30 days);
   - Supabase's own platform backups, if the plan has them: **to confirm on the dashboard** (not verified here).
3. **The player's own device** keeps the original they chose. That is theirs, not ours.

**Proposed outer bound to state:** removed from the service immediately; removed from backups within 30 days. That holds only if the offline copies follow the same rule.

## 3. The 90-day decision record

**Why keep it at all:**
- answering a player who asks why a photo was not approved;
- spotting a moderator who declines unfairly;
- handling a dispute.

90 days covers this for a pilot.

**Hold (the record is kept past 90 days)** only while either of these is true:
- the player has an **open report**;
- the player has a report under **legal hold**.

The record is deleted at the next purge after the hold ends. This mirrors how `photo_evidence_purge` already treats reports.

**Account deletion (R2, ⚖, still to confirm):** proposal is no special case. The records already contain no name, image or text, and they lapse within 90 days. The alternative is to delete them at the data step; that is simpler to explain but loses the dispute window.

**Delete, not anonymise.** At 90 days the whole row goes. Keeping counts (decisions per month) would need an aggregate table; no need is known, so none is proposed.

## 4. Implementation design (to build after approval; one migration, numbered after 0114)

1. `photo_retention_purge()`, SECURITY DEFINER, `search_path = public`, no grant to any client role:
   - deletes `photo_decisions` rows with `decided_at < now() - interval '90 days'` whose player has no open or held report;
   - deletes `player_photo_declined` rows older than 90 days.
2. **The append-only trigger allows exactly that.** `photo_decisions_append_only` refuses UPDATE and TRUNCATE as today. It refuses DELETE unless:
   - the purge has set a transaction-local flag; and
   - the row is older than 90 days.
   So nobody else can delete a record, and a fresh one is never deleted.
3. **When it runs:**
   - after every new decision (statement trigger, like `photo_evidence_retention`);
   - once a day, from the existing deletion-retry schedule (`/api/internal/deletions/retry`, every 15 minutes, CRON_SECRET), which skips the purge if it already ran that day.
   The worst case is 90 days plus one day.
4. **Tests (to write with it):**
   - a record at 89 days stays, one at 91 days goes;
   - an open or held report keeps it; releasing the hold lets it go;
   - a client role and a moderator cannot delete or update a record directly;
   - without the flag, a 91-day row cannot be deleted;
   - an old decline notice goes; a pending image is untouched;
   - an explicit decline test: the image row count is 0 right after the decline.
5. **Staging and live steps:** a reviewed workflow step with a preflight and postcheck, like 0111/0112. Applied only by separate approval.

## 5. Privacy page change (proposed text; applied only with §4)
Replace the pending sentence in `src/app/privacy/page.tsx` ("We keep a record of each approval decision … also after your account is deleted. [Pending]") with:

> A photo that is not approved is deleted from our service at once. Copies in our encrypted backups are deleted when those backups expire, within 30 days. We keep a short record of each photo decision (which photo version, approved or not, a reason code, the moderator and the time, never the image) for 90 days, or longer only while a report about you is open or under a legal hold. Then it is deleted, also if your account was deleted before.

⚖ Wording and legal basis are for counsel. The Arabic version follows the same review.

## 6. Decisions still needed (each Paul's)
1. **Approve 90 days and the hold rule (§3).** ⚖
2. **R2:** keep records through account deletion until they lapse (proposal), or delete them at the data step. ⚖
3. **R3:** auto-decline unreviewed pending photos after 14 days (proposal), or keep until reviewed.
4. **Backup retention for the offline copies** (proposal 30 days), and confirm the Supabase plan's own backup retention.
5. **Release gate:** publishing photos to other players waits until §4 is built, tested and applied (today's rule R5). Uploads stay held until then.
