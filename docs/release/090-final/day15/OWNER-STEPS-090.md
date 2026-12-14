# What only Paul can do, in order (WS33, Main, 14 Dec)

Read-only checks first, then approvals. **No secret value is ever typed into a chat, a screenshot or a document.**
Each step says what to open, what to look at, and what to send back. One screenshot per step, no repeats.

## Part 1 — read-only checks (about 15 minutes, changes nothing)

| # | Where | What to look at | Send back |
|---|---|---|---|
| O1 | GitHub → `paulsaad/courtbook` → Settings → Secrets and variables → Actions | The **names** and **"Updated"** dates of the repository secrets (values are never shown by GitHub) | One screenshot of the list |
| O2 | GitHub → same page → Environments → `staging`, `live`, `backup-live` (if it exists) | "Required reviewers: paulsaad" and "Allow administrators to bypass" **off** | One screenshot per environment |
| O3 | Sentry → Settings → Subscription | The plan name (Developer) and "Cron Monitors: 1" | One screenshot |
| O4 | Vercel → courtbook-staging → Settings → Environment Variables | That `PUSH_ENABLED`, `NEXT_PUBLIC_PHOTO_UPLOADS` and `REAL_PAYMENTS` are **absent or off** (names only) | One screenshot |
| O5 | Healthchecks.io (the account of the auth-mail monitor) | The check list: the auth-mail check is "up" | One screenshot |

## Part 2 — decisions (each one independent; say yes or no per line)

| # | Decision | What happens if yes | If no |
|---|---|---|---|
| D1 | Review and approve the integrated revision **#481 `prep/090-final-6`** (after an independent review) | It becomes the release candidate to freeze | Stays a proposal |
| D2 | Accept the website reception additions (**#479**): staff notes, shortening, end-of-day staff close, the player's proposal box, refused-removal fix, "Unavailable" | They are in the release | Remove by reverting #479's merge from prep-6 (one revert) |
| D3 | Push monitoring at $0 with Healthchecks.io (**PUSH-MONITORING-RECOMMENDATION-090.md**) | Main prepares the small code change on a separate branch; nothing is activated | c10 stays; push cannot be activated without a monitor |
| D4 | B2 backups: approve creating the bucket and keys (**#466**, steps A–E) | Paul creates them himself following the steps | Backups stay as today |
| D5 | Staging backup approval cadence: daily or weekly | One tap per run | — |
| D6 | Release authorization, in this order: freeze → staging promotion → staging verification → app builds → physical acceptance → live | Each step is a separate "yes" (PROMOTION-REGISTER, §M of the report) | Nothing moves |

Two Claude sessions on the same GitHub account are **not** two approvers. Only Paul approves an environment gate.
