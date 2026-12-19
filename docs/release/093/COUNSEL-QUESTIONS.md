# Questions for counsel: one document (Main, 19 Dec)

These questions cover MatchSlot's privacy policy, terms of use and account-deletion page. The candidate text is on
branch `next/093-legal-4` at `/privacy`, `/terms` and `/delete-account`. Every sentence that is not marked describes
what the software does today. The evidence is in `docs/m5/privacy-evidence.md`. The marked items are listed below.
Nothing is published until counsel answers and Paul approves.

## Facts counsel needs

- **Operator:** Paul Saad, running MatchSlot personally, with no company. He **lives in Sweden**.
- **Service and users:** MatchSlot serves players and sports clubs **in Lebanon** only. Users must be 18 or over.
- **Pricing:** MatchSlot is free and takes no payment. Players pay clubs at the desk. Lessons are paid between player and coach. MatchSlot only records the amounts that clubs and coaches enter.
- **Where the data is:**
  - Supabase (database and sign-in) and Vercel (website), both in Frankfurt, Germany.
  - Resend (sign-in emails).
  - Gmail (application emails and the contact address `matchslot.contact@gmail.com`).
  - Google and Apple sign-in.
  - Google Cloud Vision: an automatic check of new profile photos. Only the image is sent, at the global endpoint. An EU-only endpoint exists.
  - Sentry (error reports).
  - Expo, Apple and Google (app updates and notifications).
  - OpenFreeMap: map images, which the phone fetches directly.
- **Retention:** what is enforced today, and what is not, is in `docs/release/093/RETENTION-POLICY.md`.

## A. Which law applies (Paul's D3)

1. With the operator living in Sweden and the service offered only in Lebanon, **does the GDPR apply** under its Article 3? If it does:
   - What must the privacy page add? For example: legal bases for each purpose, the right to complain to IMY, the transfer wording, and a contact for privacy questions.
   - Is a record of processing or a DPIA needed? For example, for automated photo screening or for chat moderation.
2. **Lebanese law:** what does Law 81/2018 (electronic transactions and personal data) require of this service? Is any declaration or registration needed?
3. **Governing law and courts in the terms:** which should we name? Can a Swedish or a Lebanese choice be enforced against Lebanese consumers? Does any mandatory consumer-protection rule apply whatever we choose? The terms currently read "the law of [to be confirmed with counsel]".
4. **Is the EU Digital Services Act relevant** for chat and reports, given that the service is not offered in the EU?

## B. The privacy policy: marked items

5. **Profile photo:** the wording, and the legal basis for automatic screening by Google Cloud Vision. A photo that fails is refused automatically, with no person involved. Is that an automated decision that needs a notice or a way to contest it?
6. **Service providers:** confirm the list, where each processes data, and the wording on transfers outside Lebanon and, if the GDPR applies, outside the EU/EEA.
7. **OpenFreeMap:** how should we describe an independent service that the phone contacts directly?
8. **Disclosure required by law** (courts, police): what wording?
9. **Photo decision record** (moderator approvals from before automatic screening): it is kept after an account is deleted. How long may it be kept, and when must it be anonymised? It is append-only today.
10. **Past bookings and payments without the person's name, and server records:** how long? Which accounting rule sets the period for club records?
11. **Rights:** which rights apply (Lebanese law, and the GDPR if it applies), how quickly must we answer, and where can people complain?
12. **Retention generally:** the page says plainly, for several items, that no period is set yet. Is that acceptable for publication, or must a period be set and enforced first? Our proposals and the draft purge are in `RETENTION-POLICY.md` §2–3.

## C. The terms of use

13. **Acceptance:** is "By creating an account or using MatchSlot, you agree to these terms" sufficient? Today the app and website link to the terms. There is no separate tick box, apart from the 18+ answer and the community rules before the first chat message.
14. **Liability paragraph** (shown on the terms page as "Our responsibility"): is it enforceable as written, and what does Lebanese law (and Swedish law, if relevant) not allow us to exclude?
15. **Changes:** today we change the "Last updated" date and, for a change that matters, email users before it takes effect. That is a manual email; there is no in-app announcement. Is that sufficient notice?
16. **Reports:** "reviewed by hand, safety and possibly unlawful content first, no response time promised." Is any minimum commitment required?

## D. The account-deletion page

17. "We aim to finish deleting your data within 30 days of your request." In fact the worker runs every 15 minutes and deletion normally completes within the hour. Is a 30-day outer commitment appropriate?
18. "Records kept for the period the law requires" (club and accounting records): which period?

## E. Age and closed test

19. The policy is 18+ only, from an answer to "Are you 18 or over?" given once, with no verification. An under-18 account is closed when we learn of it. Is that sufficient for Lebanon (and under the GDPR if it applies)?
20. The closed test uses a separate test database. Testers come from 99tests and from Paul's contacts. Do testers need their own notice? Or is the main privacy policy enough if it says the test data is deleted before launch (once that deletion is scheduled)?

## What Paul still decides himself

- The postal address on the pages (D2).
- The retention periods, after counsel's answers to 9–12 and 18.
