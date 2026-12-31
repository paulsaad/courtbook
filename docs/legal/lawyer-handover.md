# CourtBook — legal readiness notes: facts, corrections and open legal questions (30 Nov 2026, updated after review)

**Status:**
- Prepared by the engineering team. **Nothing here is legal advice, and nothing is approved.**
- The website's privacy policy, terms and account-deletion pages are drafts: `LEGAL_STATUS = "draft"`, the pages are not indexed, and they are not published as final. This document changes none of them.

**What is required, and what is optional:**
- **Required before the stores:** an accurate final privacy policy and terms (and the deletion page) that match what CourtBook really does. §3 lists the factual corrections, and §6 the decisions Paul makes.
- **Not an automatic prerequisite:** hiring lawyers or obtaining a lawyer's approval. The open legal uncertainties are listed in §4. Paul can answer them by his own informed assessment or, for any of them, by a **targeted consultation** (for example one question to a Lebanese lawyer, or one to an EU/Swedish data-protection adviser).

**Intended operating model (decided by Paul, 30 Nov 2026):** CourtBook is operated by **Paul personally, as a Lebanese individual**, without a company at this stage, through his personal Apple and Google developer accounts. Whether additional Swedish/EU obligations arise from where the operation actually takes place is an **open question (Q15)**, not an assumption.

## 1. The documents and where they are
| Page | File (website) | Public address once live |
|---|---|---|
| Privacy policy | `src/app/privacy/page.tsx` | `https://<domain>/privacy` |
| Terms of use | `src/app/terms/page.tsx` | `https://<domain>/terms` |
| Delete your account | `src/app/delete-account/page.tsx` | `https://<domain>/delete-account` |

