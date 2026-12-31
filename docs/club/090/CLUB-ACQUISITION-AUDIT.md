# Club acquisition: shareable links, QR codes, WhatsApp and direct booking pages (WS7, 16 Dec)

Audit of what exists in the code on `club/090-onboarding` (based on #508 `e4af0b01`), the gaps, and a small proposal.
**Nothing here is in mandatory 0.9.0.** Each item needs Paul's approval and goes in after the 0.9.0 release.

## What exists

| Capability | Website | App | Evidence |
| --- | --- | --- | --- |
| A direct page per club | Yes: `/club/<slug>`, public once the club is published, with the booking grid | Yes: `club/[id]` screen, reached from lists only | `src/app/club/[slug]/page.tsx`, `mobile/app/club/[id].tsx` |
| Unpublished clubs hidden | Yes: not found for players and signed-out visitors (journey K7) | Same database rule | `clubs` read policy, `club_apply.mjs` K7 |
| Link preview (WhatsApp, Instagram, Facebook) | **No.** The club page sets no title, description or image, so a shared link shows the site default | n/a | no `generateMetadata` in the club page |
| "Share this club" button | **No** | **No** | none |
| WhatsApp share | Only after a booking ("send the booking to friends", `wa.me`) | Same idea after booking | `src/app/bookings/[id]/page.tsx` |
| QR code for the club | **No** | **No** | no QR library in either package |
| Link opens the app if installed | **No.** No Universal Links or App Links; deliberately not at launch (2 Dec plan §4.4) | Scheme links only (`matchslot://`) | `mobile/app.config.*` scheme only |
| Owner sees their club's public link | Yes: "Public club page" in the club portal's sidebar | No | portal sidebar |

## Gaps that matter for getting clubs and their players on board

1. **A shared club link looks generic.** In WhatsApp, the most common channel in Lebanon, the preview says
   "MatchSlot" with no club name. Clubs will share their link; the preview should name the club, its town and sports.
2. **Owners have no "share my club" tool.** Today they copy the address from the browser.
3. **No printable QR code** for the reception desk, the club's walls or its Instagram story.
4. **The link always opens the website**, even when the player has the app. Acceptable for launch: the website books
   the same way.

## Proposal (after 0.9.0, website-only, no database change)

| # | Item | Size | Class |
| --- | --- | --- | --- |
| A1 | Club page metadata: title "Club name · Town", description from sports and town, the club's logo or the MatchSlot card as image. Published clubs only; unpublished stay `noindex` | small | website-only |
| A2 | "Share your club" card in the owner's portal (owner and manager): the link, Copy, WhatsApp (`wa.me/?text=`), and the phone's share sheet where available | small | website-only |
| A3 | QR code on the same card: generated in the browser from the public link, downloadable PNG and an A5 printable poster ("Book this court on MatchSlot") | small to medium | website-only (one small QR library, reviewed) |
| A4 | Optional tracking parameter `?ref=qr` / `?ref=wa` counted without personal data | small | website + a counter; needs a privacy note first |
| A5 | Universal Links / App Links for `/club/<slug>` so the link opens the app | medium | **native build** + `.well-known` files on the production domain; only after the production domain and the Play app-signing key exist |

Recommended order: A1 and A2 together (one PR), then A3. A4 only if Paul wants the numbers. A5 with a later native
build.

## Kept out of 0.9.0

All of A1–A5. 0.9.0 keeps the club page, the owner's "Public club page" link and the post-booking WhatsApp share as
they are.
