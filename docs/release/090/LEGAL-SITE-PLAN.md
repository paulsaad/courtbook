# matchslot.app legal pages: the legal-only site (Paul's decision 3, 16 Dec). Prepared; nothing created or changed

**Goal:** `https://matchslot.app/privacy`, `/terms`, `/delete-account` and `/support` are public for the stores, before the
application itself is launched on that domain. Nothing else is served there.

**No additional recurring cost.**
- The Vercel team `paul-bc50` is on **Pro** (upgraded 2 Dec). A project costs nothing extra on Pro; it shares the team's
  included usage, and four static pages are far inside it.
- The domain is already paid (Namecheap, two years). Vercel's certificate is free.
- Nothing here needs Supabase: the legal-only build has **no database keys at all**.

**What the code does (built and tested, off by default):** `src/lib/siteSurface.ts`, `src/proxy.ts`, `src/app/layout.tsx`.
- `NEXT_PUBLIC_SITE_SURFACE=legal` serves only the four pages and the files they need.
- Every other address answers `307 → /support`: the home page, sign-in, `/api/…`, admin, club pages and look-alike paths.
- No database client is ever built, and no navigation bar is shown.
- Tests: `src/lib/siteSurface.test.ts`. The real proxy is run with the switch on and without database keys.
- Local build check: `docs/release/090/LEGAL-SITE-PLAN.md` §4 (result recorded below).

## 1. Steps, each with its own GO (nothing done)

| Step | Who | What | Undo |
|---|---|---|---|
| L1 | Paul | Vercel → Add New → Project → import `paulsaad/courtbook`. Name: **`matchslot-legal`**. Framework: Next.js | Delete the project |
| L2 | Paul | Settings → Environment Variables. **Production only:** `NEXT_PUBLIC_SITE_SURFACE` = `legal`. **No other variable.** No Supabase, no Sentry, no secrets | Remove the variable |
| L3 | Paul | Settings → Git → Production Branch = **`legal-web`**. Settings → Git → Ignored Build Step: `[ "$VERCEL_GIT_COMMIT_REF" = "legal-web" ] && exit 1 \|\| exit 0` (builds `legal-web` only) | Change it back |
| L4 | Main, with Paul's GO | Push `legal-web` = the reviewed release tree (the legal text Paul approves), and nothing else. I then check the four pages, `/login` → 307, `/api/x` → 307, and that no Supabase address appears in the page code | Delete the branch |
| L5 | Paul | Settings → Domains: add `matchslot.app` and `www.matchslot.app` (redirect `www` → apex) to **this** project | Remove the domains |
| L6 | Paul | Namecheap DNS P1 and P2 (the 2 Dec checklist): delete the parking records, then add an A record on `@` and a CNAME on `www`, with the exact values Vercel's domain card shows. **Never a CNAME on `@`.** The MX and TXT records for e-mail are untouched | Restore from the screenshot taken first |
| L7 | Main | Check: HTTPS on both names, `www` → apex, the four pages from a phone on mobile data (Alfa and Touch) and on Wi-Fi, e-mail forwarding still works | — |

**At the production cutover (R5)** the domain moves to the production project: remove it here, add it there. The legal
project is then deleted or kept as a fallback.

## 2. What must be true before L6 (the store URLs going public)
- The legal text is **final**: operator, postal address, governing law, and the lawyer's review (Paul's decision 4: pending). Until then the pages show "[Decision needed]" marks, and a store reviewer would see them.
- `support@matchslot.app` forwarding is verified (Paul's decision 8). The pages name it as the contact.

## 3. Not done
No Vercel project, variable, branch, domain or DNS record was created or changed. Nothing was deployed.

## 4. Local build check (no database keys)
Run on `1ed26e7f` (16 Dec): `NEXT_PUBLIC_SITE_SURFACE=legal next build` with **no** Supabase or other variable, then
`next start` on 127.0.0.1.
- The build succeeded.
- `/privacy`, `/terms`, `/delete-account` and `/support` answer **200**, with their titles. None of them contains a
  Supabase address or the navigation bar.
- These answer **307 → /support**: `/`, `/login`, `/auth/callback`, `/api/account/close`, `/admin`, `/for-clubs/apply`,
  `/club/batroun` and `/privacy-x`.
- `/robots.txt` and `/icon.png` answer 200.
- One script bundle contains the text `supabase.co`: library code, with no address or key, because none was set.
- On this site the deletion page's "Go to your profile" link leads to /support, which names the support address.
