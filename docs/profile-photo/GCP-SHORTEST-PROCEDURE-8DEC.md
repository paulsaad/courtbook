# Google Cloud for photo screening: the shortest safe procedure for Paul (A6, 8 Dec)

Status: **procedure only. Nothing is deployed, armed, granted or changed by Main.**
- Uploads stay paused.
- The cut-off is not deployed.
- Vercel gets no impersonation access.

Every command is a read, or a step that needs Paul's own authorization at that row.

Sources (each holds the detail and the commands):
- `GCP-RUNBOOK.md` revision 4 (#364, `photo/cutoff-hardening-3`), §1–§13;
- `GCP-ISOLATION-10DEC.md` (#364): the trusted staging and production paths;
- `READINESS-9DEC.md`: WS18 exposure, WS19 federation, WS20 readiness.

## Essential: before any paid account and before uploads open (in this order)

| # | Step | Where | Read-only? | Done when |
|---|---|---|---|---|
| E1 | **Billing lock verification**: confirm `matchslot-photo-screening` is **not** locked to its billing account. A locked project cannot be cut off | console.cloud.google.com/billing/projects → `matchslot-photo-screening` | yes | no "locked" indicator (runbook §8.5, M1) |
| E2 | **My First Project spending inspection** (`project-ffef8a87-d2aa-4660-ab9`, same billing account, outside the budget and the cut-off) | Billing → Reports → group by Project, this month and last | yes | 0, or a known amount. Then decide G1: unlink it from this billing account, or leave it. **Never delete without knowing what it holds** |
| E3 | **Deploy the reviewed cut-off in dry-run mode** | Cloud Shell: `bash ops/gcp/billing-cutoff/deploy.sh <REVIEWED_COMMIT> <BILLING_ACCOUNT_ID>` (runbook §4) | no: authorization "deploy the billing cut-off in dry run" | "All preconditions hold"; function `matchslot-billing-cutoff` ACTIVE in `europe-west1`, `DRY_RUN=true` |
| E4 | **Synthetic verification messages** | Cloud Shell, the `send 10 / 100 / 250` block of runbook §5 | publishes test messages; billing untouched | logs: `none` for 10; `dry_run_would_disable` for 100 and 250; billing still enabled |
| E5 | **Vision quota investigation, then reduction** | read: `gcloud beta quotas info list --service=vision.googleapis.com --project=matchslot-photo-screening` (runbook §10). Then lower requests-per-minute to 10 and every unused feature to its minimum | the read is read-only; the reduction needs authorization | `preferences describe` shows the new values. Fixed quotas are recorded as fixed (they cannot be lowered) |
| E6 | **Daily application limit** (G2): proposed 200 a day for production, 50 for staging | today a code constant, `SCREENINGS_PER_DAY = 500` (`src/app/api/player-photo/route.ts`), passed to `take_photo_screening_unit`. Changing it is a reviewed code change, and per environment it needs a setting | no (Paul decides the numbers; Main makes the change) | `take_photo_screening_unit` refuses the unit after the cap |
| E7 | **Arm the cut-off** (only after E3–E4 on the same commit) | `deploy.sh … --arm 'arm billing cut-off on matchslot-photo-screening'` (runbook §7) | no: its own authorization | `DRY_RUN=false`; `send 10` → `none`. Never send ≥ 100 on the real project |
| E8 | **Trusted deployment identity, separate staging and production access** (G-1) | `GCP-ISOLATION-10DEC.md` | no: Paul creates `matchslot-photo-staging` and the provider conditions | each provider admits only `environment == "production"` of its own Vercel project. A Preview, and a cross-project token, are refused (verification 1–4 in that file) |

E8 comes before any Vercel impersonation grant. That grant, the Vercel environment variables and the resumption of uploads are **not** in this list. They follow the keyless runbook and the upload decision.

## Optional improvements (helpful, not required for safety)

| # | Step | Why optional |
|---|---|---|
| O1 | 100 % forecast alert (e-mail) | an earlier warning only; the cut-off acts on actual cost |
| O2 | Log-based alert on `billing-cutoff` errors or `billing_disabled` | free; tells Paul at once. Recommended, but the cut-off works without it |
| O3 | Delete the default subscription `matchslot-budget-alerts-sub` after E3 lists the trigger's own | tidiness only; harmless |
| O4 | Run the read-only check `bash ops/gcp/check.sh` before E3 | E3's script re-checks every precondition itself |
| O5 | The disposable-project disconnection drill (runbook §6) | proves the unlink on a throwaway project; worth doing before a paid upgrade, not needed during the trial |

## What each layer stops (why this order)

| Layer | Stops honest overuse | Stops code that holds a token | Immediate |
|---|---|---|---|
| Free trial (until upgrade) | yes | yes (the credit ends) | yes |
| E5 quotas | yes | **yes** | yes |
| E6 daily cap | yes | no (a token calls Vision directly) | yes |
| E7 cut-off | yes, after a delay | yes, after a delay | no |
| E8 trusted paths | — | narrows **who** can hold a token | yes |

**Shortest safe path while uploads stay paused:**
1. E1 and E2 (two read-only console pages, a few minutes).
2. E3 and E4 (dry run, about 20 minutes).
3. E5 (quotas).

Everything else waits for the upload decision.
