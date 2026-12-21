# MatchSlot: decisions for Paul (Main, 21 Dec 2026; updated 22 Dec with Paul's answers)

**Covers:** retention periods, the message filter, and the open legal questions. Each item is marked:
- **Part 1:** needed **before external testing** (the 99tests closed test);
- **Part 2:** needed **before the public launch**.

My recommendation is given for each item. **You decide.** Nothing here is implemented, loaded or published.

Basis: GDPR-level standards whatever the country of establishment. No address, company or jurisdiction is assumed. Legal points are questions for counsel, not answers.

---

## Part 1: before external testing

| # | Decision | My recommendation | Why |
|---|---|---|---|
| E1 | Approve the corrected legal text (`prep/094-legal-final-3` `5922dd78`: `bb38d563` plus the Supabase transfer wording you verified on 22 Dec) and give GO AUTH-LEGAL-WEB | approve | blocks the free checks-only runs and both builds |
| E2 | Contact details on the legal pages: your name and `matchslot.contact@gmail.com`, no postal address | keep for the closed test, and put question L1 to counsel before launch | no address can be published without inventing one; the closed test is free and limited |
| E3 | Provider agreements | **Supabase: done** (DPA v2.1 of 7 Dec 2026, part of the terms including Free, SCCs in Section 12 and Schedule 2; Paul 22 Dec). **Vercel: Pro** (Paul). **Sentry: open**, 6 steps in PROVIDER-COMPLIANCE-REGISTER-097 §3 | the privacy policy names these providers; evidence is kept in the provider compliance register |
| E4 | Retention during the closed test | **no new periods.** The published text already says plainly which periods are not yet set (Part 2, R1) | promising periods we have not built would be an invented commitment |
| E5 | What happens to testers' accounts and activity **after** the closed test | **Agreed in principle (Paul 22 Dec):** external tester accounts are deleted 60 days after the announced end of testing, with advance notice, and with protection for non-test accounts (only accounts on the closed-test tester list are affected). Before external testing: the wording goes into the tester onboarding message, and the deletion step is prepared as a reviewed procedure that refuses any account not on that list | testers know at the start; their data is kept throughout the test |
| E6 | Message filter during the closed test | **optional:** load the reviewed 106-term list on staging (a data insert, your GO), so false positives show up in real use. Not loading is also safe: reporting, blocking and the daily review are live | see the design in Part 2, F1–F7 |
| E7 | Testers in India (counsel question L10) | ask counsel before or during the test; it does not block it in my view, but that is a legal judgement I can't make | they are real people whose data we process |

---

## Part 2: before the public launch

### R. Retention periods (privacy plan §2; GDPR Art. 5(1)(e), 13(2)(a))

**Status:** each period you accept needs its own purge job (a migration, with tests, a preflight and your GO) and a sentence in the privacy policy. Rows marked **today** are already implemented.

| # | Data | Proposed period | Today |
|---|---|---|---|
| R1 | Past bookings and desk payments after the player deleted the account ("Former player") | 24 months after the booking, then only daily counts and sums per club. The club gets an export first, because accounting duties are the club's | kept, no period |
| R2 | Walk-in customer name and phone | 13 months after their last booking | until the club removes them |
| R3 | Booking note text | **today:** 400 days | ✓ |
| R4 | Game chat | 12 months after the game | no period |
| R5 | Notifications | 90 days after reading; 12 months if unread | no period |
| R6 | Lesson requests, decided or lapsed | 12 months after the decision | no period |
| R7 | Lessons, lesson payments, lesson chat | 24 months after the lesson | no period |
| R8 | Archived coach clients (phone, notes) | 12 months after archiving | until the coach changes them |
| R9 | Decided club and coach applications | 24 months after the decision. A club's ownership decision record is kept while the club exists | partly |
| R10 | Report rows (text already cleared at 180 days) | 24 months after closing | text ✓, rows no period |
| R11 | Photo decision records | 12 months after the account is deleted | no period |
| R12 | Admin access records (support reads, phone reads) | 24 months | no period |
| R13 | Backups | production 35 days at most; staging 30 days (**today:** GitHub copies default to 30 days). Downloaded copies are deleted within the same period | partly |
| R14 | Admin and support e-mail in the personal Gmail | 24 months, or move admin notices to Resend and support to a business mailbox | no rule |

**Decide:** accept as proposed, or give your period per row. Counsel confirms in L8.

### F. Message filter: proposed design

