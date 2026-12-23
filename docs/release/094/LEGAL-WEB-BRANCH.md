# legal-web: the legal-only site's deployment branch (Main, 19 Dec night)

This branch is deployed by the Vercel project `matchslot-legal` (production branch `legal-web`). It is never merged
back into int or main.

**Why its vercel.json has no schedule.** The repository's `vercel.json` declares the `deletion-retry` schedule (four
times an hour, `/api/internal/deletions/retry`). On a production deployment Vercel registers it. The legal-only project
has no database keys and its proxy sends that route to `/support`, so the calls would do nothing, but the schedule would
still exist and need disabling by hand after the first deployment. This branch omits it instead: no schedule is
registered, and nothing has to be remembered afterwards.

The deletion worker itself is unaffected: it runs in the application's project (staging today, production later) from
int's `vercel.json`. `src/lib/deletion/schedule.test.ts` and `src/app/legal.test.tsx` check the schedule there and
accept its absence only on this branch (this file present, `schedules` absent).

When the full website takes over matchslot.app, this branch and the `matchslot-legal` project are retired.
