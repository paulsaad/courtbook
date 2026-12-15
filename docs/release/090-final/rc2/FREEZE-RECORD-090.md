# 0.9.0 freeze record (Step 1 of EXECUTION-090-STAGING.md, revision 3)

On 15 Dec 2026 Paul authorized Step 1 only: `freeze 233947bbd94a274336884c8202bb41f18b8a0403`. Main carried it out. Nothing else was authorized, and nothing else was done: no backup, migration, deployment, build or activation.

## Checks before

| Check | Result |
|---|---|
| `int/pilot-26nov-staging` on GitHub | `e7209cba9c0d959dcbd6d0daf4afb51f8bbaa920` (unchanged) |
| `e7209cba` is an ancestor of `233947bb` | yes |
| `233947bb^{tree}` | `4697cca652fd69cd8d5994f3067a3f171ffd3d13` |
| `c625f7db^{tree}` | `5a4018e1a0539a1b82e85840a7386f6bb34fbf4e` |
| `233947bb^` | `c625f7db` |
| #497 and #498 heads | `c625f7db` and `233947bb`, unchanged |

## The freeze

- **The fast-forward:** `git push origin 233947bb…:refs/heads/int/pilot-26nov-staging` gave `e7209cba..233947bb`. No merge commit and no rebase, so both reviewed commits keep their identities.
- **The tag `rel/0.9.0-staging-frozen` was NOT created.** This session's connection to GitHub refused it twice through `git push` (the connection was dropped) and once through the API (403: "write access to this GitHub API path is not permitted through this proxy"). It was not tried any other way.
  - No later step reads the tag. Each one names the commit `233947bb` directly.
  - Paul may create it himself, or leave it out.

## Checks after

| Check | Result |
|---|---|
| Branch head | `233947bbd94a274336884c8202bb41f18b8a0403` |
| Branch tree | `4697cca652fd69cd8d5994f3067a3f171ffd3d13` |
| `post-freeze-check.sh c625f7db <head>` | PASS, 16 paths, all from the promotion |
| `CONTRACT_REF=498c3154 release-verify.sh <head> numbered --integrated` | PASS |
| #497 | merged (closed by the fast-forward) |
| #498 | open; its base is `rc/090-rc2-final4` |
| Vercel `courtbook` and `courtbook-staging` | "Canceled by Ignored Build Step": nothing deployed |

**CI on the integration branch** (push runs on `233947bb`), all success:
- Database checks 49545458426: database-regression, browser-journeys, stage-compat.
- Mobile checks 49545458543: checks, layout, stage-compat.
- Website checks 49545458458: web.
- Workflow checks 49545458551: credentials. It includes:
  - GitHub's real tree of `233947bb` giving the reviewed backup implementation `f09b80fd…`;
  - `staging-db` order PASS;
  - stage attestation PASS.

## State now

- **Integration branch:** at `233947bb`.
- **Staging database:** at 0135, untouched.
- **`staging-web`:** at `62c3fefb`, untouched.

The next step is Step 2 (read only: the staging endpoint and TLS check). It needs its own authorization.