**Status:** the mechanism has been live since 0074. It is applied to game chat and, since 0160, to lesson chat. The word list is **empty**. The 106-term list was reviewed on 30 Nov (`store/moderation-filter-draft`), with 68 regression cases, and is not loaded.

| # | Design point | Proposal |
|---|---|---|
| F1 | Where | Game chat and lesson chat, as today. Names, game titles and reports are not filtered; they are covered by reporting and review |
| F2 | List | The reviewed 106 terms (English, French, Arabic, Lebanese Arabizi). Kept in the repository with its regression cases; every change is reviewed and re-tested, then loaded as data with your GO |
| F3 | Matching | Whole word or phrase, case-insensitive, as today. **Add before launch:** the same normalisation on both the message and the term: remove tatweel and Arabic diacritics; unify أ إ آ → ا, ى → ي, ة → ه; collapse three or more repeated letters. **Digits are never mapped to letters**, because Arabizi uses 2, 3, 5, 7 as letters |
| F4 | What the sender sees | "This message can't be sent. Check the community rules." (today's words), and the message can be rephrased. In Arabic too, with the interface |
| F5 | What is stored | Nothing about a refused message: no text, no record of who sent it. At most a daily count per chat type, to tune the list |
| F6 | Not the main protection | Reporting, blocking, suspension and the daily Admin → Reports review (24-hour target, threats first) stay the primary safeguard |
| F7 | Tests | The 68 existing cases plus normalisation cases (each normalisation step, the Arabizi digits, the false positives already removed) on a real local database, before any load |
| F8 | Test results (22 Dec, local, `prep/097-word-filter-tests` `d2365f4f`) | 132 cases (64 new + the 68 of 30 Nov), each under today's rule and under F3: all as expected. Three things for you to decide: (1) `kos` also blocks "Kos" (the Greek island): keep it as an accepted cost, or remove the term; (2) F3 turns خوّل ("authorised") into the listed term خول: drop that term, or do not strip the shadda; (3) trash talk such as "b2otlak bel padel" is blocked by the reviewed threat terms: keep it (safer) or remove the threat phrases (friendlier). Neither rule catches spaced letters or digits used for letters; reporting stays the safeguard |

**Decide:**
- (a) approve the 106-term list;
- (b) approve the normalisation F3, which is a migration with tests;
- (c) load it in the closed test (E6) or first at launch.

### L. Outstanding legal questions (for counsel in Sweden and Lebanon)

| # | Question | Needed before |
|---|---|---|
| L1 | Country of establishment, and the contact details the legal pages must carry. Is name and e-mail enough under GDPR Art. 13? If Sweden: is MatchSlot an "information society service" under lag (2002:562) while free, so that § 8 requires an address in Sweden? Which non-residential address options are acceptable? | launch (E2 covers the closed test) |
| L2 | Lead supervisory authority (Sweden: IMY), and whether an EU representative is needed if the establishment ends up outside the EU | launch |
| L3 | Lebanon, Law 81/2018: is a declaration to the Ministry of Economy and Trade needed before the public launch? | launch |
| L4 | Clubs and coaches: confirm that they are controllers for the walk-in and client details they enter, with MatchSlot as processor. That means club and coach terms with Art. 28 data-processing clauses; none exist today | launch |
| L5 | Is a DPIA needed for photo screening, or for coach and club data? | launch |
| L6 | Age rule: 18+ for all users, including Lebanon | launch (18+ already applies in the closed test) |
| L7 | Do Lebanese clubs have statutory record-keeping periods that the club terms and R1 should reflect? | launch |
| L8 | Confirm the retention periods R1–R14, or the criteria the policy must state instead | launch |
| L9 | Arabic legal pages: must the Arabic text be legally binding, and which version prevails? | launch (Arabic interface required) |
| L10 | Testers in India: does India's DPDP Act create any duty for the closed test? | external testing (E7) |
| L11 | Record of processing (Art. 30): the inventory in the privacy plan §1 is its basis. Is it required at our size, given the processing is not occasional? | launch |

**Already decided (no action):**
- **Admin access to players' phone numbers** (your 21 Dec decision): the change is being prepared for the next staging release. Normal admin screens show only the last 3 digits. A full number is shown only for a real case (deletion request, report, booking dispute; safety or support with a written reason), and every such read is recorded. The 22 Dec bypass audit found one more way in: an admin could make themselves a club member, but only when admin club changes are switched on (off by default). That way is now refused too.
- **Arabic, production push and badges:** required for launch; tracked in the register.
