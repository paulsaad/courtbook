# MatchSlot provider compliance register (Main; v3, 22 Dec 2026)

**What this is:** one entry per service that receives personal data from MatchSlot, as found in the code (`src/`, `mobile/`, `supabase/`, `.github/`). It replaces PRIVACY-OPS-PLAN-096 §7.

**Status words:**
- **CONFIRMED (Paul)**: seen by Paul in the provider's dashboard or contract, on the date given.
- **PUBLISHED**: read by Main in the provider's published terms (date given). It is not a contract check.
- **CODE**: what MatchSlot's own code sends (file named).
- **ASSUMED / TO VERIFY**: not yet established. It must not appear in the privacy policy as fact.

No provider guarantee is stated beyond its own documents. Legal sufficiency is for counsel.

## Summary

| # | Provider | Role | Contract state | Owner action left |
|---|---|---|---|---|
| 1 | Supabase | processor: database, sign-in, files | CONFIRMED (Paul 22 Dec) | wait for the current TIA from the Trust Center; confirm the sub-processor subscription |
| 2 | Vercel (Pro) | processor: website hosting | plan CONFIRMED; DPA PUBLISHED | record how the DPA binds on Pro, with version and date |
| 3 | Sentry | processor: error reports | CONFIRMED (Paul 21 Dec, screenshots) | organisation-wide 2FA (deferred by Paul) |
| 4 | Resend | processor: sign-in and notice e-mails | PUBLISHED | record DPA version and date; sending region |
| 5 | Google (Gmail, personal account) | e-mail carrier for admin notices and application e-mails | Google's own terms, no DPA | recommended: move to Resend and a business mailbox |
| 6 | Google sign-in | independent identity provider, used only when the person chooses it | Google's own terms | none |
| 7 | Google Cloud Vision | processor: automatic photo screening | PUBLISHED (Cloud DPA) | confirm in the Google Cloud console that the Cloud DPA applies to the project |
| 8 | Apple sign-in and token revocation | independent identity provider | Apple's own terms | Apple key for production (I10) |
| 9 | Expo / EAS (push relay, updates, builds) | processor for push; build service | no customer DPA found | Paul: check Expo's legal pages and account |
| 10 | Apple APNs, Google FCM | independent delivery networks for notifications | own terms | none |
| 11 | OpenFreeMap | map tiles, fetched by the phone directly | not a processor of ours | none |
| 12 | GitHub | encrypted database backups (artifacts), code, CI | GitHub customer terms | record the GitHub DPA applicability |
| 13 | Google Maps (links only) | the person opens directions in Google Maps by their own tap | not a processor | none |

## Contractual safeguards vs operational compliance (v3, 22 Dec)

A signed or incorporated DPA is a **contractual** safeguard: it says what the provider must do. It does not show what we actually send, how the provider is configured for us, or whether our own measures are in place. Those are **operational**, and each is marked with its evidence.

| Provider | Contractual (what binds) | Operational: verified | Operational: not yet in place / to verify |
|---|---|---|---|
| Supabase | DPA v2.1 (7 Dec 2026) incorporated in the ToS, SCCs Module Two (Paul, 22 Dec) | Region Frankfurt (database and backups); RLS on every table; phone access restricted and logged (0164, tests A1–A13) | Current TIA **pending** (requested by Paul; not received). Sub-processor update subscription: confirmation e-mail to check. Practice: no personal data in support tickets (rule, not yet audited). No verified live backup (J4) |
| Vercel (Pro) | Published DPA, DPF | Functions in `fra1`; no analytics or storage library (code) | How the DPA binds on Pro (version and date); log retention |
| Sentry | DPA 5.1.0 accepted 21 Dec; DPF + SCCs | EU storage; IP addresses not stored; scrubbers and Enhanced Privacy on (Paul, screenshots 21 Dec); website events rebuilt from an allowlist (code); app `sendDefaultPii` off on both platforms (Aux, 22 Dec, SDK source) | Organisation-wide 2FA (deferred). Settings apply to new events only: earlier events are not claimed deleted |
| Resend | DPA in its terms, DPF (published) | — | Version and date; region; **not yet used for notice e-mails** (still Gmail SMTP) |
| Gmail (personal) | None (consumer terms) | — | **Gap:** carries notice and admin e-mails today. Move to Resend before public launch |
| Google Cloud Vision | Cloud DPA, DPF + SCCs (published) | Synchronous screening only; nothing stored by us beyond the decision (code) | The project is under the Cloud DPA (console check) |
| Expo / EAS | DPF self-certified (published) | Push carries only six fixed texts, never content (code: PUSH_TEXTS) | No customer DPA found: Paul to check |
| GitHub | Customer terms | Staging backups encrypted before upload; 30-day artifact retention (default) | DPA applicability to the account |

