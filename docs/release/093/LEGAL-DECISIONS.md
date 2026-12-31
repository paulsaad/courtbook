# Legal decisions: one list (Main, 19 Dec)

This document lists every text on the legal pages that is still marked as not final (`<Pending>`). Each line shows
the kind of item, the fact that settles it where there is one, the proposed text, and who decides.

The legal candidate is branch `next/093-legal-2` at `2371abae`, on top of follow-up `0f536a79`. It is not
published. It goes out only with Paul's approval, together with the closed-test native build: its camera test
waits for that build's app.json.

Kinds:
- **decision** — Paul decides.
- **legal** — counsel confirms (`docs/legal/lawyer-handover.md`).
- **proposed** — Main's wording, for Paul to accept.

## Resolved in the candidate (facts from the code or the provider)

| Page | Was | Now | Evidence |
|---|---|---|---|
| Privacy, photos | "How long Google Cloud Vision keeps a checked copy, under its terms" (legal) | Google Cloud Vision checks the photo as it arrives and does not store it: for this kind of check the image is processed in memory and not written to disk | Our server calls only `images:annotate`, the online endpoint. Google's Vision data-usage FAQ says online requests are processed in memory and not persisted; only asynchronous batch requests are stored, for a few hours. A new test in `legal.test.tsx` keeps the sentence on the page only while there is no asynchronous call in `src` |
| Privacy, camera and notifications | (missing) | Camera only on "Take a photo"; notifications disclosed; Expo, Apple and Google named as carriers of notifications | Aux `0f21f634` |

## Paul decides (no fact can settle these)

| # | Page | Text | Proposal |
|---|---|---|---|
| D1 | Terms, Privacy | Operator: full legal name | Paul's full legal name (MatchSlot is run by him personally) |
| D2 | Terms, Privacy | Postal address | A postal address that can receive legal mail. It may be a PO box |
| D3 | Terms | Governing law and courts: "[jurisdiction]" | "the law of Lebanon, and the courts of Beirut decide disputes". Counsel to confirm |
| D4 | Terms | How quickly reports are reviewed | "within 2 working days". Only if someone named reads reports on that schedule (LB10) |
| D5 | Privacy | How long lessons, their payment records, lesson chats and coach applications are kept | Lessons and payments: 5 years after the lesson. Lesson chat: 1 year after the lesson. Coach application: while the account exists, then as for club applications. **Today the code keeps all of these indefinitely.** A period needs a purge job (≈0.5 day, new migration), so choosing one is also a build decision |

## Main proposes (Paul accepts or rejects)

| # | Page | Text | Fact |
|---|---|---|---|
| P1 | Terms | "Repeatedly not turning up may lead to limits on booking." | **No such limit exists in the code.** Staff can mark a no-show, and nothing restricts the player afterwards. Remove the sentence, or keep it as a stated policy that is applied by hand (suspension) |
| P2 | Terms, Privacy | "If these terms (this policy) change in a way that matters, we will tell you in the app before the change takes effect." | The app has the Bell and push for this. Accept as written |
| P3 | Privacy | "If we learn that an account belongs to someone under 18, we will close it." | The administrator's suspension and closure tools exist (0082, 0111). Accept as written |

## Counsel confirms

The handover is `docs/legal/lawyer-handover.md`; these items are added to it.

| # | Page | Text |
|---|---|---|
| L1 | Terms | "By creating an account or using MatchSlot, you agree to these terms." (acceptance mechanism) |
| L2 | Terms | Limitation of liability paragraph |
| L3 | Privacy | Profile photo: wording and legal basis |
| L4 | Privacy | The list of service providers, where each processes data, and the wording on transfers outside Lebanon. **Facts for counsel:** Supabase (Frankfurt), Vercel (`fra1`, Frankfurt, from `vercel.json`), Resend, Gmail, Google sign-in, Google Cloud Vision (global endpoint `vision.googleapis.com`; an EU-only endpoint exists and could be chosen), Sign in with Apple, Sentry, Expo, Apple and Google push |
| L5 | Privacy | How to describe OpenFreeMap, which the phone contacts directly |
| L6 | Privacy | Disclosure when the law requires it (courts, police) |
| L7 | Privacy | Retention of the photo decision record and when it is anonymised |
| L8 | Privacy | Retention of past bookings and payment records without the person's name, and of server records |
| L9 | Privacy | The rights under Lebanese law and how quickly requests are answered |
| L10 | Delete account | "We aim to finish deleting your data within 30 days of your request." **Fact:** the deletion worker runs every 15 minutes (`vercel.json`: minutes 7, 22, 37, 52), so deletion normally completes within the hour. The 30 days is an outer commitment |
| L11 | Delete account | Records kept "for the period the law requires" (accounting) |

## What blocks publication

- **The store closed test** needs only the privacy page to be true for the build: camera, notifications and photos.
  The legal candidate does this. The decision items D1–D3 show as marked placeholders, which is how the 0.9.0 pages
  already ship.
- **The public production launch** needs D1–D5 decided and L1–L11 confirmed (launch blocker PB8).
