# MatchSlot: exact release-branch allowlist for the GitHub environments (proposal for Paul, 12 Dec)

Aux, 12 Dec. **Nothing here has been changed:** Paul applies these settings himself.

Paul's rule: no unrestricted `cand/*` or `main` access to the release environments. Historical branches stay in the
repository, but none of them can publish.

## How the protection works

Every job that can build, publish or change a database runs in a GitHub environment that holds its secrets and waits
for Paul's approval. An environment set to **Selected branches and tags** accepts a run **only** from the names listed:
- no wildcard means no `cand/*`;
- an empty list means no branch at all.

A historical branch keeps its old workflow files, which may lack today's guards. Its runs fail before any secret is
handed out, because the environment refuses its ref. The branch itself is untouched.

Workflows and environments in use, and every ref that ran them (GitHub run history, 12 Dec):

| Environment | Used by | Refs that ran it |
|---|---|---|
| `eas` | Mobile build, Mobile update, Credential check (staging app) | `build/080-c9` (0.8.0 #21 and #23), `int/pilot-26nov-staging`, `main`, and older feature branches |
| `eas-live` | the same workflows (live app) | not used for a live release |
| `staging-db` | Staging database, Credential check | `int/pilot-26nov-staging` (82 runs) and older branches |
| `live-db` | Live database | none on record |
| `staging-backup` / `live-backup` | Database backup | `main`, `ops/080-staging-preflight`, `ops/staging-backup-keep`, `db-backup-staging` |
| `staging-deletion-retry` | Deletion retry (every 15 min, scheduled) | `main` (a schedule always runs on the default branch) |

## The allowlist (exact names, no patterns)

| Environment | Allowed branches | Notes |
|---|---|---|
| `eas` | `build/080-c9` | The ref of the installed 0.8.0 builds (Android #21, iOS #23). Keeps an approved 0.8.0 update or rollback possible. Its workflows check the native fingerprint against the installed builds. |
| `eas` (later) | `cand/090-app-p3` | **Add only when you choose p3** as the 0.9.0 build candidate (or the p-number you choose). Remove the 0.9.0 name again if that candidate is replaced. |
| `eas-live` | *(none)* | No live release is authorized. Add the exact live release branch name when one is. |
| `staging-db` | `int/pilot-26nov-staging` | Main's staging database branch. **Main to confirm** before you save. |
| `live-db` | *(none)* | |
| `staging-backup` | `int/pilot-26nov-staging` | Main to confirm. `ops/080-staging-preflight` (9 Dec) can be added only for a run you approve on that day. |
| `live-backup` | *(none)* | Add the live release branch when the live preflight needs it. |
| `staging-deletion-retry` | `main` | Unchanged (already limited to `main`, per its workflow header). It holds only the deletion-retry secrets, cannot build or publish, and the schedule needs it. |

**Tags:** allow none in any environment.

`main` is in no build, publish or database environment. Its old mobile workflows lack the 0.9.0 stage and OTA guards.

## Steps (GitHub website, repository settings, administrator)

For each environment in the table:
1. Open GitHub → `paulsaad/courtbook` → **Settings** → **Environments**, then the environment's name (for example
   `eas`).
2. Under **Deployment branches and tags**, choose **Selected branches and tags**.
3. Delete any existing rule that is not in the table, such as `main`, `*`, `cand/*` or `int/*`.
4. **Add deployment branch or tag rule** → Ref type **Branch** → type the exact name, for example `build/080-c9`, then
   **Add rule**. Repeat for each name in the table.
5. For an environment marked *(none)*, leave the list **empty** after choosing "Selected branches and tags". Nothing can
   then run in it.
6. Under **Deployment protection rules**, keep **Required reviewers: Paul** and tick **Prevent self-review** if it is
   offered.
7. **Save protection rules.**

**What you should see:** the environment page lists only the names from the table, and "Deployment branches and tags"
says *Selected branches and tags*.

## Keep the allowed branches themselves safe

An allowlist is only as strong as the branches on it: whoever can push to `build/080-c9` can publish through `eas`.
Add one ruleset:
1. Settings → **Rules** → **Rulesets** → **New ruleset** → **New branch ruleset**.
2. Name it `release-refs`, with Enforcement **Active**.
3. **Target branches:** add these branches by exact name: `main`, `build/080-c9`, `int/pilot-26nov-staging`, and
   `cand/090-app-p3` when added.
4. Rules:
   - Restrict deletions;
   - Block force pushes;
   - Require a pull request before merging;
   - Require status checks to pass: "Mobile checks" and "Website checks".
5. **Create.**

**Preserve the history** with a second ruleset, `history-preserved`, Enforcement **Active**:
- **Target branches**, by pattern: `cand/**`, `build/**`, `deploy/**`, `prod/**`, `int/**`, `rel/**`.
- **Rule:** Restrict deletions, and Block force pushes.
- This stops a branch being deleted or rewritten. It does not let any of them publish: only the environment lists above
  decide that.

## Check afterwards (Aux, read-only, once you say it's done)

Aux reads the environments' branch policies through the API. The policy endpoints are blocked from this session, so you
may need to paste a screenshot instead.

Expected result:
- a dispatch from `int/090-native-q` to Mobile update **fails at "waiting for environment"** with "Branch is not allowed
  to deploy to eas due to environment protection rules";
- a dispatch from `build/080-c9` reaches your approval as before.

Aux will not dispatch anything without your authorization. The first check is done the next time you authorize a run.
