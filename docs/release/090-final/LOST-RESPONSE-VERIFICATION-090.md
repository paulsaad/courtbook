# Lost-response mechanism: what the acceptance covers and how to re-check it (WS7; Main, 13 Dec)

The independent acceptance (`docs/release/ws7/LOST-RESPONSE-REVIEW-090.md`, on Aux's `aux/090-p11-wip` `2881a8ee`) holds
only while these four files are byte-identical:

| File | git blob | sha256 |
|---|---|---|
| `mobile/lib/testFaults.ts` | `c42ac1d74d910cf6a83b0af417629ad5cba00016` | `ff5f297c2a1229a51ee753f401d53c6b73085e7302706a071dd73440c34e3f02` |
| `mobile/lib/pendingReservation.ts` | `e9f8fa34f5d96414c6aa95526f6cedaa013a35a7` | `072a3a898ee098ec6b2fea02646ecda940a60c02b198d7368b3bac2b53bc9a97` |
| `mobile/lib/testBuild.ts` | `ad42c4dbf2a21bd5dbe8bb011757195e78ff568a` | `a9d92766f16c8ceaaf57034814554a0a51e52c3b90f7a05b3b9c9b7011c50a1e` |
| `mobile/lib/appIdentity.ts` | `c4cc01a94610b9d7ec2692a993d6d3822a9fc06b` | `436248220aecbabd1119cc8ec0bf5d1459317e68ec92ee37a46e78aa2e2b3cd0` |

**Procedure (read-only):** `bash docs/release/ws7/verify-lost-response-files.sh <ref>`. Exit 0 = unchanged, the acceptance
carries over; exit 1 = changed or missing: a **new independent security review** is required.
Run today: `2881a8ee`, P11 `d7a7ed92` (#462) and `aux/090-arabic-ltr` `385a649a`: **unchanged**. Control: candidate 9
`56e79127` (older code) → CHANGED, exit 1.

**What was verified on 2881a8ee (unchanged since):**
- Restricted to staging synthetic fixtures: the fault hooks require the staging bundle id, a fixture account and a
  fixture club, checked at run time (`testBuild.ts`, `appIdentity.ts`).
- Production builds exclude it: the live bundle id makes every hook inert.
- Normal users cannot invoke it: no setting, link or payload turns it on.
- A repeated reservation after a lost response returns the existing booking (`replayed: true`); no second booking row;
  no duplicate ledger or payment row; another player's token and anonymous calls are refused (server idempotency 9/9).
- Broken implementations are detected: Aux's U1–U6 and C1–C6 and Main's M1–M6 controls all caught; journey 15/15.
