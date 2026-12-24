# Legal decisions for Paul: one list (Main, 19 Dec)

The Android closed test with 99tests starts shortly after 26 Dec. Google Play needs a public privacy policy and an
account-deletion page for it. The app's release gate refuses to build until `https://matchslot.app/privacy`,
`/terms` and `/delete-account` answer with **final** pages: no draft notice, no marked item, a "Last updated" date,
and indexable. Counsel's 20 questions (`docs/release/093/COUNSEL-QUESTIONS.md`) will probably not all be answered by
then. So the first decision is how to publish.

I am not a lawyer. The options below describe what each text says and what the software does. They are not legal advice.

## L0: Publish for the closed test (decide first)

| Option | What is published | Needs |
|---|---|---|
| **A. Interim version now, counsel afterwards (recommended)** | Branch `next/094-legal-interim` `b2238bd4`. Every counsel marker is replaced by wording that is true today, so nothing is promised beyond what the software does (list below). Counsel reviews it later, and any change follows the "Changes" rule: a new date, plus an email to users if the change matters. | D2 (or D2-interim), then AUTH-LEGAL-WEB |
| B. Wait for counsel | Today's draft, finalised after counsel answers | Counsel's answers before 26 Dec, then D2, D3 and AUTH-LEGAL-WEB |

**What option A changes** (`next/094-legal-interim`, compared with the draft):
- Privacy:
  - **Profile photo:** "If you think a photo was refused by mistake, write to us at matchslot.contact@gmail.com."
  - **Service providers:** "Several of these providers are based outside Lebanon, and your information may be processed in the countries where they operate."
  - **Map images (OpenFreeMap):** only the marker is removed; the wording is unchanged.
  - **Disclosure:** "When the law requires us to, we share information, for example with a court or the police."
  - **Retention:** for the photo decision record and for past bookings kept without a name: "We have not yet set a period…". Server records: "kept under the providers' own retention rules".
  - **Rights:** "Ask us at … for a copy of your information, to correct it, or to delete it." There is no response-time promise and no GDPR statement.
- Terms:
  - The acceptance sentence and the "Our responsibility" paragraph are kept as written. That paragraph ends: "Nothing in these terms removes a responsibility that the law does not allow us to remove."
  - **There is no governing-law clause until counsel names one** (see D3).
- Deletion page:
  - "We aim to finish deleting your data within 30 days" stays: the deletion worker runs four times an hour.
  - "for the period the law requires" stays.
  - **"refunds already owed to you are still paid" is removed.** Nothing is paid through MatchSlot, so the sentence was inaccurate (found in today's check; see `LEGAL-CLAIMS-094.md`).
- Tests:
  - no placeholder text;
  - the only duration on the deletion page is the 30-day aim, tied to the worker's schedule;
  - no refund wording.
  - A dry run as "final" with a date and an address passes (src/app: 1217 tests).

## D2: Postal address on privacy and terms
- **D2-a:** you give the address. I put it in, set `LEGAL_STATUS = "final"` and the date, and that is one commit.
- **D2-b (interim):** the pages name you as the operator with the email address only, and the address is added after counsel. This is legally weaker; counsel question 1 decides whether an address is required.

## D3: Governing law
- **D3-a (prepared in option A):** no clause until counsel answers. The default rules then apply.
- **D3-b:** name the law of Lebanon now. The service is offered only in Lebanon, but you live in Sweden; counsel question 3.

## D4: Retention periods (not needed for the closed test)
The pages say "not yet set" for these items. Proposals (`RETENTION-POLICY.md` §2):
- lesson chat: 1 year;
- game chat: 1 year;
- read notices: 1 year;
- coach application content: 2 years after the decision;
- past lessons: 5 years (counsel).

Approving them leads to migration 0162 (drafted, tested 5/5, not applied) and a page update. Each step needs its own GO.

## D5: Counsel
Send `docs/release/093/COUNSEL-QUESTIONS.md` (20 questions, A–E) to the lawyer of your choice. Question 20 asks whether the 99tests testers need their own notice.

## D6: Publication (AUTH-LEGAL-WEB)
After L0 and D2, I:
1. create branch `legal-web` at the approved commit;
2. check it from outside: HTTPS, the four pages, no noindex;
3. run the app's own legal-page check (`check-legal-pages.mjs`).

Before that, the Vercel project and the DNS must exist (`LEGAL-SITE-094.md`, steps V1–V8).

## Store forms that depend on these pages (Aux's STORE-093, for information)
- **Play Console:**
  - App content → Privacy policy URL `https://matchslot.app/privacy`.
  - Data safety → account deletion URL `https://matchslot.app/delete-account`.
- **The closed-test build's own declarations (Aux, accepted):**
  - device ID not linked;
  - Payment Info linked (amounts recorded by clubs and coaches);
  - push off on the closed-test channel.

  The day push is turned on for a store build, those declarations must change.