**Supabase sub-processor list, recorded correction (22 Dec):** the list Paul read dated **8 December 2026** is the **Turso Services** list. MatchSlot does not use Turso. The list that applies is the **Supabase Services** list dated **12 October 2026** (detail in §1). **TIA: pending** until Supabase sends the current one.

## 1. Supabase: CONFIRMED (Paul, 22 Dec)

| Item | State |
|---|---|
| Plan, region | Free; eu-central-1 (Frankfurt) |
| DPA | **v2.1, 7 December 2026**. The Legal Documents dashboard states that it is incorporated into the Terms of Service and applies automatically to all organisations; no separate signature (Paul) |
| SCCs | DPA Sections 12.1–12.2 incorporate the applicable SCCs, and accepting the agreement equals signing them (Paul; PUBLISHED). Module Two applies, MatchSlot being controller |
| Where data is processed | DPA 6.1 (PUBLISHED): the primary database and its backups are in the selected region. Project metadata, logs, telemetry and support records may be processed elsewhere |
| Sub-processors | see "Sub-processor lists" below |
| Breach notice to us | within 48 hours where feasible (DPA 10.1, PUBLISHED) |
| Deletion | within 30 days of a deletion event, including backups; system logs up to 365 days (DPA 11.2, PUBLISHED) |
| SOC 2 / ISO 27001 | available only on a higher tier. **Not a reason to upgrade** (Paul) |
| TIA | the published TIA is dated 10 May 2024. Paul has requested the current one through the Trust Center. **Not received** |
| Sub-processor updates | Paul completed the subscription form (22 Dec). Confirmation e-mail: to check |
| MatchSlot data | every table; sign-in accounts; profile photos and club media (storage) |

**Sub-processor lists (PUBLISHED, read 22 Dec).**

There is a correction to the date. The list dated **8 December 2026** on Supabase's page is the **Turso Services** list: AWS, Fly.io, Stripe, Clerk, Orb, Honeycomb, Sentry, customer.io, Resend, PostHog. MatchSlot does not use Turso (it uses Supabase Postgres, Auth and Storage). The list that applies to MatchSlot is the **Supabase Services** list, latest dated **12 October 2026**.

| Compared | Change | Matters to MatchSlot? |
|---|---|---|
| 1 Jun → 12 Oct 2026 | **added** Supabase Pte. Ltd. (Singapore, support for marketplace activities); **removed** Atlassian (status page), Fly.io (hosting), PandaDoc | Singapore was already a destination in the 2024 TIA and is now in the list too. The privacy policy names the US and Singapore. The removals reduce the set |
| TIA (May 2024) → 12 Oct 2026 | the TIA's list names Fly.io, Stripe and Twilio, which the Oct 2026 list does not. The Oct list names OpenAI (natural-language processing), Braintrust (monitoring), Hex (analytics), Clay (customer insight) and others | the TIA predates the current list. A current TIA is needed for our assessment (requested) |

**MatchSlot measures:** never put personal data in Supabase support tickets or in Supabase's dashboard assistant. Use account IDs only.

## 2. Vercel: plan CONFIRMED Pro (Paul, 22 Dec)

| Item | State |
|---|---|
| Role | hosts the website (`courtbook`, `courtbook-staging`) and the legal-only site (`matchslot-legal`, no database keys: the legal-site check W4) |
| Data | requests to the website: IP address, address requested, browser; website server logs. The website itself stores nothing at Vercel (CODE: no Vercel analytics or storage library; legal.test "no analytics trackers") |
| Region | functions in `fra1` (CODE `vercel.json`); pages may be served from edge locations near the visitor |
| Transfers | DPF (PUBLISHED, 21 Dec) |
| Log retention | TO VERIFY (plan-dependent; not stated in the policy) |
| Owner action | record how Vercel's DPA binds on Pro, with version and date |

