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
- ~~On this site the deletion page's "Go to your profile" link leads to /support~~. Corrected (Paul, 16 Dec evening): on
  this site the page shows no profile link; it points to the app (Profile → Delete my account) or to e-mail.

## 5. Qualification script (WS9, 16 Dec night)
`supabase/tests/legal_site/run.sh` repeats §4 on any commit. It builds a clean copy of HEAD with no environment except
the switch, serves it, and checks W1–W8. Result on `qual/090-final` (src identical to #511 `9962c91f` and
`cand/090-c3`): **8/8**.

| Check | What it covers |
|---|---|
| W1 | the four pages and `robots.txt`: 200 |
| W2 | 21 other addresses → 307 `/support`: app pages, sign-in, every API route, admin, and look-alikes (`/Privacy`, `/privacy/x`, `/.env`, `/wp-admin`) |
| W3 | a POST to an API route is redirected too, so no handler runs |
| W4 | the files sent to browsers hold no database address, project id or key. The server bundle holds no key (one public staging host name sits in a server-only guard and is never served) |
| W5 | the three decisions are still marked: Paul's full legal name, the postal address, the governing law |
| W6 | `/delete-account` has no profile link and names `support@matchslot.app` |
| W7 | `/support` names `support@matchslot.app` |
| W8 | Chrome at 320, 390, 768 and 1280 px, 16 page views. Each must have no sideways scrolling, one h1, a lang and a title, named links, images with alt, no text under 12 px, a main landmark, and no app tab bar |

**HTTPS and domain readiness.** Vercel issues the certificate only once the domain points at the project (L5–L6), so
HTTPS can only be checked at L7, from outside. Nothing in the site depends on the host name. The DNS steps keep the MX
and TXT records, so mail keeps working.

## 6. Verifying `support@matchslot.app` forwarding (Paul's decision 8), before L6
The forwarding is set at Namecheap (Domain → Redirect Email), to the team inbox. No change is needed to verify it.
1. In Namecheap, open Domain List → `matchslot.app` → Manage → Redirect Email. Check that the alias `support` forwards to
   the intended inbox, and that the Mail Settings say **Email Forwarding**, not "No email service" or custom MX.
   Screenshot it.
2. From a personal address at another provider (for example a Gmail account that is not the target), send a message
   to `support@matchslot.app` with subject `MatchSlot forwarding test <date/time>`.
3. Within 15 minutes it must arrive in the target inbox. Also check Spam. Note the arrival time.
4. Reply from the target inbox. This checks that replies go out from a working address; the sender sees the reply
   coming from the target address, which is expected with forwarding.
5. Repeat step 2 from a second provider (Outlook or iCloud): some providers reject forwarded mail without SPF.
6. If anything fails, nothing is changed in DNS until Main and Paul look at it together (the MX and TXT records stay as
   they are).
Result to record here: date, the two senders, arrival times, and spam yes/no. Until it passes, the store listing's
contact stays the address Paul already uses there.

