# MatchSlot 0.9.0: domain, privacy, safety, deletion, reviewer access and Google Play (WS8–WS13, 16 Dec)

## Paul's decisions (16 Dec, afternoon)
| # | Decision | Status |
|---|---|---|
| 1 | New-application e-mails go to `matchslot.contact@gmail.com` (Paul, 17 Dec) | set as `ADMIN_NOTIFY_EMAIL` at the staging website step (its own GO) |
| 2 | Mandatory declaration; independent verification kept | 0150 (v1 wording), website form; Aux: app form |
| 3 | Legal-pages-only site, no recurring cost; no DNS or deploy yet | prepared: `LEGAL-SITE-PLAN.md` (steps L1–L7) |
| 4 | Operator, address, governing law | **Operator decided (evening): Paul, personally, under his legal name.** Address and governing law pending; the pages stay marked for those and for his full legal name |
| 5 | 18+ at launch | unchanged (enforced; applicants and owners too, 0150) |
| 6 | Report this club, website and app, existing moderation | 0152 + website; Aux: app button |
| 7 | Early closed testing: production package, isolated qualified backend; no upload | plan below (WS13) |
| 8 | Public contact `support@matchslot.app` once forwarding is verified | pages already name it; verify forwarding before L6 |


Builds on `docs/m5/store-package.md` (23 Nov), `docs/m5/store-readiness-30nov.md`, `docs/m5/reviewer-access.md` and
`docs/m5/privacy-evidence.md`. Only what 0.9.0 changes, what is still open and what needs Paul is written here.
**Nothing was changed outside the repository**: no DNS, Vercel, Supabase, Play Console or account change.

---

## WS8. Domain and public legal pages

### What fails today
- `https://matchslot.app/privacy` does not load (Paul, the reviewer, and the built-in browser on Paul's computer on
  16 Dec: the load fails before any page). This workspace cannot resolve outside names, so the DNS records themselves
  were not read.
- The repository's own plan explains it: the production records (Namecheap P1 `A @`, P2 `CNAME www`) were deliberately
  left for the production cutover (R5, "Namecheap DNS checklist", 2 Dec). Until then the apex keeps Namecheap's
  parking `URL Redirect Record @ → http://www.matchslot.app/`. `.app` is HSTS-preloaded: browsers only use HTTPS for
  it, and Namecheap's redirect cannot serve HTTPS. **So the domain cannot serve any page until an A record points it at
  Vercel.** No code fault is involved.
- **To confirm (Paul, read-only, 2 screenshots):** Namecheap → `matchslot.app` → Advanced DNS (Host Records and Mail
  Settings); Vercel → the production project → Settings → Domains.

### What the code already guarantees
| Check | Result | Evidence |
| --- | --- | --- |
| `/privacy`, `/terms`, `/delete-account`, `/support` need no sign-in | Yes | `src/app/legal.test.tsx` (public, no session read), pages import no database client |
| Any geographic restriction | None: no country check in the proxy or pages; Vercel firewall rules are not in the repository (Paul: confirm none in the Vercel dashboard) | `src/proxy.ts`; no `x-vercel-ip-country` use outside error reports |
| HTTPS | Vercel issues certificates once the domain points at it | — |
| Indexing | `noindex` while `LEGAL_STATUS = "draft"`; stores do not need indexing | `src/lib/legal.ts` |

### Paul's clarification (16 Dec, evening)
- MatchSlot is operated by Paul personally, under his legal name. Terms and privacy say so (the exact name stays a marked
  item until he writes it in).
- MatchSlot is **free** for players and clubs: no MatchSlot fees, subscriptions or online payments. Court prices are
  set and paid at the club as today. Terms ("Paying") and privacy (payments) say so; no card or bank details are
  collected (Data safety: no financial information). Play listing: free app, no in-app purchases.
- Still pending: postal address, governing law, legal review.

