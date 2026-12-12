# Daily verified backups during the pilot: coverage today and the operational proposal (12 Dec)

Policy approved by Paul (12 Dec): daily verified backups during the pilot. **No schedule is activated by this
document.** Activating one is a separate authorization.

## 1. Existing coverage (verified 12 Dec, read-only)

| Layer | Status | How verified |
|---|---|---|
| Supabase automatic daily backups | **Not available on the Free plan.** Pro keeps 7 days, Team 14, Enterprise up to 30; point-in-time recovery is a paid add-on | Supabase documentation (below). The project's own records say both projects are on the Free plan (LAUNCH-READINESS.md LB2: "Free plan; manual backups only"). The current plan cannot be read from here (no dashboard or management access): **Paul confirms in the dashboard** (Database → Backups) |
| Repository backup workflow | `db-backup.yml`: a **manual** verified backup (dump, restore into a throwaway Supabase on the runner, every count and fingerprint compared, then AES-256 encrypted). **No `schedule:` trigger**: nothing runs on its own | the workflow file on `main` and on int |
| Last verified live backup | 20 Nov (run 44820813184, `live-backup` approved by Paul); its artifact is no longer listed | GitHub API, read-only |
| Last kept staging backup | 9 Dec, run 48274113276, artifact `courtbook-staging-20261209-0949` | GitHub API, read-only |

So during the pilot there is today **no automatic backup at any layer**. Every backup is a manual run.

## 2. Proposal

### Option A (recommended): Supabase Pro on the live project, plus the daily verified run

- Pro gives Supabase-managed daily backups kept 7 days, restorable from the dashboard.
- A Supabase backup is not verified by us. So keep our own verified run once a day as well.
- Cost: the Pro plan (Paul's purchase; LB2 already lists it as a launch blocker).

### Option B: Free plan, our daily verified run only

- One verified live backup per club day. It is the only copy, so the encrypted artifact is also downloaded to Paul's own
  storage.

### The daily run (both options)

| Item | Proposal |
|---|---|
| When | once per club day, after closing (about 23:30 Beirut), plus before every live migration (the live workflow already requires one under 12 hours old) |
| What | `db-backup.yml`, source live, `keep_days` 30 |
| Verification | the existing restore-and-compare step; a red run keeps nothing and is reported |
| Approval | today every live run waits for Paul's approval of `live-backup`. A schedule that waits for approval at 23:30 every day is not a working schedule. Two choices for Paul: (1) keep it manual and approve once a day; (2) a separate environment for the scheduled backup only (read-only database role, its own secrets, no approval), which is a change to secrets and environments: **external configuration, separately authorized** |
| Retention | 30 days of encrypted artifacts on GitHub; weekly download to Paul's own storage. The retention period itself is part of P3 (legal review) |
| Monitoring | a failed or missing daily run is a pilot health finding (OPERATIONS-CAMPAIGN-IV.md H-checks) |
| Restore rehearsal | once before the pilot opens: restore the latest live backup into a scratch project and run the read-only checks (never over live) |

### What activation would need (not done)

1. Paul's choice of A or B, and of approval mode (1) or (2).
2. For (2): a reviewed PR adding a `schedule:` trigger limited to source live and the new environment, and Paul creating
   that environment and its secrets.
3. A first scheduled run watched end to end.

## Sources

- Supabase, Database Backups: https://supabase.com/docs/guides/platform/backups
- Supabase pricing: https://supabase.com/pricing
