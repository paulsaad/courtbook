# Payment page address validation: one rule for website and app (Aux → Main, 8 Dec)

**Problem.** `src/lib/payments/urls.ts` `isSafeRedirect` accepts any `https:` address without credentials, so a provider session (compromised, misconfigured or spoofed) can send a player to any host.

## Rule (`paymentPage.ts`, here as a drop-in for `src/lib/paymentPage.ts`)
Open a page only when all of these hold:
1. The address is written plainly, with no %-encoding, no unicode, no user part, no port other than 443, and no backslash.
2. The scheme is `https`.
3. The host is **exactly** one of the provider's authorised hosts: no wildcard, no subdomain match.

With no host configured, nothing is opened.

App status: implemented in `mobile/lib/paymentPage.ts`, with 32 tests (`__tests__/paymentPage.test.ts`).

## What Main would change (proposal, not applied to `src/`)
- `isSafeRedirect(url)` → `isAllowedPaymentPage(url, hostsFor(provider.name))`. The hosts come from an environment variable per provider, for example `PAYMENT_PAGE_HOSTS_WHISH`, filled from Whish's written documentation before activation (**not invented**). The fake gateway uses `gateway.example`.
- Then copy the file to `mobile/shared/` (check:shared), and the app imports it from `@shared`.
- The behaviour on refusal is unchanged and correct: report `unsafe_page_url`, answer `payment_uncertain` (not final), store no session URL. The attempt stays unresolved until the provider answers.

## Evidence on #369 (stage 080q, real functions, the website's real start route, the app's controller)
- **RD-1:** the provider hands back `http://…`. The server refuses with `payment_uncertain`, not final. The app opens nothing and keeps its key. A second tap starts no second attempt. The late success confirms the booking (one charge).
- **RD-2:** the provider hands back `https://` on an unauthorised host. The server passes it today; **the app refuses it** (`unsafe-page`) and keeps its key. A second tap starts no second attempt. The late success confirms.
- **RD-3:** as RD-2, but the hold ends before the money arrives. The booking is never confirmed, and the charge is recorded once as `refund_due`.

## Not controllable, and stated
- The provider's own page may redirect inside the browser after it opens.
- The return to the app is only through our own return link.
- The outcome is decided by the server asking the provider, never by the redirect.