### Content blocker (independent of DNS)
The legal pages are still **drafts**: visible "[Decision needed]" marks for the operator's name, postal address and the
governing law, and "[Legal review]" marks. A store reviewer opening the URL sees them. **Paul decides** the operator
(the Play account is personal: Paul's own name is the natural operator), the address and jurisdiction; then a lawyer
review clears the remaining marks and `LEGAL_STATUS` becomes `final` (existing release gate).

### 0.9.0 additions to the legal pages (this branch)
- Privacy: "If you register a club" (what an application holds, its history, the notice email), who sees an
  application, Google (Gmail) as the carrier of the administrator notice, and the retention after account deletion.
- Delete account: what happens to club applications, and how a club owner's deletion is handled.
Every sentence matches `0150` (`club_applications_erase_for`, `admin_club_application`, `adminNotify.ts`).

### Production domain plan (for authorization; nothing done)
| Option | What | Exposes | Needs |
| --- | --- | --- | --- |
| **A (recommended)** | A separate, small Vercel project ("matchslot-legal") built from the release tree with `NEXT_PUBLIC_SITE_SURFACE=legal` and **no database keys**. Holds `matchslot.app` + `www` until the production cutover | Only `/privacy`, `/terms`, `/delete-account`, `/support`; every other path answers `307 → /support`; no sign-in, no API, no navigation bar | Paul: create the project, set the one variable, add the domain; Namecheap P1 (A @) and P2 (CNAME www, Vercel redirect to apex). At R5 the domain moves to the production project |
| B | Point the domain at the existing production project now | The live website as it is today, under the new name. Sign-in there would fail until live Supabase allows `https://matchslot.app/auth/callback*` (a live auth change) | DNS P1–P3 and a live auth change |
| C | Wait for the full production cutover (R5) | — | Delays every store step that needs the privacy URL |

Option A is implemented on this branch (`src/lib/siteSurface.ts`, `src/proxy.ts`, `src/app/layout.tsx`): off unless
the variable is set; tests `src/lib/siteSurface.test.ts` (paths, look-alikes, and the real proxy redirecting without
building a database client). Note: `vercel.json` declares the deletion-retry schedule; on the legal project it receives
`307` and does nothing. Paul's GO steps: **A1** create project + variable; **A2** add domains in Vercel; **A3**
Namecheap P1/P2 (exact values from Vercel's domain card, as in the DNS checklist); **A4** I verify HTTPS, the four
pages, `www → apex`, a 307 on `/login` and `/api/…`, and that email forwarding still works.

---

## WS9. Data inventory and Google Play Data safety (0.9.0 delta)

The 0.8.0 inventory (`store-package.md` §3, `privacy-evidence.md`) stands. 0.9.0 changes:

| Data | Where (table / field) | Who sees | Kept | In the app? | Data safety |
| --- | --- | --- | --- | --- | --- |
| Club application: club details, map point, club contact | `club_applications` step 1–2 | applicant, MatchSlot admins | while the account exists | **No** (website only) | not app collection |
| Applicant name, phone, relationship, verification method and evidence | `club_applications` step 3 | applicant, admins (each admin read is logged) | erased at account deletion | No | — |
| Application history and decisions | `club_application_events`, decision fields | applicant (decision, reason), admins | kept (no personal fields after erasure) | No | — |
| Admin notice email (club, town, applicant name) | `admin_notifications` outbox → Gmail SMTP | MatchSlot admin inbox | outbox rows kept; marked dead at erasure | No | — |
| Club hand-over when an only owner deletes their account | `club_ownership_handovers` (0151) | admins | kept with the club's history | started in the app | no new data type |
| Club staff roles, desk actions | `club_staff`, `club_access_log` (0136–0149) | the club's owner/managers, admins | kept for the club's records | Yes (desk) | "User IDs", "App activity" already declared |

Unchanged facts that still decide answers: email sign-in, name, optional phone, 18+ answer, bookings, game chat,
reports, crash reports and diagnostics (Sentry, with approximate location derived by Sentry), Expo update ID.
**Not collected in 0.9.0:** precise location (Near me stays on the device), payment details (no online payments).

Points that **must not be declared as active** (WS9 rule):
- **Profile photos: off in 0.9.0** (switch). Answer "Photos: not collected" for this release, or keep "optional" only
  if the photo screen can be reached in the submitted build. Before photos are switched on, Data safety and the privacy
  policy are updated first. The privacy policy's photo paragraph should be read as "when available"; proposed
  wording change is Paul's call (it already describes the feature truthfully, not as running).
- **Push notifications: off.** Declare a push token only if the submitted binary registers one. **Aux to confirm** from
  the 0.9.0 binary (`expo-notifications` is in the package).
- **Mobile SDK inventory: Aux to confirm** (requested on #506): MapLibre (OpenFreeMap tiles, phone → OpenFreeMap
  directly), Sentry React Native, expo-updates, expo-location (on-device), expo-image-picker (photos, off),
  expo-notifications (push, off), Apple/Google sign-in.

Sharing: unchanged proposal ("no data shared"; processors and user-initiated disclosure to the booked club). Legal to
confirm, as before.

---

## WS10. User safety and moderation

| Requirement | 0.9.0 | Evidence |
| --- | --- | --- |
| Block a player | Yes (website and app) | `block_player`, `src/lib/gameSafety.ts`, `mobile/lib/safety.ts` |
| Report a message, game, player, coach; send feedback | Yes | `report_content` (0116), `ReportAction.tsx` |
| Admin investigation, decision, notes | Yes | `admin_reports`, admin Reports page |
| Suspension | Yes | `admin_suspend` |
| Chat filter | Yes (blocked terms) | `message_has_blocked_term` |
| Community rules accepted before posting | Yes | `accept_community_rules` |
| Photo moderation | Built; photos off | 0.8.0 photo moderation |
| **Report a club listing** | **No** | — |

**New exposure in 0.9.0:** approved owners publish their own club text (name, description) without a second review.
Mitigations that exist: MatchSlot approves the owner first; an admin can hide any club at once
(`admin_set_club_published`); support address on every page. **Gap:** a player cannot report a club from the club
page. Recommendation: add `club` as a report target (a small migration and a button) **after 0.9.0**, unless Paul wants
it in the release; it is not a Play policy blocker for a booking app whose UGC is chat, which is already reportable.

**Minimum age (Paul approves):** **recommend 18+**, as decided on 23 Nov (L3), not 13+. Reasons: chat with strangers
and in-person meetings at venues; the database already enforces the 18+ answer (`require_age_confirmation`); 13+ would
bring Google's Families policy questions, parental-consent questions under several laws, and a different review of
chat. Nothing in the 0.9.0 club features changes that.

---

## WS11. Account deletion

| Case | What happens | Evidence |
| --- | --- | --- |
| Player | In app or website: closed at once, then data removed by the worker (retries every 15 min); upcoming bookings cancelled under the club's rules; past bookings and payments kept without the name; chat deleted; games left | `request_account_deletion`, `delete_account_data`, `/api/internal/deletions/retry` |
| Club applicant | Open applications withdrawn; name, phone, verification fields erased in every application; decision record kept | 0150 `club_applications_erase_for` (suite E1–E3) |
| Club staff (manager, reception), owner of a club with another owner | **In the app or on the website (0151):** their club roles end (logged), then the normal deletion | `close_my_account` → `staff_close_internal` |
| A club's only owner | **Started in the app (0151):** closed at once and held; the club keeps working; MatchSlot hands it to a verified new owner or takes it off MatchSlot, then the deletion continues. Bookings, cash records and the club's history are never deleted with a person | `club_ownership_handovers`, `admin_resolve_ownership_handover`, /admin/deletions |
| Auth account | Deleted by the worker after the data steps; Apple sign-in revoked | 0.8.0 deletion worker, `docs/m5/apple-revocation.md` |
| Without the app | `/delete-account` (public): email support from the account's address | page + this branch's additions |

**Closed in 0.9.0 (Paul, 16 Dec):** staff deletion can be started in the app (Aux's D-2), through 0151. Platform admins
are still refused in-app (another admin removes the role). Retention exceptions are
listed on `/delete-account` and in the privacy policy (bookings and payments without name; reports for safety; club
application decisions).

---

## WS12. Reviewer accounts (plan; no account created)

Reviewers use the **production** app, so these accounts live on the **live** project and need Paul's authorization
when the time comes. The password sign-in for reviewers already exists in the app (E7, `docs/m5/reviewer-access.md`).

| Account | Role | Data | Never |
| --- | --- | --- | --- |
| `review-player@matchslot.app` | player only | 18+ confirmed, rules accepted, one upcoming booking and one open game at the review club | staff, coach or admin role |
| `review-owner@matchslot.app` | **owner of the review club only** | the review club's courts, hours, prices, two desk bookings, one closure | any real club; platform admin |
| "MatchSlot Review Club (demo, not a real venue)" | isolated club, created by admin, approved, owner assigned through the normal path | courts and prices; published **only during review periods** (otherwise players could book it) | real customer data; Batroun |

- Passwords: random, 24+ characters, only in the password manager and the store forms; rotated after each review.
- The Batroun ownership protection in #509 stays as written: **if Batroun's existing owner is not controlled by Paul,
  stop**; the reviewer plan never touches Batroun.
- Steps (each with GO): create the club (admin page), the two accounts (Supabase → Users, auto-confirm), assign the
  owner (`admin_set_club_owner`, refuses if an owner exists), prepare the data, publish for the review window.

---

## WS13. Google Play

Recorded facts (Paul): personal verified account; app record created; free; no ads; not a government app; no
financial features; no health; content rating provisional; IARC contact `matchslot.contact@gmail.com` (Paul, 17 Dec).

| Outstanding | Depends on | Ready material |
| --- | --- | --- |
| Privacy policy URL | WS8 option A, then final legal text | `https://matchslot.app/privacy` |
| App access (reviewer sign-in) | WS12 | notes in `store-readiness-30nov.md` §2.4 |
| Target audience | Paul: 18+ | `store-package.md` §4 |
| Data safety | WS9 + Aux's SDK/push confirmation | table above + `store-package.md` §3 |
| Category and contact | Paul: category **Sports**; public contact email (recommend `support@matchslot.app` once forwarding is verified; the IARC address is not assumed to be either the public or the admin address) | — |
| Store listing | Paul approves texts (rename CourtBook → MatchSlot in the 30 Nov drafts); screenshots from the release build | `store-readiness-30nov.md` §2.2, brand files |
| Closed testing | **At least 12 testers opted in continuously for the 14 days before applying for production access** (Google, personal accounts created after 13 Nov 2023) | plan below |

### Closed testing plan
1. Recruit 14–16 testers (margin over 12) with Android phones and Google accounts; Paul keeps the list.
2. Upload one release build to the **closed testing** track (internal and open testing do not count).
3. Testers opt in through the link and keep the app installed for the whole period; no new build mid-period unless a
   blocker appears.
4. Weekly tasks for testers: book and cancel, join a game, chat, report a message, delete a test account at the end.
5. Day 15+: apply for production access, describing the test, feedback and fixes.

**Paul's decision 7: early closed testing on the production package and an isolated, qualified backend (prepared, not
started).**
- **Package:** `app.matchslot.mobile`, the identity production access is granted to, so the 14 days count.
- **Backend: staging** (`pwznauyioqykdwodwpvx`), **once stage s9 is applied and attested there** (the release sequence's
  steps 4–5). It is isolated from live: no real customers, no real club admins, its own sign-in. It is qualified by the
  same evidence as the release (suites, journeys, attestation). A separate new Supabase project would add a monthly
  cost and need its own qualification, so it is not proposed.
- **What the build needs (Aux):** a closed-test build profile. Production identity (`app.matchslot.mobile`, scheme
  `matchslot`), staging backend and its staging update channel. Today `buildGuard` ties the production identity to the
  live database, so this profile needs an explicit, reviewed exception that names the closed-test profile only. A
  separate native build is required (a new package identity): it is not an OTA.
- **Before upload (each its own GO):** the closed-test build; the testers' Google group (14–16 people); the reviewer
  accounts on staging (WS12, staging instead of live while testing); the Play listing texts and screenshots; the legal
  URLs live (L1–L7) with final text.
- **Afterwards:** the production build for the production track points at live, after the production cutover. Production
  access is per app, not per build, so the closed test counts.
