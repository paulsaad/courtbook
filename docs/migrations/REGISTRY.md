# Migration number registry (authoritative; update in the same PR that claims a number)

Never reuse a number. Never edit a migration that any shared database has applied. A workstream claims its numbers
here first; a reserved number that is later abandoned stays retired.

| Number(s) | Owner / PR | Status (3 Dec) |
|---|---|---|
| 0001–0093 | — | applied on live and staging |
| 0094–0098 | old M12 line (#107 base) | **retired numbers**: never applied anywhere; the M12 port moves them to 0105–0109 |
| 0099–0102 | 0.5.0 (staff moves, sports catalogue, player photos, chat notices) | applied on staging; pending on live |
| 0103 | #170 table privileges | reserved (separately gated). M12's old `0103_m12_court_price_never_online` moves to 0110 |
| 0104 | #190 MatchSlot player texts | reserved, draft |
| 0105–0110 | M12 port (fee_online, reconciliation, whole cents, closed-account fees, late charges, court price never online) | reserved, port in progress |
| 0111 | photo pre-approval (`feat/photo-preapproval`) | reserved, draft |
| 0112 | Apple revocation credentials (`0112_apple_token_revocation.sql`, draft PR) | in review; applied nowhere |
| 0113 | admin sports catalogue (only if a migration proves necessary) | reserved |
| 0114 | M12 follow-up: MatchSlot fault refund, money owed back visible to the player (#199; after 0110) | reserved |
| 0115 | booking notices, read-by-destination, unread count, notice failure log (#258) | draft PR; applied nowhere |
| 0116 | coach reports and report escalation (#267) | draft PR; applied nowhere |
| 0117 | automatic photo screening (#254) | draft PR; applied nowhere |
| 0118 | refunds owed back too long in the reconciliation health (#266) | draft PR; applied nowhere |
| 0119 | booking notice delivery retry: queue, automatic retry, monitoring (`notify/delivery-retry`, follow-up to #268) | draft PR; applied nowhere |
| 0120 | **retired number**: Realtime was drafted as 0120 and renumbered 0122 (6 Dec) before it was applied anywhere, so the activation stays last | never applied anywhere |
| 0121 | conversations and read state: message numbers in commit order, read cursors, inbox, atomic read-through, notice versions, audited admin recovery, closing accounts leave the queue | draft PR; applied nowhere |
| 0122 | notifications published for Supabase Realtime (activation; own phrase) | draft PR; applied nowhere |
| 0123+ | next claim | free (the workflow rehearsals plant 0199 as an unreviewed number) |
