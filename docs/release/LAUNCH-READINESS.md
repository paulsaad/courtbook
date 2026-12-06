# MatchSlot launch readiness audit and roadmap (6 Dec, overnight; Lebanon only)

Classification: **Pilot blocker** (must be done before a real club and real players use production) · **Launch
blocker** (before the public store and website launch in Lebanon) · **Ops setup** (an account, plan, rule or routine,
no code) · **Post-launch** · **Completed** (implemented and tested; deployment state as stated).
"Decision" marks an item that is Paul's to decide; Main does not decide it by default.

## 1. Pilot blockers

| # | Item | State now | What closes it |
|---|---|---|---|
| PB1 | **G2**: the deletion worker runs permanently on staging, alert delivery shown | open (R0 partly done) | `docs/release/staging-g2-deletion-worker.md` R0–R3; then the same on production |
| PB2 | **0.7.0 consolidated candidate** (#285, 8a550a9f) on staging: migrations 0115–0119, 0121, 0122, website D6, deployed acceptance | prepared; CI green; not merged | the execution pack's sequence, each step authorized |
| PB3 | **Corrective native OTA** (Aux #281) compatible with the staging DB, published, accepted on both phones | prepared (Aux) | Aux's procedure; device acceptance |
| PB4 | **Notification delivery health** after 0119: `notices_health` clean for 24 h on staging; escalation path to admins shown once | built and tested locally | staging run after PB2 |
| PB5 | **Production release** of the above (migrations to 0122, website, apps) with the production deletion schedule and Sentry rules | not started | a production pack after staging acceptance |
| PB6 | **Production backups**: the verified backup workflow run on production right before each production migration; a hosted restore rehearsed once | workflow done (staging rehearsed); hosted restore not rehearsed | Ops |
| PB7 | **Vercel plan** | **Pro since 2 Dec** (team upgraded by Paul; verified the same day: a canary push was evaluated by both projects and not rate limited, which Hobby's 100-a-day limit had caused). My 6 Dec overnight audit wrongly said Hobby, from a 24 Nov record | **Closed.** No upgrade proposed. Optional glance: Vercel → team → Settings → Billing shows Pro |
| PB8 | **Legal texts**: privacy policy and terms reviewed by counsel for Lebanon (deletion, chat, photos, minors excluded at 18+) | handover prepared (`docs/legal/lawyer-handover.md`) | counsel's answer |

## 2. Launch blockers (public launch in Lebanon)

| # | Item | State now | What closes it |
|---|---|---|---|
| LB1 | **Vercel Pro** (commercial use; longer logs) | **done 2 Dec** (see PB7) | none |
| LB2 | **Supabase paid plan for production** (daily backups, no pausing of an idle project, point-in-time restore option) | Free plan; manual backups only | Ops: purchase (Paul); then backup policy rewritten |
| LB3 | **Operating-system push** (public-launch requirement) | plan revised 6 Dec (`docs/notifications/PUSH-PLAN.md` §5); nothing built | Main sender + migration; Aux module; Paul's APNs/Firebase/Expo setup; new builds |
| LB4 | **Sign in with Apple compliance**: token capture and revocation on account deletion | code done (0112), capture **off**; Apple configuration in progress | the Apple deletion test pack (PR #188 docs); staging deletion test after G2 |
| LB5 | **Store submissions**: listings, screenshots, privacy labels / data safety (incl. push tokens, photos), age rating 18+ (or 13+ if that policy is approved later), support URL, account deletion URL | partly prepared | Aux + Paul |
| LB6 | **Profile photos**: either screening configured (`docs/profile-photo/VISION-AUTH.md`) and uploads resumed, or photos stay off at launch | paused | **Decision** |
| LB7 | **Online payment**: not assumed mandatory for the initial pilot (Paul, 6 Dec; decision open). Per club: online, at reception, or both, eventually | off; adapter not written; questions ready | **Decision**; Whish answers; club-management proposal (`docs/club/CLUB-MANAGEMENT-PROPOSAL.md`) |
| LB8 | **Monitoring with delivery proven**: every production alert rule tested with Send Test Notification; the reopening trigger present | rules partly exist | Ops (after PB1's R3 lessons) |
| LB9 | **Auth email deliverability** on the production domain (custom SMTP, SPF/DKIM/DMARC) | see `docs/auth-email/` | verify on production before launch |
| LB10 | **Support and moderation routine**: who reads reports, response time, suspension policy | tools built (0082, 0111) | Ops: named people and hours |

## 3. Ops setup (accounts, rules, routines; no code)

- Production `CRON_SECRET`, the production deletion schedule enabled plainly and inspected (no `activeUntil`).
- Sentry: production environment rules for deletion, notices (0119: escalated, alert owed), payments (if LB7), push (if LB3); each tested.
- GitHub environment rules: `staging-db` back to its named branches once #252 is merged (remove `rel/g2-worker-check`); `live-db` rules unchanged.
- A weekly read-only check routine: `notices_health`, `m86_worker_check active`, payments reconciliation health (if LB7).
- Key and secret rotation calendar (CRON secrets, Supabase service key, Expo token, Apple key).
- Domain renewals and DNS ownership recorded.

## 4. Post-launch

- Table tennis activation (catalogue ready; activation is a decision).
- 13+ accounts with guardian authorization (proposal exists; not approved; not implemented).
- Refunds through Whish's API, if Whish offers one.
- Per-category notification preferences beyond the two switches.
- Arabic (and French) interface — **Decision**: not in the current spec; if wanted for the Lebanese public launch it moves to LB.

## 5. Completed (implemented and tested; deployment state as noted)

| Area | Deployed where |
|---|---|
| Booking safety: exclusion constraint per court and time; credit and booking in one transaction; holds | staging (0114); live database at 0093 |
| Multi-club schema (`club_id` everywhere) | everywhere |
| Games, join requests, waiting list, chat with moderation, blocks, reports, suspensions | staging (0114); live at 0093 (chat moderation and blocks up to 0093) |
| Account closing (website inline; app via the worker) with audit and alerts | staging; worker G2 open |
| Staff calendar and blocks | staging (D3) |
| Coach reports (0116), refund backlog alert (0118) | candidate (PB2) |
| Notices: durable delivery with retry and escalation (0119); conversations read state (0121); Realtime (0122) | built, tested, not deployed (PB2) |
| Sports catalogue, eight sports alphabetical, levels wording (8 and 10) | candidate |
| Payments engine (Model 2), simulated provider, reconciliation | staging (0105–0110, 0114), payments off |
| Photo pipeline (decode, strip metadata, fail-closed screening code, caps) | staging, uploads paused |
| Verified encrypted backup workflow | staging rehearsed |

## 6. Roadmap: Lebanon only, and what blocks expansion

**Scope decision recorded:** MatchSlot serves Lebanon only. No international feature is built. The list below is what
would have to change before any other country, so that nothing is assumed silently.

| Assumption today | Where | What expansion would need |
|---|---|---|
| Default time zone `Asia/Beirut` (clubs can set their own; several displays use Beirut directly) | `0001_init.sql` default; `playWindow.ts`, `deletion/copy.ts`, 0082 | every display from the club's or player's zone |
| Phone numbers normalised as Lebanese by default (+961, trunk 0 dropped) | `src/lib/phone.ts` | per-country parsing (a library such as libphonenumber) |
| Currency USD for the online fee; LBP not supported | 0105, 0107 | per-club currency, rounding rules, provider support |
| One payment provider (Whish), Lebanon only | `src/lib/payments` | a provider per market; the adapter interface already allows it |
| Legal texts and age rule for Lebanon; data stored in the EU (Vercel `fra1`, Supabase region) | legal docs | per-market counsel; GDPR-style rights if EU users |
| English interface only | website, apps | i18n framework, translations, right-to-left layout for Arabic |
| Store availability: Lebanon | store listings | per-country listing and tax settings |
| Club discovery and maps around North Lebanon | data | none in code (multi-club already) |
