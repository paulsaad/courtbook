# MatchSlot GDPR-level operational privacy plan (Main, 21 Dec 2026). Proposal: nothing is implemented, migrated or published by this document

**Paul (21 Dec):**
- MatchSlot follows GDPR-level privacy and security standards **whatever its legal establishment turns out to be**.
- No country of establishment is assumed here.
- No residential address is published.

Every item is marked:
- **[M] mandatory** where the GDPR (or Lebanese Law 81/2018) requires it if it applies. Paul's decision makes these the baseline in all cases.
- **[R] recommended**: good practice, not a legal requirement on its own.

This is not legal advice; §8 lists what needs qualified counsel in Sweden or Lebanon.

## 1. Personal data inventory (what exists in the code today)

The source of truth for each row is the privacy policy text (`prep/094-legal-final-2`) and the migration named.

| # | Data | Subjects | Where | Purpose | Legal basis (policy) | Current retention (implemented) |
|---|---|---|---|---|---|---|
| 1 | Email, sign-in records (Supabase Auth), Google/Apple identity claims | players, staff, coaches | Supabase Auth (Frankfurt) | sign-in | contract | while the account exists; deleted with it (0079/0086) |
| 2 | Profile: name, phone, sports, levels, 18+ answer, rules acceptance, areas, favourites | players | `profiles`, related tables | service | contract | account lifetime; deleted with it |
| 3 | Profile photo (256 px), photo decision records | players, coaches | Storage + `photo_*` | service; safety screening | contract; legitimate interest (screening) | until removed / account deleted; decision records: **no period** |
| 4 | Bookings and desk payments | players, walk-ins | `bookings`, ledger | service; club's calendar and money | contract; legitimate interest after deletion | **no period** (de-linked on deletion: "Former player") |
| 5 | Walk-in name, phone, booking notes | walk-in customers (no account) | `bookings`, notes | club's desk | **club's own** basis (club as controller, see §6) | note text erased 400 days after the booking (0141); name/phone until removal request (0146); **no period** |
| 6 | Games, join requests, game chat | players | `matches`, `match_messages` | service | contract | **no period** (own messages deleted on account deletion) |
| 7 | Coach applications and decisions | coaches | `coach_applications` | approval | contract; legitimate interest (record of decision) | **no period** for decided ones |
| 8 | Coach clients: name, phone, notes; lessons; lesson payments; attendance; lesson chat | players, clients without accounts | `coach_clients`, `lessons`, `lesson_*` | coach's business records | **coach's own** basis for client details (§6); contract for linked players | **no period**; client list deleted with the coach's account |
| 9 | Lesson requests and notes (`dev`, 0163) | players, coaches | `lesson_requests` | service | contract; legitimate interest (rate limits) | deleted with either account; **no period** otherwise |
| 10 | Reports, moderation notes, suspensions, blocks | all users | `reports`, `moderation_*` | safety | legitimate interest | report text 180 days after closing (0082, lazy); notes 180 days; report rows: **no period** |
| 11 | Notifications (Bell) | all users | `notifications` | service | contract | **no period**; the user can clear them; deleted with the account |
| 12 | Push devices, delivery records, read audit | app users who allowed push | `push_*` | notifications | consent | devices 90 days idle; outbox 7 days; read audit 30 days; challenges 2 days (0135) |
| 13 | Club applications and verification details | club applicants | `club_applications` | ownership check | contract; legitimate interest | erased on account deletion (decision record kept) |
| 14 | Admin and support access logs (masked support access, F-A1) | staff, players | `club_access_log` etc. | accountability | legitimate interest | **no period** |
| 15 | Error reports | app and website users | Sentry (US) | fixing faults | legitimate interest | Sentry plan retention (not set by us) |
| 16 | Server logs incl. IP | everyone | Vercel, Supabase | security, faults | legitimate interest | provider retention |
| 17 | Email delivery (codes, decisions, admin notices) | users, applicants | Resend (US), Gmail (personal Google account) | service | contract | provider retention; the Gmail mailbox has **no period** |
| 18 | Backups (encrypted, AES-256) | everyone | GitHub Actions artifacts; any downloaded copy | recovery | legitimate interest | artifact `keep_days` (default 30); downloaded copies: **no rule** |

