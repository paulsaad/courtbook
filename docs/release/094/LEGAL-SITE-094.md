# matchslot.app legal site: Vercel, DNS, publication and the later move to the full website (Main, 19 Dec)

This replaces `docs/release/093/LEGAL-SITE-DNS-VERCEL.md`.

**State, 19 Dec.** Read in Paul's Vercel dashboard (Pro plan): the team has only `courtbook` (production, branch `main`)
and `courtbook-staging`. `matchslot-legal` **does not exist yet**. I tried to create it from the built-in browser, but
Vercel's import page kept its Deploy button disabled, so nothing was created. The steps below are for Paul.

## Design
- **The project.** A separate Vercel project, `matchslot-legal`. It builds the same repository with
  `NEXT_PUBLIC_SITE_SURFACE=legal` and has no database keys.
- **What it serves.** Only `/privacy`, `/terms`, `/delete-account` and `/support`. Every other path answers
  307 → `/support` (`src/lib/siteSurface.ts`, `src/proxy.ts`; `supabase/tests/legal_site/run.sh` 9/9).
- **The four URLs never change.** The app and the store forms use `https://matchslot.app/privacy`, `/terms` and
  `/delete-account` (`mobile/lib/legal.ts` `WEBSITE_URL`). The full website serves the same four paths, so the move
  later is a **domain move between two Vercel projects in the same team**. It needs no DNS change and no new URL in any
  store form.
- **What builds.** Only the `legal-web` branch, which Main creates on Paul's GO. Nothing else builds there.

## Paul: Vercel (about 10 minutes)

| Step | Where and what exactly | You should see |
|---|---|---|
| V1 | vercel.com → **Add New… → Project** → `paulsaad/courtbook` → **Import**. Project Name: `matchslot-legal`. Open **Build and Output Settings** → Build Command → switch **Override** on → type `echo "matchslot-legal builds only from legal-web" && exit 1`. Do **not** add environment variables here. Leave Code Reviews off. **Deploy** | The project is created. Its first build (from `main`) **fails on purpose**, so nothing is served |
| V2 | matchslot-legal → **Settings → Environment Variables** → add `NEXT_PUBLIC_SITE_SURFACE` = `legal`, environment **Production** only. Add `SITE_URL` = `https://matchslot.app`, **Production** only. Nothing else: no Supabase, Sentry, Gmail or Apple variable | Two variables, Production |
| V3 | **Settings → Git**: set Production Branch to `legal-web`. In **Ignored Build Step**, choose Custom and enter `[ "$VERCEL_GIT_COMMIT_REF" = "legal-web" ] && exit 1 \|\| exit 0` | Save. Later pushes to other branches show "Canceled by Ignored Build Step" |
| V4 | **Settings → Build and Deployment** → Build Command → switch **Override** off | The default (`next build`) |
| V5 | **Settings → Cron Jobs** (if shown) → **Disable**. The repository's 15-minute deletion schedule (`vercel.json`) belongs to the real website. On this project it would only be redirected | Cron jobs disabled |
| V6 | **Settings → Domains** → Add `matchslot.app`. Then add `www.matchslot.app` and choose **Redirect to matchslot.app (308)** | Both show "Invalid Configuration" with the exact DNS records to add. **Copy those values** |

## Paul: DNS at Namecheap (about 5 minutes)

| Step | What exactly | You should see |
|---|---|---|
| N1 | Namecheap → Domain List → `matchslot.app` → **Manage → Advanced DNS**. **Take a screenshot first** (it is the undo) | The current records |
| N2 | Delete only the records for **`@` and `www`** that are parking or redirect records (URL Redirect, CNAME to a parking page). **Leave every MX, TXT and mail-forwarding setting as it is**: `support@matchslot.app` forwarding depends on them | Only the `@` and `www` web records are gone |
| N3 | Add an **A record** for `@` and a **CNAME** for `www`, with the exact values Vercel showed in V6. TTL Automatic | Within minutes, Vercel → Domains shows both as Valid, and the certificate is issued |

At this point `https://matchslot.app` answers Vercel's "no deployment" page: nothing is published yet. The app's legal
gate still refuses, correctly.

## Main: publication on GO "AUTH-LEGAL-WEB" (after L0 and D2 in `LEGAL-DECISIONS-094.md`)
1. **The final commit.** On the approved legal text:
   - set `LEGAL_STATUS = "final"`, the `LEGAL_UPDATED` date and the address (D2);
   - CI green;
   - `supabase/tests/legal_site/run.sh` passes.
2. **The branch.** Push that commit as `legal-web`. Only `matchslot-legal` builds it.
3. **Checks from outside:**
   - HTTPS on both names;
   - `www` → apex (308);
   - the four pages answer 200;
   - no noindex, and `robots.txt` allows them;
   - every other path → `/support`;
   - `node mobile/scripts/check-legal-pages.mjs` passes against `https://matchslot.app`.
4. **The closed-test checks.** Paul approves the reruns of the closed-test checks (Android first). The build then passes its gate.
5. **Store forms.** Paul enters the URLs:
   - Play Console → App content → Privacy policy: `https://matchslot.app/privacy`;
   - Data safety → Delete account URL: `https://matchslot.app/delete-account`.

**Updating a page later:**
- a new commit is pushed to `legal-web`, on Paul's GO;
- the previous deployment stays one click away: Vercel → Deployments → ⋯ → Promote.

## The later move to the full MatchSlot website (production launch, R5)
1. The production project `courtbook` is ready on `main`, with its database and secrets, verified on its `*.vercel.app` address.
2. Remove `matchslot.app` and `www.matchslot.app` from `matchslot-legal` → Domains.
3. Add both to `courtbook` → Domains. They are in the same team, so the DNS records stay the same and the certificate is reissued in minutes.
4. Main checks:
   - the four legal pages answer 200 on the full site;
   - the app's legal check passes;
   - sign-in works on `https://matchslot.app`.
5. **Rollback:** move the two domains back to `matchslot-legal`, which stays untouched for two weeks. Then delete it.

The legal text keeps one source (`src/app/privacy`, `terms`, `delete-account` on the same code line), so the two sites
can never disagree.

## Undo, at any step
- **N2–N3:** restore the records from the N1 screenshot.
- **V6:** remove the domains.
- **V1–V5:** delete the project. It holds no data and no secret.
