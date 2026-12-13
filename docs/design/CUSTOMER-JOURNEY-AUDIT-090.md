# Customer journey audit: the website as a player (13 Dec, Main)

**Method.**
- Real build of the 0.9.0 preparation tree (`next build` + `next start`) against the local API, with synthetic data:
  the three fixture clubs, plus a booking, two games and two coaches added for this audit only.
- Signed out and signed in as a player; phone width 390 and desktop 1440.
- Screenshots: `docs/design/` comparison canvas ("Current" column).
- The app is Aux's (mobile journey to be audited there).
- Bugs are separated from preferences.

## Bugs (measured)

| # | Screen | Bug | Evidence | Status |
|---|---|---|---|---|
| W-1 | Coach profile (phone) | **The "Message on WhatsApp" button is hidden under the tab bar and cannot be tapped.** It is the page's only action | button 776–828 px, tab bar from 779 px (scrolled to the end). The same code is on staging `62c3fefb` | **fixed** on `fix/web-coach-contact-above-tabbar` (`f94011c4`, guard test; after: 711–763 px). Not merged |
| W-2 | Coach profile | "Mon 14 Dec" wraps onto two lines (5 rem column) | screenshot | fixed, same branch |
| W-3 | Home, desktop | "Where do you usually play?": **Save** is narrow and **Not now** stretches to the full width | desktop screenshot | open (small) |
| W-4 | Home, desktop | the next-game card breaks "20:00–" / "21:30" across lines | desktop screenshot | open (small) |
| W-5 | Profile | **"Add a photo" is offered while uploads are paused**: a visible feature that cannot work | phone screenshot; `photo_uploads_paused = on` | open: hide while paused (website and app) |
| W-6 | Notifications | the unread tint stops before the close button (white strip on the right) | phone screenshot | open (cosmetic) |
| W-7 | Find a game | the sport filter lists the whole catalogue (badminton, basketball, football…) although no listed club offers them | phone screenshot | open: list sports offered in the chosen area |

## Unfinished feel and dead ends (not bugs)

- **Signed-out Home** is a large hero, three tiles, then an empty page. No clubs, no free times, no reason to scroll.
  The first-time user's question is "where can I play tonight?"; the answer is one tap away (Courts) but not visible.
- **Club page, Book tab**: address card, six facility chips and seven rule chips come **before** the free times. The
  booking grid starts below the first screen. A player who opened "Book" sees information first.
- **Staging-only**: the "Fictional demo club" chips (beige) on every club. Correct for staging; not a production issue.
- **No pictures** anywhere (no club photos or logos, no profile photos). This is content, not design: register P9, P21.

## Wording (first-time users)

- "Free times, today and this week" (Home tile) and "Next free times · 60 min, tap to choose" (club) say the same
  thing differently. Proposal: "Free times" everywhere, with the length shown on the times.
- "Set your level to see fit" (games): unclear. Proposal: "Set your level to see games that fit you".
- Booking ticket, "Pay at the club / Nothing is paid through MatchSlot. Settle with Cedars Sports Club when you
  arrive.": clear; keep.

## The journey, step by step (website)

| Step | Works? | Note |
|---|---|---|
| Discover, open, browse clubs signed out | yes | Courts and club pages are public; coaches and games need sign-in (by design) |
| Find a sport, find free courts | yes | Courts: day strip and sport chips, times per club |
| Understand the total price | **yes, strong** | price shown before accepting; ticket shows "Pay at the club $48.00" |
| Register / sign in | yes | e-mail code, Google; age 18+ asked before booking |
| Reserve | yes | quote → accept the price → reserve; lost-answer recovery tested |
| Confirmation, find the booking | yes | ticket page; Bookings tab with Upcoming / Past and cancelled |
| Contact the club | yes | Directions; phone on the Info tab |
| Cancel | yes | free-cancellation time stated on the booking |
| Find players, join, chat | yes | games board, approval mode, game chat |
| Find a coach | **no on phones** until W-1 is merged | WhatsApp button covered |
| Profile, notifications | yes, with W-5 | |
| Account deletion | yes | Profile → Delete my account |

## Priorities

1. W-1 (merge the fix: the coach journey is broken on phones).
2. W-5.
3. Book tab order: free times first, details below.
4. W-3, W-4, W-7.
5. Signed-out Home: show today's free times near the user (category B, 0.9.1).
