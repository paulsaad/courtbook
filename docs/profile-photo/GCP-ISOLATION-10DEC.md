# Photo screening: trusted staging and production paths (qualification §7, 10 Dec)

Status: design for review, attached to #364. Nothing is configured. The cut-off is not deployed, and no Vercel impersonation access is granted. Uploads stay paused.

## The problem

**The application cap does not bind code that holds a token.** The 200 a day (G2) is enforced in the database, and the website asks for a unit before calling Vision. Code that can obtain a Google token can call Vision directly. Only these bound it:
- Google-side limits: quotas, and the budget cut-off with its delay;
- who can obtain a token at all.

**Who can obtain a token today (#360).** The provider's condition admits every deployment of the Vercel project `courtbook-staging`, in all environments, Preview branches included.

**Production-only (K2) is not enough on its own.** Profile photos must also be testable on staging, and a production-only rule would rule that out.

## Design: two trusted paths, one per environment, nothing for previews

| | Production path | Staging path |
|---|---|---|
| Google Cloud project | `matchslot-photo-screening` (existing) | **`matchslot-photo-staging`** (new, its own billing budget) |
| Why a separate project | Vision quotas, budgets and the cut-off are per project. One project cannot give staging a smaller, separate ceiling | Staging's own quota (e.g. 5 requests/min), its own budget (e.g. 20 SEK) and its own cut-off |
| Workload identity pool / provider | `vercel` / `vercel-prod` | `vercel` / `vercel-staging` (a pool in each project, or one pool with two providers) |
| Attribute condition | `assertion.owner == "<team>" && assertion.project == "<production Vercel project>" && assertion.environment == "production"` | `assertion.owner == "<team>" && assertion.project == "courtbook-staging" && assertion.environment == "production"` |
| Service account | `vision-prod@matchslot-photo-screening` | `vision-staging@matchslot-photo-staging` |
| Binding (K4, condition repeated at the binding) | `roles/iam.workloadIdentityUser` on the SA for `principalSet://…/attribute.environment/production` of that project only | the same, for the staging project |
| Roles of the SA | the least role Vision requires (runbook §8), nothing else | same |
| Previews (any branch) | **never**: `environment == "preview"` matches neither condition | **never** |
| Application cap (G2) | 200 a day | e.g. 50 a day (database setting on staging) |
| Cut-off | #364, armed after its dry run | the same function, deployed in the staging project with its own budget id; armed or dry run as Paul decides |

**Testing a photo change.** Deploy that branch to the **staging site's production deployment** (`courtbook-staging`, environment `production`), never a Preview. That is an explicit, deliberate act; a branch push is not.

**Crossing is impossible by construction.**
- The staging site's token is accepted only by the staging provider.
- That provider only lets the staging SA be impersonated.
- The staging SA has rights only in the staging project.
- The production site likewise.
- The website reads the project, audience and SA from per-environment variables. A crossed configuration fails closed (`auth_config_invalid`, already in `screening.ts`).

## Verification at configuration (Paul, read-only after each step)

1. `gcloud iam workload-identity-pools providers describe` for each provider: the condition shown equals the table above.
2. `gcloud iam service-accounts get-iam-policy`: one `workloadIdentityUser` member per SA, the environment-scoped principal set.
3. A Preview deployment asks for a token: refused. The staging site asks the production provider: refused. The production site asks the staging provider: refused.
4. Quotas lowered in both projects before any key or credit (runbook §10). No SA key exists in either project (`gcloud iam service-accounts keys list`: only system-managed).

## Exposure after the change (paid account assumed)

| Who | Can spend | Bound by |
|---|---|---|
| The production site | production Vision | app cap 200/day, quota, cut-off |
| The staging site | staging Vision only | app cap, a smaller quota, its own budget and cut-off |
| A Preview, any branch | nothing | no token |
| Someone with a leaked Vercel OIDC token | at most the environment it was minted for, for its lifetime (minutes) | quota, cut-off |

## Decisions for Paul

- **G-1.** Create the staging photo project. This is the only way to give staging its own Google-side ceiling. Alternatively, accept staging testing against production's project with the staging site trusted, but then staging spends production's quota.
- **G-2.** Confirm 200/day for production and propose 50/day for staging.

This replaces recommendation K2+K4 of `READINESS-9DEC.md` (production-only), which would have ruled out safe staging tests.