## 3. Sentry: CONFIRMED (Paul, dashboard screenshots, 21 Dec)

| Setting | Value |
|---|---|
| Organisation | courtbook |
| DPA | **Data Processing Addendum 5.1.0, signed 21 December 2026** |
| Data storage region | **European Union** |
| Require Data Scrubber | ON |
| Require Using Default Scrubbers | ON |
| Prevent Storing of IP Addresses | ON |
| Enhanced Privacy | ON |
| Allow Shared Issues | OFF |
| Allow Join Requests | OFF |
| Use of aggregated identifying data | OFF |
| Store Minidumps As Attachments | Disabled |
| Allow JavaScript Source Fetching | ON (Sentry fetches our public website scripts; no personal data) |
| Organisation-wide 2FA enforcement | **not yet enabled** (deferred by Paul) |

**Limits recorded, not claimed:**
- These settings apply to events received from now on. Nothing here says earlier stored IP addresses were deleted.
- EU storage does not mean all processing stays in the EU. Sentry is a US company, and its DPA covers transfers (DPF + SCCs, PUBLISHED 21 Dec).

**What our code sends (CODE, reviewed 22 Dec night):**
- Website (`src/lib/monitoring.ts`): every event is rebuilt from an allowlist.
  - Free text is withheld unless it is one of our fixed messages.
  - The address is reduced to a route template, with no query.
  - No user, IP, headers, cookies, bodies, local variables or `extra`.
  - `infer_ip` is never requested; session tracking is dropped; `tracesSampleRate: 0`.
- App (`mobile/lib/crash.ts`, Aux): the same allowlist principle.
- **Residual:** native crashes are built by the native SDK, and `beforeSend` does not run there (noted in `crash.ts`). They carry device and app details, no message text from us. Aux is asked to confirm that the native SDK's `sendDefaultPii` is off.

No sanitisation change was needed on the website.

## 4. Resend

| Item | State |
|---|---|
| Role, data | sends sign-in codes and transactional e-mails: recipient address, e-mail content |
| Terms | DPA incorporated in its terms; DPF (PUBLISHED, 21 Dec) |
| To verify | DPA version and date; sending region; message retention |

## 5. Gmail (personal account), SMTP

| Item | State |
|---|---|
| Role, data | admin notices and club/coach application e-mails (CODE `src/lib/adminNotify.ts`, `smtp.gmail.com`): names, e-mail addresses, club details |
| Terms | Google's consumer terms, no DPA |
| Recommendation | move admin notices to Resend and support to a business mailbox (R14) |

## 6. Google sign-in; 8. Apple sign-in

Each is an independent provider, used only when the person chooses it. MatchSlot receives the account identifier, the e-mail address and, if given, the name.

For Apple, the refresh token is kept encrypted so that the account can be revoked at deletion (0112). Apple production key: I10.

## 7. Google Cloud Vision

| Item | State |
|---|---|
| Role, data | screens each uploaded profile photo (CODE: synchronous `images:annotate`): the image |
| Terms | Cloud DPA; DPF + SCCs (PUBLISHED, 21 Dec) |
| To verify | the project is under the Cloud DPA (Google Cloud console → project → Legal and compliance) |

## 9. Expo / EAS; 10. APNs and FCM

| Item | State |
|---|---|
| Push path | the server sends the notice title, body and a push token to Expo's push service (CODE `src/lib/push/expo.ts`, `exp.host`). Expo forwards it to Apple APNs or Google FCM |
| Notice content | what a notice says (for example "New message in your game") |
| Updates | the phone asks `u.expo.dev` for app updates: device and app version details. Builds: no user data |
| Terms | Expo: DPF self-certified (PUBLISHED, 21 Dec); customer DPA **not found** (Aux: unknown). APNs/FCM: the platforms' own terms |
| To verify | Expo legal pages and account (Paul) |

## 11. OpenFreeMap; 13. Google Maps links

OpenFreeMap serves map images to the phone directly (Hungary, EU). It sees the phone's IP address and the map area viewed. We send it nothing.

Google Maps opens only when the person taps Directions. The address carries the club's coordinates and nothing about the person.

## 12. GitHub

| Item | State |
|---|---|
| Role, data | encrypted staging database backups stored as workflow artifacts (30-day default); source code and CI. No live backup exists yet (J4) |
| To verify | GitHub DPA applicability to the account |
