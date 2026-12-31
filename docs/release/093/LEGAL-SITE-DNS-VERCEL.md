# matchslot.app legal pages: Vercel and DNS steps (Main, 19 Dec)

This updates `docs/release/090/LEGAL-SITE-PLAN.md`. Nothing has been created, changed or deployed.

**Correction of my 12:10Z note.** That note proposed a legal-only release built on `main`, which is the production
project. The right route is the **legal-only site** that already exists (16 Dec, WS8). It is a separate Vercel
project, `matchslot-legal`, with no database keys. It serves only `/privacy`, `/terms`, `/delete-account` and
`/support`; every other address answers 307 → `/support`.

Under this route:
- the production project `courtbook`, branch `main` and the live database are **not touched**;
- the tests run against the 0.9.0 legal code.

Qualification: `supabase/tests/legal_site/run.sh` on `next/093-legal-4` passes **9/9**. The new W9 builds with the
project's two variables and shows the site is indexable.

## Corrections to the 16 Dec plan

1. **Two variables, not one.** Besides the switch, `SITE_URL=https://matchslot.app` is required. Without it the layout
   marks every page "noindex", and the app's legal-page gate refuses it. `VERCEL_ENV=production` is set by Vercel
   itself on production deployments.
2. **Contact:** `matchslot.contact@gmail.com` (D6). The `support@matchslot.app` forwarding is **no longer needed** for
   the pages. Its mail records stay as they are.

## Steps (each needs its own GO; L4 and L6 make the pages public)

| Step | Who | Exactly what | You should see |
|---|---|---|---|
| L1 | Paul | Vercel → **Add New… → Project** → import `paulsaad/courtbook`. Project name **`matchslot-legal`**. Framework: Next.js. Do not deploy yet: open the project's Settings first | A new project with no domains |
| L2 | Paul | `matchslot-legal` → Settings → **Environment Variables**. **Production only**: `NEXT_PUBLIC_SITE_SURFACE` = `legal` and `SITE_URL` = `https://matchslot.app`. **Nothing else**: no Supabase, Sentry, Gmail or Apple variables | Two variables, Production |
| L3 | Paul | Settings → Git → **Production Branch** = `legal-web`. Settings → Git → **Ignored Build Step** → Custom: `[ "$VERCEL_GIT_COMMIT_REF" = "legal-web" ] && exit 1 \|\| exit 0` | Only `legal-web` builds; every other branch is skipped |
| L4 | Main, on Paul's GO **"AUTH-LEGAL-WEB"** | Create `legal-web` at the approved **final** legal tree. This needs the postal address, counsel's answers and `LEGAL_STATUS = "final"` with the date | Deployment Ready on `matchslot-legal-….vercel.app`. Main checks the four pages 200, other addresses 307 `/support`, no database address in the code, no draft notice, and the date shown |
| L5 | Paul | `matchslot-legal` → Settings → **Domains** → add `matchslot.app`, then `www.matchslot.app` with **Redirect to matchslot.app (308)** | Each domain shows "Invalid configuration" and the exact DNS record to add |
| L6 | Paul | **Namecheap** → Domain List → `matchslot.app` → Manage → **Advanced DNS**. Take a screenshot first. Delete the parking records (the URL Redirect on `@` and `www`, if present). Add the **A record on `@`** and the **CNAME on `www`** with exactly the values Vercel's domain card shows. **Never a CNAME on `@`.** Leave MX and TXT (mail) and the `staging` record untouched | After a few minutes, Vercel shows both domains **Valid Configuration**, then a certificate is issued |
| L7 | Main | From outside: HTTPS on both names; `www` → apex; the four pages 200; `/robots.txt` allows the site; no noindex on a final page. Then the app's own gate check from GitHub (a checks-only run) | All pass |
| L8 | Paul, after L7 | Approve the **closed-test checks-only reruns** (Android and iOS) from `release/closedtest`. Then enter the store URLs: Play Console → Policy and programs → App content → **Privacy policy**: `https://matchslot.app/privacy`; **Data safety → Data deletion**: `https://matchslot.app/delete-account`; App Store Connect → App Privacy → **Privacy Policy URL**, and the Support URL `https://matchslot.app/support` | The legal-page gate passes; both consoles accept the URLs |

**Undo, at any step:**
- L5/L6: remove the domains and restore the DNS records from the screenshot.
- L4: delete `legal-web`, so the project serves nothing new.
- L1–L3: delete the project.

**At the production launch (R5):** move the domain from `matchslot-legal` to the production project. Remove it here, add it there.

## What must be true before L4 (the pages go public)

- Every marked item is resolved:
  - **Postal address:** Paul (D2).
  - **Counsel's answers:** `COUNSEL-QUESTIONS.md`.
- `LEGAL_STATUS = "final"` with the `LEGAL_UPDATED` date. The website tests refuse "final" while any marked item remains.
- **CI green** on the final legal tree, and the legal-site qualification run passes.

## Not done

No Vercel project, variable, branch, domain or DNS record was created or changed. Nothing was published.