## 2. Proposed retention periods (proposals for Paul; none implemented)

Rule of thumb: keep only while the purpose lasts, then delete or truly anonymise.
- **[M] Mandatory:** the periods must be defined and stated, as Art. 5(1)(e) and Art. 13(2)(a) require.
- **[R] Recommended:** the period values themselves.

**Implementation:** every period that becomes a decision needs its own migration (a scheduled purge in the existing 15-minute worker, as 0141 does), with its own preflight, tests and Paul's GO. **No destructive change without approval.**

| # | Data | Proposed period | Justification |
|---|---|---|---|
| P1 | De-linked bookings and desk payments ("Former player") | 24 months after the booking ends, then aggregate to counts and sums per club and day | covers disputes and a club's yearly accounts; any longer statutory keeping is the club's own duty (an export for the club before deletion) |
| P2 | Walk-in name and phone | 13 months after the booking ends (aligned with the 400-day note rule) | the desk needs recent history; older contact data has no purpose |
| P3 | Game chat | 12 months after the game | social coordination only |
| P4 | Notifications (Bell) | 90 days after reading, 12 months unread | a notice is transient |
| P5 | Lesson requests, decided or lapsed | 12 months after the decision | dispute window; the lesson itself carries what matters |
| P6 | Lessons, lesson payments, lesson chat | 24 months after the lesson | the coach's records and disputes; client details stay the coach's responsibility (§6) |
| P7 | Archived coach clients (phone, notes) | 12 months after archiving | no active relationship |
| P8 | Decided coach and club applications | 24 months after the decision (the ownership decision record for clubs: while the club exists) | evidence of the decision |
| P9 | Report rows after text clearing | 24 months after closing | patterns of abuse; text already cleared at 180 days |
| P10 | Photo decision records | 12 months after the account is deleted | no purpose after that |
| P11 | Access and support logs | 24 months | accountability |
| P12 | Backups | **live: 35 days at most; staging: 30 days.** Downloaded copies: encrypted, listed, deleted within the same 35 days | limits how long deleted data survives in backups |
| P13 | Gmail mailbox (admin notices, support e-mails) | 24 months, or move admin mail to Resend + a business mailbox | the personal mailbox has no retention rule |

## 3. Backups: retention and deletion procedure

- **[M]** Backups are encrypted (done: AES-256, passphrase in a GitHub environment secret) and access-restricted.
- **[M]** A stated retention for every copy (P12). **[R]** Set `keep_days` explicitly on every live run, and record where each downloaded copy is and when it is deleted (a one-line log entry per copy).
- **[M]** Restoring a backup must not bring deleted accounts back. Procedure (proposal):
  1. Before a restore, export the list of account deletions completed after the backup's timestamp (`account_deletions` with status done).
  2. After the restore, run the deletion pipeline again for each of those accounts before the service reopens.
  3. Record the restore and the re-deletions.
- **[R]** Test this procedure once on staging, on Paul's GO.

## 4. Data subject requests (access, correction, deletion, restriction, objection, portability)

| Right | How today | Gap / proposal |
|---|---|---|
| Access, portability **[M]** | by e-mail; Main prepares by hand | **[R]** a reviewed read-only export script (JSON per account: profile, bookings, games, own messages, lessons, requests, notifications), run by Main on Paul's GO |
| Correction **[M]** | profile in the app/website; otherwise by e-mail | — |
| Deletion **[M]** | in app/website (one confirmation) or by e-mail (code to the account address) | — |
| Restriction **[M]** | by e-mail | **[R]** a documented manual step: suspend the account (existing suspension) while the question is settled, with a note |
| Objection **[M]** | by e-mail | assess each case; stop unless compelling grounds |
| Withdraw consent **[M]** | push: phone/app settings; Near me and camera: phone permissions | — |

- **Process [M]:**
  - verify the requester from the account's own e-mail address;
  - answer within **one month** (GDPR Art. 12(3); extendable by two months for complex requests, telling the person);
  - free of charge;
  - keep a request log (date, type, account id, outcome; no request content beyond need).
- **[R]** Use a template reply per right.

## 5. Security incident response

