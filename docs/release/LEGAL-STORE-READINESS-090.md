# Legal, store and commercial readiness (13 Dec, Main; engineering view, not legal advice)

**Nothing published or submitted.** `src/lib/legal.ts`: `LEGAL_STATUS = "draft"`. The pages say so at the top, show
unfinished sentences as marked items, and are not indexed. A test refuses "final" while any marked item remains.
**Engineering readiness ≠ legal approval:** the operator's name, address, jurisdiction and the final wording need Paul
and counsel.

## Inconsistencies between the drafts and what the product does

| # | Page | Today's text | Reality | Action |
|---|---|---|---|---|
| L-1 | Privacy, profile photo | "A new photo is checked by our photo moderators before anyone else can see it… until they approve it" | Pre-approval was **retired by 0117** (staging); photos are screened automatically by Google SafeSearch, and published or refused at once. **Google Cloud Vision** is not in the processor list. Uploads are paused | rewrite before any photo activation: automatic screening, provider named, what is sent (a 640 px copy, no metadata), no face recognition, refused photos not kept; or say photos are unavailable while paused |
| L-2 | Privacy | (nothing) | **Walk-in customers** (people a club books by name and phone, no account), the 0.9.0 club customer list, Find, and **guest removal requests** (0146) | add a section: what clubs record about walk-ins, who sees it (club members; MatchSlot support, recorded and masked), how a walk-in asks for removal |
| L-3 | Privacy | "administrators can see what is needed…" | 0.9.0: support reads of club customer data are **recorded**, and phones are masked for non-member admins | can say so (a privacy strength) |
| L-4 | Privacy | (nothing on maps) | the 0.9.0 **app map** (Aux, free map tiles; provider to confirm) may send tile requests from the device | Aux to name the tile provider; add it to providers, or ship the no-map branch |
| L-5 | Privacy | (nothing on push) | push **off** | nothing until activation; then name Firebase/APNs and the device token |
| L-6 | Privacy, terms | money: "Nothing is paid through MatchSlot" | still true; 0.9.0 **records** desk payments (amount, method, staff, drawer) for the club | add "clubs may record how you paid at the desk" and its retention (financial records) |
| L-7 | Both | `[operator]`, `[postal address]`, `[jurisdiction]` | undecided | Paul and counsel |
| L-8 | Privacy | retention for past bookings and payment records "without your name" not promised | a retention decision is pending (D-M1 93-day money window is a visibility rule, not deletion) | retention policy decision |

Nothing claims push, online payments or photos as live, except L-1, which describes a pre-approval flow that no longer
exists.

## Store readiness (from Aux's 7 Dec drafts; to be refreshed by Aux)

| Item | State |
|---|---|
| Listings, descriptions, screenshots | drafts (7 Dec); screenshots must wait for the visual decision and real club content |
| Reviewer accounts and demo club | planned; a production demo club and reviewer sign-in need production at 0.9.0 and are **not rehearsed** |
| Account deletion in app | built (0086), Apple token revocation (0112) not yet on production |
| Apple privacy labels / Google data safety | drafts; must match L-1…L-6 once fixed |
| Support e-mail | `support@matchslot.app` (forwarding, DNS E1); verify it receives before publishing |

**Commercial onboarding:** see `ONBOARDING-FIRST-CLUB-090.md`.

**Recommendation:**
- Fix L-1, L-2 and L-6 in the drafts now (engineering-accurate wording, still draft).
- Send them to counsel with the operator details.
- Store submission comes after the controlled pilot, not before.