- Items in the drafts marked **Pending** are open: *decision* = Paul decides; *legal* = a legal point to settle (Paul's informed assessment, or a targeted consultation); *proposed* = wording awaiting approval.
- Every unmarked statement describes what the software does today. The evidence for each is in `docs/m5/privacy-evidence.md`.
- Draft PR #128 (not merged) already holds proposed text for two of the corrections (C1, C2). Its other changes are store materials.

## 2. CourtBook in brief (facts as built, integration branch `2a02bf44`, 30 Nov 2026)
- **What it is:** a website and an iPhone/Android app.
  - Players book courts at sports clubs and find other players for games.
  - Clubs manage their calendar.
  - It is a pilot in North Lebanon, available in Lebanon only. Payment: see §2a.
- **Who operates it:** Paul personally, as a Lebanese individual (decided 30 Nov; no company). Both app-store developer accounts are personal accounts in his name, so the stores show Paul as the developer. Whether the actual place of operation brings Swedish/EU obligations is open (Q15).
- **Accounts:**
  - Adults only (18+), asked once and enforced in the database.
  - Sign-in by an emailed code, Google, or Sign in with Apple (iPhone).
  - Password sign-in exists in the app **for the store-reviewer account**. Players are never asked for a password, but the sign-in service technically allows any account to have one.
- **Bookings:** a court cannot be double-booked (enforced by the database). Each club sets its own booking and cancellation rules. Players can cancel until the start. Clubs can record no-shows and cancel bookings.
- **Games and chat:** players post or join games and chat inside a game. They can report messages, games and players, and block players. Moderators can hide messages and suspend accounts.
  - **Moderation process (decided 30 Nov):** daily review of reports, a 24-hour target, urgent threats first.
  - **Word filter:** a 106-term list is approved as a candidate (`docs/moderation/message-filter-draft.md`) but **not loaded**.
- **Profile photos (website, 0.5.0):**
  - An optional photo per player: small, re-encoded, location metadata stripped, stored in the database.
  - Visible to the player and to the organiser and accepted players of a game they share, until 30 days after the game.
  - Copies are kept with reports for moderation.
  - The phone app does not take, upload or show player photos.
- **Coaches (website only):** a coach can show a profile with a price, a description and a WhatsApp number to signed-in players. Lessons are arranged directly with the coach.
- **Club staff:** a club's staff see the name and phone number of players who booked at that club.
- **Notifications:** game and booking events are stored as in-app notifications. Email copies of them exist in the code but are **not sent** (no sender configured).
- **Account deletion:**
  - In the app, on the website, or by email.
  - Closing is immediate: the account is locked, upcoming bookings are cancelled, and the games the player organises are cancelled.
  - Personal data is then deleted by a background process, with retries.
  - Past bookings and payment records are kept without the name.
  - A deletion record is kept: the account ID, dates, how it was requested, and a count summary.
- **Service providers (data processors):**
  - **Supabase:** database and sign-in, in Frankfurt.
  - **Vercel:** website hosting, in Frankfurt.
  - **Google:** sign-in emails are sent through a Gmail account (to be moved to a dedicated sender), and Google sign-in.
  - **Apple:** Sign in with Apple.
  - **Sentry:** error reports. For app reports it derives an approximate city and country.
  - **Expo:** app builds and app updates.
  - **Google Maps** is only opened from a "Directions" link; CourtBook sends it nothing.
- **What CourtBook does not do:** no advertising, no analytics or tracking SDKs, no precise or background location ("Near me" stays on the phone), no contacts, camera or microphone access, and no sale of data.

## 2a. Two payment models: what is built, and what is agreed for the commercial launch
| | **Model A: current implementation** | **Model B: agreed commercial model (not built)** |
|---|---|---|
| What the player pays | The court price, **to the club at its desk** | The court price to the club at its desk, **plus a $1 CourtBook platform fee per booking, paid to CourtBook in the app or website** |
| Money through CourtBook | **None**. No payment provider is connected for live clubs; a simulated payment exists only at a demo club | The $1 fee, through a local payment provider (Whish Pay is the leading candidate; not contracted) |
| Who is the merchant | The club, for the court | CourtBook (the operator) for the fee; the club for the court |
| Refunds | Between the player and the club | The fee's refund rules are not yet decided (for example, a club cancelling, or a player cancelling in time) |
| Invoices or receipts | None from CourtBook | Not designed |
| What it supports | Testing, store review and closed testing, and **controlled pilot preparation** with chosen clubs | The **public commercial launch** |
| Status | Built | Not built: needs a payment provider, the fee flow, refunds and reconciliation, and the legal points in Q14 |

The drafts describe Model A only. Model B is a product decision already taken, **not** a change being made now. The engineering preparation (fee quoting and payment records) exists, but no provider adapter, reconciliation or refund flow does.

**Nothing in these notes authorises a public commercial launch under Model A.** A public launch without real payments would need Paul's explicit decision. When Model B starts, the privacy policy and terms must be updated first (provider, fee, refunds).

## 3. Corrections and missing disclosures in the current drafts (factual; engineering proposes draft wording, Paul finalises it, with a consultation where he chooses)
| # | Page | Current draft | What is true | Proposed draft wording (not approved) |
|---|---|---|---|---|
| C1 | Privacy, "Your account" | "We never receive a password from you." | The store-reviewer account signs in with a password; the sign-in service allows any account to set one | "You never need a password. If an account has one, such as the account app-store reviewers use, our sign-in service stores it in a form that cannot be read back." (in #128) |
| C2 | Privacy | No mention of profile photos | Optional photos exist on the website (above) | A "Profile photo" item: what is stored, who sees it and until when, report copies, deletion, and the fact that it is not used for advertising, analytics, profiling, face recognition or training models (drafted in #128, including the "Who can see what" entry) |
| C3 | Delete account, "Deleted" list | Photo not listed | The photo is deleted with the account | Add "profile photo" (in #128) |
| C4 | Delete account | Nothing about the deletion record | A record is kept: account ID, dates, how it was requested, a count summary | "We keep a short record that the account was deleted (when, how it was requested and what was removed), without your name or email, <for how long: Q5>." |
| C5 | Delete account | Nothing for Sign in with Apple users | Until Apple token revocation is switched on (it must be before App Store submission), Apple still lists CourtBook under the person's Apple ID | Before it is switched on: "If you signed in with Apple, you can also remove CourtBook in Settings → Apple ID → Sign in with Apple." Remove this once revocation is live. |
| C6 | Privacy, "What we collect" | In-app notifications not listed | Notifications about games and bookings are stored on the account and deleted with it | Add: "Notifications we show you in the app and on the website about your games and bookings." |
| C7 | Privacy | "your choice about game alerts by email (we do not send these emails at present)" | True today. The setting defaults to on, and no screen shows it | Keep while no email is sent. Before email notifications start, the policy and a visible setting must change (product decision P6) |
| C8 | Terms, "When rules are broken" | "How quickly reports are reviewed" marked as a decision | Decided 30 Nov: daily review, 24-hour target, urgent threats first | "We aim to review reports within 24 hours, and threats first." Legal point: is a target wording safe? |
| C9 | Privacy, service providers | "Google (sending sign-in emails…)" | True today (Gmail SMTP). It changes if a transactional email provider is chosen | Name the final sender before publishing (P3) |
| C11 | Delete account | Only club staff and admins are told to ask first | Deletion is also handled by hand (not at once) for a coach with coach bookings, and for a person named in a report under legal hold (0079) | "If you are a coach with lessons booked, or a case involving your account is under review, we handle the deletion by hand and tell you when it is done." Legal point: wording on legal holds |
| C10 | Privacy and terms, operator | "[operator: name of the company…]" | The operator is Paul personally (decided 30 Nov); no company | "CourtBook is run by [Paul's full name], [postal address]" (P1); wording per Q1 |

## 4. Open legal questions

Each is a specific uncertainty. Paul can settle it by an informed assessment or a targeted consultation; none requires a full legal engagement by default.
| # | Question |
|---|---|
| Q1 | **Operator details.** With Paul operating personally as a Lebanese individual, what must the pages state (name, address, contact)? What would change if a company were formed later? |
| Q2 | **Lebanese personal-data law (Law No. 81/2018 on electronic transactions and personal data, and anything since).** What applies to CourtBook: any declaration or authorisation before processing, information duties, data-subject rights and response times, security obligations? |
| Q3 | **Transfers abroad.** The data is processed in Germany (Supabase, Vercel) and by US-based providers (Google, Apple, Sentry, Expo). What must the policy say, and is any consent or authorisation needed? |
| Q4 | **Consent and legal basis.** Is agreeing to the terms and policy at sign-up enough (the current draft: "By creating an account… you agree")? Is a separate tick needed for any processing, for example profile photos? |
| Q5 | **Retention.** How long must past bookings and payment records be kept (accounting/commercial), and how long may deletion records, server logs and report copies be kept? The drafts leave these Pending. |
| Q6 | **Deletion timeline.** Is "we aim to finish deleting your data within 30 days" acceptable? |
| Q7 | **Adults only.** Is the 18+ rule with a self-declaration enough, and is "we will close an account we learn belongs to someone under 18" the right wording? |
| Q8 | **Terms: responsibility and consumer law.** Is the limitation-of-responsibility paragraph enforceable for consumers in Lebanon (consumer protection law)? Governing law and courts? |
| Q9 | **User content and moderation.** CourtBook's obligations and liability for chat content; keeping report copies under a legal hold; disclosure to authorities (the draft's Pending line). |
| Q10 | **Photos and third-party contact details.** Profile photos shown to game partners; coaches publishing a WhatsApp number; club staff seeing players' phone numbers. Any consent or notice needed beyond the policy? |
| Q11 | **Language.** Must the pages (and the store listings) be available in Arabic, or is English acceptable for the pilot? |
| Q12 | **Changes to the documents.** Is "we will tell you in the app before a change that matters takes effect" sufficient? |
| Q13 | **Clubs.** Do CourtBook and each club need a written agreement (data roles, bookings, no-shows), and should the terms describe the club's role differently? |
| Q14 | **The commercial model (§2a, Model B).** Before the $1 platform fee starts: who must be the merchant of record and in which country; what an individual (vs a company) may do; invoices or receipts and any tax registration for the fee; the consumer information required before payment (price, fee, who is paid for what); refund and cancellation rules for the fee, including when a club cancels; who is responsible to the player if a club fails to honour a paid booking; and the wording the terms and policy will need (provider named, card data not seen by CourtBook). **Not needed for the first release, which uses Model A.** |
| Q15 | **Where the operation takes place.** Paul operates CourtBook personally as a Lebanese individual; the service and its users are in Lebanon. Does the actual place from which he runs it (for example, if that is Sweden) bring **GDPR** obligations (territorial scope: processing in the context of an establishment in the EU) and with them Swedish ones (supervisory authority IMY, records, processor agreements with Supabase, Vercel, Google, Apple, Sentry and Expo)? Do any EU consumer or e-commerce rules follow? **Open: we do not assume an answer either way.** |

## 5. Store declarations the final pages must match
- **Apple App Privacy and Google Data safety:** `docs/m5/store-package.md` §2–§3. Re-checked against the code on 30 Nov; no change is needed for 0.5.0. Photos are website-only, so there is no app row.
- **Account-deletion URL (Google), privacy-policy URL (both stores) and support URL (Apple):** all on the final domain.
- **Store age rating:** 18+ on both stores, separate from the in-app check.

## 6. Product decisions for Paul (not legal questions)
| # | Decision |
|---|---|
| P1 | Operator details to publish: Paul personally (decided 30 Nov), his full name and a postal address, and the contact email (Q1) |
| P2 | The domain, which sets every public address and the contact email |
| P3 | The sign-in email sender: dedicated Gmail or a domain with a transactional provider (see "production sign-in email" in the project) |
| P4 | Keep "within 30 days" for deletion, or another target (after Q6) |
| P5 | The under-18 closure rule and the no-show limits wording (Pending "proposed" items) |
| P6 | Email notifications: stay off for launch, or a visible setting and a default before turning them on |
| P7 | Languages of the pages and listings (after Q11) |
| P8 | **Trader status** in Play Console and App Store Connect: both stores ask for it now. It needs Paul's **informed, truthful self-assessment** of whether he acts for business purposes, read against each store's own explanation. A targeted consultation is optional; neither a lawyer nor a company is automatically required |
| P9 | The commercial-model details for Model B (fee refunds, receipts, provider) — after Q14, before real payments |
