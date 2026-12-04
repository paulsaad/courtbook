# MatchSlot rebrand — website and database (B1, #190): what changes, how it is applied, how it is undone

## Brand audit (3 Dec)
Every player-, staff- and admin-visible "CourtBook" in `src` now reads MatchSlot. This covers:
- navigation, sign-in, booking and cancellation, games and chat;
- the staff and admin screens, error pages and offline messages;
- email subjects and the auth email templates (`docs/m3/email`);
- legal and support pages, deletion, the install hint, metadata and the manifest.

The database's player-visible texts change through 0104.

**Intentional remaining references** (internal, never shown to a player):

| Where | Why kept |
|---|---|
| `src/app/me/page.tsx` function name `MyCourtBook` | code identifier |
| `src/lib/monitoring.ts` "CourtBook monitoring test" | Sentry event title; alert rules may match it |
| `src/lib/types.ts` key `"CourtBook has been updated"` | matches the database's text **before** 0104; shown as MatchSlot |
| localStorage keys, event names, advisory-lock keys, `courtbook.*` settings, deletion-intent HMAC context | renaming breaks running clients or in-flight data for no benefit |
| repository, Vercel projects, Supabase projects, EAS slug, Sentry org, `courtbook.test` accounts | infrastructure names |

## Search engines
- `lib/seo.ts`: only a build with `VERCEL_ENV=production` **and** `SITE_URL=https://matchslot.app` is indexable.
- Everything else gets `robots.txt: Disallow: /`, an empty sitemap and `noindex` in every page's metadata. That covers staging (`staging.matchslot.app`, even if it is its project's production), previews, the old address and local builds.
- The production sitemap lists only public pages. Private areas (api, auth, admin, staff, profile, bookings, sign-in) are disallowed.
- Social previews carry the name, tagline and a factual description. **There is no image until the approved artwork arrives.**

## Migration 0104 (text only)

| Function | Before (0072 / 0074 / 0077) | After |
|---|---|---|
| `push_text` | title `CourtBook`, body `Open CourtBook for details.` (twice); `… No court is booked through CourtBook — the organiser is arranging it.` | the same with MatchSlot |
| `resolve_court` | `Your match goes ahead. No court is booked through CourtBook — the organizer is arranging it` | the same with MatchSlot |
| `blocks_direct_insert_refused` | `CourtBook has been updated. Reload the page, then block the time again.` | the same with MatchSlot |

- **Precondition:** 0102 is applied. The three functions are exactly the versions 0104 was written against; `supabase/live/rebrand_0104_preflight.sql` checks this by source hash, so a function changed since then means STOP.
- **Idempotent:** `create or replace` with fixed text. Applying it again changes nothing. The postcheck pins the result by hash.
- **Schema invariance:** `supabase/tests/rebrand/matchslot_texts.sh` (CI) proves only those three sources change. Grants, SECURITY DEFINER and search_path are unchanged.
- **Locks:** `create or replace function` takes a brief lock on each function's catalogue row. No table is locked and no data is touched. Callers in flight finish with the old text.
- **Notifications already sent** keep their text (CourtBook). New ones say MatchSlot.
- **Compatibility:**
  - Old websites show the refusal as written.
  - The new website maps both texts.
  - The apps show notification text as stored.
  - No API shape changes.

**Apply (each run needs Paul's approval in GitHub):**
- **Staging:** the Staging database workflow → `apply`, migrations `0104`. It runs the preflight, applies 0104 in one transaction, then the postcheck. Then record `staging=0104` in `deployed-stages.txt` in a reviewed change.
- **Live:** the Live database workflow, step `0104`, after step `0102`. It runs the previous step's postcheck, the preflight, the migration, then the postcheck.

**Undo:** run `supabase/rollback/0104_down.sql`, which puts back the three functions exactly as they were. Text only, no data. Safe at any time, including after new writes.

## Old address → new address (off until configured)
- `CANONICAL_ORIGIN` + `OLD_HOSTS` on the production project only, set after `matchslot.app` serves.
- Only GET/HEAD page visits move. These never move:
  - `/api` (released apps, account deletion, cron at `/api/internal/deletions/retry`, payments, health, monitoring, notify);
  - `/auth` (sign-in callbacks);
  - `/.well-known`;
  - static files (`_next`, icons, robots, sitemap).
- The target is always the fixed canonical host with the same path and query. Tests show `//evil`, `/\evil`, encoded slashes and `@` cannot change the host.

## Blocked until `support@matchslot.app` works (DNS step E1)
**Do not deploy B1 to an environment players use until a test email to `support@matchslot.app` arrives.**

Every place the address appears, to check in the transition verification:
- `src/lib/legal.ts` (`CONTACT_EMAIL`), used by `components/legal.tsx`, `/privacy`, `/delete-account` (mailto with subject) and `/support`;
- `src/lib/gameSafety.ts` and `src/lib/types.ts` (the suspended-account sentence);
- `docs/m3/email/*.html` (the auth email footer, pasted into Supabase);
- the app (#193): `lib/brand.ts` `SUPPORT_EMAIL`.
