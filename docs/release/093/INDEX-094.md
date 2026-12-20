# Closed-test release documents — index (authoritative as of 20 Dec 2026)

One document per subject. When two documents disagree, the one listed here wins; the others carry a SUPERSEDED note.

| Subject | Authoritative document | Owner |
|---|---|---|
| **What Paul does, in order** | `OWNER-ACTIONS-094.md` | Aux + Main |
| Candidate, configuration matrix, build sequence, attestation, artifact check | `READINESS-094.md` (§1, §2a, §12–§15) | Aux |
| Google Play Console (every field, internal → closed testing, production access) | `PLAY-CONSOLE-094.md` | Aux |
| Store texts, Data safety / App Privacy, rating, reviewer access, screenshots, assets | `STORE-093.md` (§2–§8, §6a) | Aux |
| 99tests coordinator message, tester handout, 14-day programme, phone numbers | `ONBOARDING-99TESTS-094.md` | Aux |
| Device acceptance (Galaxy A17 short session, iPhone 11) | `DEVICE-ACCEPTANCE-093.md` | Aux |
| Feedback intake, labels, weekly summary | Main's `docs/release/094/TESTER-FEEDBACK-094.md` | Main |
| Severity mapping, defects, crash triage, OTA/hotfix, Christmas support | `OPS-094.md` | Aux |
| Mobile code review and defect register | `REVIEW-094.md` | Aux |
| iOS / TestFlight | `IOS-094.md` | Aux |
| Public-launch backlog, coaching gap, production-access evidence | `LAUNCH-094.md` | Aux |
| Player coach booking (missing vs spec): implementation plan | `COACH-BOOKING-PLAN.md` | Aux + Main |
| Legal pages, Apple revocation, test data and refreshes, pre-build database step | Main's PRE-TEST READINESS (project doc, 20 Dec) and `supabase/fixtures/ct-094/README.md` | Main |
| Legal decisions history | `LEGAL-DECISIONS.md` | Main |

**Current state (20 Dec, 11:00Z):** candidate `614a0665` accepted by Main and frozen; `release/closedtest` = `614a0665` (Paul's
GO, fast-forward); staging 0162 (154); ct-094 set up (#428) and exposure-checked (#429); legal pages not yet public;
no build, upload, submission or publication has happened.

**Superseded (history only):** `TESTER-GUIDE-093.md`, `TESTER-PACKAGE-094.md`, `SUBMISSION-CHECKLISTS-094.md`,
`CLOSEDTEST-093.md`, `DEVICE-CHECKS-093.md`, `RELEASE-PROCEDURE-093.md`, STORE-093 §9a.

**Branches (not in the candidate), each waiting for review:** `aux/094-closedtest-ota` (OTA path for closedtest),
`aux/094-lesson-chat-keyboard` (D1), `aux/094-hardening-tests` (test), `aux/094-aab-verify` (tooling).
