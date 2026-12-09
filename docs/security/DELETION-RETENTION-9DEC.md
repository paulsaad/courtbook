# Deletion and retention audit for the 0.8.0 tables (WS24), 9 Dec

Scope: every table added by 0123–0135, against account closure (0086: closing hides at once; the data step
anonymises the profile and removes personal data) and against retention. The older tables are covered in
`docs/m5/privacy-evidence.md` (unchanged).

Retention jobs run from the **deletion-retry schedule** (`vercel.json`, four times an hour → `push_maintenance`), so
they run whether or not push is activated.

| Table (migration) | Personal data | At account closing | Retention | Finding |
|---|---|---|---|---|
| `booking_confirmations`, `confirmation_baseline`, `confirmation_recovery_backoff`, `confirmation_missed` (0123) | Booking ids only | Booking anonymised by the data step; ids carry nothing | Kept with the booking | — |
| `push_devices` (0124) | Expo push token, installation id, platform, build, session id | **Deleted at once** by `push_forget_closing` (trigger on `account_deletions`); cascades to the outbox and challenges (D1) | 90 days after the last heartbeat | **R24-2** (below) |
| `push_outbox` (0124) | Ids, kind, badge | Cascades with the device | 7 days | — |
| `push_events` (0124) | Profile or game id | Consumed or pruned | 1 day | — |
| `push_settings`, `push_accounts` (0124) | Three preference switches, a badge counter | Stays with the anonymised profile; no content | Account lifetime | Acceptable: no personal content. Could be deleted at the data step |
| `notice_read_audit` (0124) | Who read which notice, by which surface and session | **Deleted at once** at closing (D1) | 30 days (`push_health` shows rows past 31 days) | — |
| `admin_support_access` (0125) | Admin id, club, booking, action, time (no contents) | Outlives the admin's account by design (no foreign key) | **None defined** | Open legal question Q5 (`lawyer-handover.md`): how long access records are kept |
| `staff_book_requests` (0128) | Staff id, a **hash** of the request (no guest name or phone), requested start | Unaffected (staff data) | Pruned 7 days after creation and 1 day after the requested start | — |
| `push_token_challenges` (0135) | Expo push token, nonce, installation, profile | Cascades with the device at closing | **Never pruned while the device lives** | **R24-1** |
| `payment_attempts` columns (0132) | Times and outcome only | Kept with the anonymised payment (accounting) | Account and accounting lifetime | Q5 |

## Findings

**R24-1 (low): expired possession challenges are kept for as long as the device lives.**
- A challenge holds the token and a spent nonce.
- At most 3 are created per token an hour (R14f), and the device's own row already holds the token. So the exposure is small, but nothing needs them after 10 minutes.
- Fix (draft 0135, our own unapplied migration): `push_maintenance` deletes challenges older than 1 day, in batches like the outbox. `0135_down` restores 0124's `push_maintenance`.
- Test: an old challenge is pruned and a fresh one is kept.

**R24-2 (low): the immediate device removal at closing is best effort.**
- `push_forget_closing` swallows any error (lock timeout 100 ms), so that account closure never fails because of push.
- If it fails, the sender's claim check still refuses every send to a closing account. But the token row stays until the 90-day lease ends.
- Fix (draft 0135): `push_maintenance` also deletes devices, challenges and read provenance of accounts that are closing or closed (`push_account_closing`).
- Test: closing with a device row locked leaves the row; the next maintenance removes it.

Neither changes a product policy; both close gaps between the stated retention and what the database does.

## Not changed

- The data step (0086) is not modified: the push tables are handled by their own trigger and maintenance.
- Legal retention periods (Q5) remain the lawyer's question. This audit only checks that what is stated is what runs.
