# Native security review (I36; candidate 4, 7 Dec 2026, Aux)

**Method:** source review of `mobile/` (app, components, lib, shared, app config) plus the existing automated checks. "Checked" means read in the code at 279d2663, not tested on a device.

| Area | Finding | Evidence |
|---|---|---|
| Embedded credentials | Only public values: the Supabase URL and **anon** key (`EXPO_PUBLIC_*`), the Sentry DSN (public by design), the build commit. No service-role key, JWT secret, provider secret or private key in the source or config | grep for `service_role`, `sb_secret`, JWT prefixes and private-key markers: no hits outside tests; `check-api-origin` (12) pins the API origin per app |
| Environment variables | 10 `EXPO_PUBLIC_*` names. The test switches (`EXPO_PUBLIC_E2E*`, `EXPO_PUBLIC_FEE_PAYMENTS`, `EXPO_PUBLIC_PAYMENT_DEV_SERVER`) are refused in store profiles by the release doctor | `release-checks` "a test switch in a store environment fails" |
| Session storage | the Supabase session lives in iOS Keychain / Android Keystore-backed SecureStore, chunked (`lib/secureStorage.ts`); never in AsyncStorage | code |
| Tokens per account | payment, push binding and photo requests carry the **initiating** account's token; a request for another account is never sent (`authFor`, `sameAccount`) | `payAccountBinding`, `photoAccountBinding`, push race tests, payments harness 20 |
| Deep links | every route re-reads under RLS; a link grants nothing; unknown or malformed links open Home; test-only routes redirect home in store builds | `deepLinkSafety` (27), `notificationDestinations`, `testBuild` |
| Payment redirects | only `https:` pages without credentials (`safePaymentPage`); the return link is never proof of payment; the payment server is fixed per app ID (`PAYMENT_SERVER_BY_APP`) | `feePayment` tests, payments harness |
| External URLs | Directions: Google Maps URL built from coordinates, or the club's own `https:` link only when it names a single place. Phone: digits and `+` only. WhatsApp: `wa.me` from a normalized number. Legal pages: fixed `WEBSITE_URL` paths. Mail: `mailto:` with the club's stored address (a crafted address can at most pre-fill a mail draft; not a code path) | `shared/places.ts`, `lib/coaches.ts`, `lib/legal.ts` |
| User-generated input | names, chat, notes and photos are rendered as text or images only (no HTML or WebView rendering); limits are enforced by the server (chat rate, sizes) | code; server guards |
| Local logs | one `console.log`: the Sentry event echo, **emulator test builds only** (`logForTests`). The connection log is in memory, the last 40 lines, allow-listed | `crash.ts`, `ConnectionLog` tests |
| Crash reports | allow-listed fields and RPC names; no user ID, no message text, no tokens; the native installation ID is unlinked (privacy §9 E2) | `crash` allow-list test |
| Development tools | design preview, e2e games and push diagnostics are test-build only; their absence from the release bundles is checked | `check-release-excludes` PASS (candidate 4) |
| Network configuration | HTTPS only: no cleartext exception in `app.json` / `app.config.ts`, and no ATS exceptions | config read |
| Sensitive cache data | the query cache and personal drafts are cleared or keyed per account on an owner change; photos are held in memory (`cachePolicy="memory"`), never on disk | `accountIsolation`, `draftsAccountBound`, `photoAccountBinding` |

**Client checks that are not security** (the server is the authority, and each has a server counterpart):
- capacity, levels and sport choice;
- "Join" visibility;
- chat membership;
- the booking window;
- price display;
- cancel-cutoff wording;
- photo visibility;
- M1 owner-only bookings (0125/0126).

None of these is the only barrier. The database refuses each one: exclusion constraint, `match_closed`/`match_full`, `match_message_guard`, `quote_price`, RLS.

**Open items:**
- `mailto:` with a club-stored address is not validated as an e-mail address. This is low risk. Optional hardening: show the button only when the address matches a simple e-mail pattern.
- Certificate pinning is not used. It is standard for this class of app, and would make rotation of the Supabase certificate a release blocker. Not recommended.
