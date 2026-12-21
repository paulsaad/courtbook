# MatchSlot provider compliance register (Main, 22 Dec 2026)

**What this is:** one row per provider that processes personal data for MatchSlot, with the evidence for its data-processing terms and transfers, what is verified, and what is still open. It replaces the checklist in PRIVACY-OPS-PLAN-096 §7.

**Basis:** GDPR-level standards (Art. 28 processor terms, Chapter V transfers) whatever the country of establishment. Legal conclusions are for counsel. This register records evidence only.

## 1. Supabase (database, sign-in, file storage): VERIFIED by Paul, 22 Dec 2026

| Item | Evidence |
|---|---|
| Plan | Free (Paul, 22 Dec), very low resource use |
| Region | eu-central-1 (Frankfurt) |
| Data processing addendum | DPA **v2.1, dated 7 December 2026**. Paul checked his account dashboard and read the full text |
| How it binds | Incorporated automatically into the Terms of Service, **including the Free plan**. No separate signature is required. Accepting the Agreement has the same effect as signing the SCCs (DPA 12.2) |
| Transfer mechanism | EU Standard Contractual Clauses incorporated under **Section 12 and Schedule 2**. Module Two (controller to processor) applies with MatchSlot as controller. Schedule 2 also has the UK and Swiss addenda |
| Where data is processed | DPA 6.1: in the selected region, Supabase stores the **primary database and its backups**. Project metadata, logs, telemetry and support records may be processed elsewhere, wherever Supabase or its sub-processors have facilities |
| Sub-processors | List dated **12 October 2026**, 22 entries: Supabase Inc. (US), Supabase Pte. Ltd. (Singapore), AWS (US, hosting), Google (US, hosting), Cloudflare (US), Vercel (US), Upstash (US), Sentry (US), ConfigCat (Hungary), others in the US for support, communication, analytics, monitoring, security and natural-language processing (OpenAI) |
| Change notice | At least 30 days, **only if we subscribe** to updates. Objection within 5 days (DPA 6.2–6.3) |
| Breach notice to us | Without undue delay, where feasible within 48 hours (DPA 10.1). This leaves time for our own 72-hour notice to the authority (GDPR Art. 33) |
| Deletion | Within 30 days of a deletion event, including backups and sub-processor copies. System logs may be kept up to 365 days (DPA 11.2) |
| Audit | Certifications and documentation on request "where your plan includes them"; otherwise one audit a year at our cost (DPA 9.2–9.3) |
| Published TIA | "Transfer Impact Assessment… to Supabase, Inc", dated **10 May 2024**: |
| | • destinations US and Singapore; SCC Module Two |
| | • US law assessed (FISA 702, EO 12333, EO 14086 / DPF); no government requests received as of that date |
| | • measures: AES-256 at rest, TLS 1.2 in transit |
| | Its sub-processor list differs from the current one: it names Fly.io, Stripe and Twilio, which the 12 Oct 2026 list does not. **Paul has asked Supabase for access to its current TIA** |

**Our transfer assessment (draft; complete when the current TIA arrives):**
- **What leaves the EU:** not the database or its backups, which stay in Frankfurt. Technical records do: logs (they can contain IP addresses and account e-mails from sign-in), telemetry, project metadata, and whatever we write into support tickets. They go to the US and Singapore under the SCCs.
- **Our own measures:**
  1. No personal data in Supabase support tickets or in Supabase's dashboard assistant. Use account IDs only, never names, phones or messages.
  2. Subscribe to the sub-processor list updates (Paul, account action).
  3. Keep this row up to date when the DPA or list changes.
- **Residual question for counsel (L2/L8):** whether a TIA dated 2024 is sufficient while the DPF adequacy decision stands, or whether our own TIA must be completed before the public launch.

**Privacy policy (prepared, not published):** `prep/094-legal-final-3` `5922dd78` changes the transfers section:
- "Our database and its backups are stored by Supabase in Frankfurt, Germany";
- "Supabase may process technical records about the service, such as logs, usage data and support records, in other countries, including the United States and Singapore";
- the SCCs "are part of Supabase's data processing addendum, for processing in the United States and Singapore, including by Supabase's own service providers".

Legal tests 39/39, legal-page gate checks 9/9, legal site 9/9.

## 2. Vercel (website hosting): plan CONFIRMED Pro (Paul, 22 Dec)

| Item | State |
|---|---|
| Plan | **Pro** (Paul). This removes the earlier doubt about Hobby coverage |
| Region | `fra1` (in `vercel.json`); pages may be served from edge locations nearer the visitor (the privacy policy says so) |
| DPA and transfers | Published DPA; transfer mechanism DPF (checked 21 Dec). **Still to record:** how the DPA binds on Pro (incorporated or accepted), with its version and date (Paul, from the Vercel account or legal page) |

## 3. Sentry (error reports): OPEN, Paul's steps below

Sentry's DPA is **not automatic**: it binds when someone accepts it electronically in the organisation. Only a member with the **Owner or Billing** role can accept it.

Steps, in Sentry signed in as the organisation Owner (once per organisation; if the website and app use two Sentry organisations, do both):
1. Open **Settings → Legal & Compliance**.
2. Open the **Data Processing Addendum**, read it, and **Accept**. Sentry records who accepted it and when.
3. Note the DPA version and the date shown, and send them to me for this register.
4. Open **Settings → Security & Privacy** (organisation level). Check that **Data Scrubber** is on (the default) and turn on **Prevent Storing of IP Addresses**.
5. In each project's **Settings → Security & Privacy**, check that both settings show as on (inherited).
6. Tell me the organisation's **data storage location** (US or EU), shown in the organisation settings. It cannot be changed later; it only affects which row of the transfers section applies.

Already done in our code: the website's Sentry setup sends no user context and drops personal fields before sending (`src/lib/monitoring.ts`: data collection off, `beforeSend` scrubbing).

## 4. Others (unchanged from PRIVACY-OPS-PLAN-096 §7)

| Provider | Open item |
|---|---|
| Resend | DPA incorporated in its terms: record version and date; sending region |
| Google Cloud (Vision) | Cloud DPA applies to the project: confirm in the Google Cloud console |
| Gmail (personal) | Google's own terms, no DPA: move admin mail to Resend and support to a business mailbox (recommended) |
| Expo | No customer DPA found or confirmed (Aux, 21 Dec: unknown): check Expo's legal pages and the Expo account |
| GitHub | Backups are stored as encrypted artifacts: GitHub's customer DPA |
| Apple, Google sign-in and notification delivery | Independent providers under their own terms |
