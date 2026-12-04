# Profile photos: retention policy (4 Dec). **Version A adopted by Paul**; not built, not activated

**Which version applies:**
- **If automatic screening is adopted** (Paul's later decision of 4 Dec, proposal in draft #222), §A applies: no pre-approval, so no pending submissions and no moderator decisions.
- **If pre-approval is kept,** §B applies: Paul's 4 Dec retention points, written as policy.

**Decided (Paul, 4 Dec, second round):** version A, with automated screening (#222), and **offline backups kept 30 days**, subject to verifying the actual lifecycle. Version B stays below only as the record of the alternative. Nothing is built or switched on. Photo uploads stay held, and the privacy page keeps its "Pending" marker until a version is approved and built. ⚖ = needs privacy or legal confirmation.

## A. With automatic screening (ADOPTED, 4 Dec)

| Data | Retention |
|---|---|
| Refused upload | **never stored**: it exists only in the request's memory while it is screened |
| Screening result | not stored per person; aggregate counts only (metrics) |
| Screening provider | Google Cloud Vision online requests: processed in memory, not persisted, not used for training (Google's data-usage FAQ) |
| Approved photo | until the player removes or replaces it, or the account's data step |
| Pending submission | none exist |
| Manual moderation (reports) | the existing report rules: 180 days after the report closes, longer only under a legal hold (§C) |
| Report evidence copy | with its report, under the same rules |
| Backups | §D |

## B. If pre-approval had been kept (not adopted; kept for the record)

1. **Rejected image: removed from active storage immediately.** The pending image row is deleted in the same transaction that records the decline. This is built in 0111; suite case D1 shows no pending version after a decline.
2. **Unreviewed submission: expires after 14 days.**
   - Expiry is **not a rejection** and not a finding of misconduct. It is recorded as `expired`, never as `declined`, and has no reason code.
   - The player sees: "Your photo wasn't reviewed in time. You can submit it again."
   - **The existing approved photo is never affected** by the expiry of a pending replacement.
   - **The player may resubmit at once,** within the normal upload limit.
   - *To build:* the expiry job, a new `expired` notice, and tests.
3. **Moderation records: minimal, kept 90 days.**
   - Contents: player id, photo version, approved or declined, reason code, moderator id, time. No image, no free text.
   - Deleted after 90 days.
   - **After account deletion: anonymised, preferably,** by removing the player id and moderator id and keeping only the counts. Whether to anonymise or delete at the data step is subject to privacy review. ⚖
   - *To build:* the purge and anonymisation function, and the append-only trigger opened for that function only.
4. **Legal holds:** §C.

## C. Legal-hold exceptions (both versions): documented and restricted
- **Only these may place a hold:**
  - a written request from a competent authority;
  - legal advice in a dispute that has been raised;
  - a report about a serious safety matter that is still under investigation.
- **Never placed:** for convenience, product analysis, or "in case".
- **Who and how:**
  - only an admin, through the existing `admin_set_legal_hold` on a report;
  - with a **reason and a review date**, logged in the moderation log;
  - no hold without a report record it attaches to.
- **Scope:** only the records tied to that report (its evidence copy and the related moderation records), not the player's other data.
- **Review:** every open hold is checked monthly. When it is released, the normal clock restarts with the existing 30-day grace (0101), then the records are deleted.
- **Visible:** the reports page lists every open hold with its age.

## D. Backups (both versions)
- **Proposed 30 days,** subject to verifying the actual lifecycle:
  - the verified-backup workflow's encrypted copy: a GitHub artifact, **30 days** by default (`keep_days`); verified in the workflow file;
  - Paul's two offline copies of each kept backup: **30 days (decided 4 Dec)**;
  - Supabase's own platform backups: **to be confirmed on the dashboard** for the plan in use (not verified here).
- A deleted photo or record can remain in a backup until that backup expires. The privacy text says so.

## E. Privacy text
- **Version A:** see #222 §7.
- **Version B:** "A photo that is not approved is deleted from our service at once. A photo that isn't reviewed within 14 days expires; your current photo stays, and you can submit again. We keep a short record of each photo decision (never the image) for 90 days; if your account is deleted, the record is anonymised. Copies in our encrypted backups are deleted when those backups expire, within 30 days. Records are kept longer only under a documented legal hold." ⚖

## F. What is NOT decided by this document
- ~~Which version applies~~: decided, version A (4 Dec).
- Legal confirmation of the periods and wording. ⚖
- Building and switching on: each needs its own approval.