- **[M]** Keep a log of every personal-data incident, even small ones.
- **[M]** If GDPR applies and an incident is likely to risk people's rights, notify the competent supervisory authority **within 72 hours** of becoming aware. If the risk is high, tell the people affected without undue delay.
- **Steps:**
  1. Detect (Sentry, health checks, reports, provider notices).
  2. Contain: the existing kill switches are `push_switch_off`, the photo pause, the publish switch, credential rotation and Vercel promote/rollback.
  3. Assess what data, whose, and how many.
  4. Decide on notification, which is Paul's decision.
  5. Fix and verify.
  6. Write the record.
- **Playbooks [R]:**
  - leaked key or token: rotate, review access logs;
  - an RLS or permission defect exposing data: stop the path, run the exposure audit, notify if needed;
  - account takeover: global sign-out, suspension, reset;
  - wrong-recipient e-mail;
  - a provider's breach notice.
- **[R]** Keep one contact sheet: providers' security contacts and support URLs.

## 6. Responsibilities: clubs, coaches, MatchSlot

| Party | Role (proposed, to confirm with counsel) | Needs |
|---|---|---|
| MatchSlot (Paul) | controller for accounts, bookings made in the app, games, chat, requests, safety | this plan; the privacy policy; provider agreements (§7) |
| Club | controller for the walk-in customer data and notes it enters, and for its own accounting records; MatchSlot processes them on its behalf | **[M] if GDPR applies:** a club agreement with data-processing terms (GDPR Art. 28): instructions, confidentiality, security, sub-processors (the list in §7), deletion at the end, assistance with requests. Today none exists (register D9) |
| Coach | controller for the client details and notes they enter; MatchSlot processes them | the same terms in the coach agreement (accepted when the coach is approved) |

## 7. Provider agreement verification checklist (Paul; account checks, no code)

| Provider | What to verify | Transfer mechanism (published, checked 21 Dec) |
|---|---|---|
| Supabase | the DPA is accepted/signed for the organisation (dashboard → legal documents); projects in eu-central-1 | SCCs (Singapore, US) |
| Vercel | which plan: the DPA wording covers Pro/Enterprise; on Hobby the processor coverage is unclear. Region `fra1` set in `vercel.json` | DPF |
| Resend | DPA incorporated in the terms; sending region | DPF |
| Sentry | DPA accepted in the organisation settings; data scrubbing on; "Prevent storing IP addresses" on (both projects) | DPF + SCCs |
| Google Cloud (Vision) | Cloud DPA applies to the project; synchronous API only (images processed in memory) | DPF + SCCs |
| Gmail (personal account) | Google acts under its own terms (no DPA) | DPF. **[R]** move admin notices to Resend and support to a business mailbox |
| Expo | no customer DPA found published; push tokens and update IDs | DPF self-certified |
| GitHub | backups stored as encrypted artifacts: GitHub DPA under its customer terms | GitHub's own (check) |
| Apple, Google (sign-in, notification delivery) | independent providers under their own terms | — |
| OpenFreeMap | not a provider; the phone fetches map images directly (Hungary, EU) | n/a |

**[M] if GDPR applies:**
- keep a **record of processing activities** (Art. 30): §1 of this plan is its basis;
- list the sub-processors in the club and coach terms.

## 8. Questions for qualified counsel

**Sweden (if Paul is established there):**
1. Is MatchSlot an "information society service" under lag (2002:562) while free and without revenue? If so, §8 requires an address in the state of establishment. Which non-residential address options are acceptable?
2. Does the "controller contact details" duty in Art. 13 GDPR require a postal address for a natural person?
3. Which supervisory authority leads?
4. Is a DPIA needed for photo screening and the coach/club data?

**Lebanon:**
5. Must MatchSlot file a declaration with the Ministry of Economy and Trade under Law 81/2018 before the pilot, or does an exemption apply?
6. Do Lebanese clubs have statutory record-keeping periods for desk payments that MatchSlot's club terms should reflect?

**Both:**
7. The controller/processor split for clubs and coaches (§6).
8. The retention periods P1–P13.
9. The age rule (18+) for Lebanon and India testers.
10. The closed test's processing of testers' data from India: is any Indian DPDP Act obligation triggered?
