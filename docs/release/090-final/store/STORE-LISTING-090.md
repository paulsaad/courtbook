# MatchSlot 0.9.0 — store listing package (WS12)

Prepared by Aux, 16 Dec night. **Nothing has been uploaded or submitted.** Texts need Paul's approval. Product facts come from Paul's clarification of 16 Dec, recorded by Main:
- MatchSlot is run by Paul personally.
- It is free for players and clubs: no MatchSlot fees, no subscriptions and no online payments.
- Court prices are paid at the club.

The texts describe only what 0.9.0 actually does with push notifications, photo uploads and online payments **off**.

## 1. Assets

| Asset | File | Spec check (16 Dec) | State |
|---|---|---|---|
| Play icon | `../../090-expanded/play/MatchSlot_Play_Icon_512.png` | 512 × 512, 32-bit PNG (RGBA), 363 KB (limit 1 MB) | ready, from the approved brand file |
| Feature graphic | `../../090-expanded/play/MatchSlot_Play_Feature_1024x500.png` | 1024 × 500, 24-bit PNG (RGB, no alpha) | ready, from the approved website lockup |
| Phone screenshots (Play) | made with `compose_screenshots.py play` | 1080 × 2160 (2:1 is Play's limit; the A17's 1080 × 2340 is too long to upload as it is) | **to capture** (§3) |
| iPhone screenshots (App Store) | made with `compose_screenshots.py appstore` | 1206 × 2622, the one required iPhone slot ("Dynamic Island, medium display"); iPhone 11 captures fit no slot as they are | **to capture**; only needed for an App Store submission, which is not planned yet |

`compose_screenshots.py` only removes the status bar and fits the picture into the size. It never draws on the app and never cuts the app's own content. Margins are filled with the brand green. Its earlier version (090-expanded) centre-cropped to 1080 × 1920, which cut the A17's tab bar; this one replaces it.

## 2. Texts (English; for Paul's approval)

**App name (30):** `MatchSlot: Book Courts & Play` (29 characters)

**Short description (Google, 80):**
`Book courts at clubs in Lebanon, find players, and run your club from your phone.` (79)

**Full description (Google, ≤ 4000; App Store "Description"):**

> MatchSlot brings players and sports clubs together in Lebanon.
>
> FOR PLAYERS
> • Find clubs near you, in a list or on the map, and see which courts are free today.
> • See the price before you book. You pay the club directly, at the club, as usual.
> • Keep your bookings in one place, and cancel within the club's notice when plans change.
> • Find players at your level: join open games or start your own, and chat with the players in your game.
> • Find a coach at the clubs, with their prices.
>
> FOR CLUBS
> • Register your club from the app. MatchSlot checks every club before it goes live.
> • Run the club from your phone: courts, prices, opening hours, closures, staff, bookings and walk-ins.
> • Decide your own booking rules and cancellation notice.
> • Publish your club when it is ready, and hide it whenever you need to.
>
> FREE
> MatchSlot is free for players and for clubs: no MatchSlot fees and no subscriptions. Court prices are the club's own, paid at the club.
>
> SAFE
> Report a club, a player, a game or a message from the app; MatchSlot reviews every report. You can request account deletion directly from the app.

**Every advertised feature checked against 0.9.0 (16 Dec night, Paul's item 5):**

| Claim | Where it is in 0.9.0 | Proven by |
|---|---|---|
| clubs near you, list and map; free courts today | Courts tab (list, Map) | `courtsMap`, `courtsDiscovery`, `courtsSummary` |
| price before you book; pay at the club | quote → booking; online payment off | `priceAcceptance`, `reserve`, `payGate` |
| bookings in one place; cancel within the club's notice | Bookings tab; cancel | `bookings`, `cancel`, `cancelUntilStart`, `localdbBookingPolicy` |
| open games at your level; start, join, chat | Games tab; game chat (writes on for staging and live) | `games`, `gameActions`, `chat`, native journeys |
| find a coach at the clubs, with prices | Home → Find a coach | `coaches` |
| register a club; MatchSlot checks it | Club Owner / Profile → Register a club | `clubRegistrationScreens`, `localdb0150*`, journey onboarding-s9 |
| run the club from the phone: courts, prices, hours, closures, staff, bookings, walk-ins | Club workspace (Settings, Team, Hours, Closures, Walk-in, Calendar) | `desk*`, `localdb0150App`, journeys (210) |
| own booking rules and cancellation notice | Club information → Booking rules (0–168 h) | `deskManageScreens`, `localdbBookingPolicy` |
| publish / hide | Settings (owner) | `localdb0150App` (publish, hide, republish) |
| report a club, player, game, message | club Info tab, Help → Report player, game header, chat message | `clubReport`, `safety`, `photoReportInGame` |
| request account deletion from the app | Profile → Delete my account | `accountClosing`, `deleteAccount*`, `localdbStaffDeletion` |

What it deliberately does **not** say:
- "in two taps" (a report is three: open, reason, send) or that deletion is immediate (it is a request: a sole owner's club is handed over first);
- notifications, photo uploads or online payment (all off in 0.9.0);
- Arabic interface (the app is in English and shows Arabic club text correctly, but its interface is not translated);
- any number of clubs or users.

**Club-first positioning:** the short description ends with the club owner's reason to install. The first screen offers Player and Club Owner. The full description gives clubs equal space.

**Links (must be live before any upload: Main's L1–L7):**
- Privacy policy: `https://matchslot.app/privacy`
- Account deletion: `https://matchslot.app/delete-account` (legal page, no sign-in; it points to the app's Profile → Delete my account and to the support e-mail)
- Support: the support e-mail Paul chooses (Main recommends `support@matchslot.app` once forwarding is verified)

**Category:** Sports. **Audience:** 18+ (Paul's decision). **Data safety:** Main's WS9 table; no financial information collected.

## 3. Screenshot capture (Paul, once the approved update is on the phones)

**Phones:** Galaxy A17 for Play; iPhone 11 for the App Store set, only if and when App Store submission is planned.

**Only genuine captures. No made-up screens. Nothing disabled may appear.**

**Important:** the **staging** app shows a `STAGING` mark on Home under the logo. Shot 1 (Home) must therefore come later, from the closed-test build: the live package on the staging data, with no mark. The other screens can be captured now from the staging app; that mark appears only beside the logo.

**Accounts:** the demo player and demo club owner from Main's staging setup (#509). Never a real person's account.

| # | Who | Screen | How to get there | Wait for |
|---|---|---|---|---|
| 1 | Player | Home with clubs nearby | open the app (**closed-test build only**) | the list filled, no spinner |
| 2 | Player | Courts: the map view | Courts tab → Map | the map tiles drawn |
| 3 | Player | A club's day: free times and prices | tap a club | times shown |
| 4 | Player | Booking ticket | book a free time → the confirmation | the ticket |
| 5 | Player | Games: open games at your level | Games tab | the list |
| 6 | Club owner | Club workspace: today's calendar | Profile → Club workspace | today's bookings |
| 7 | Club owner | Courts and prices on the phone | Club workspace → Settings → Courts / Prices | the form filled |
| 8 | New user | Register your club (step with the declaration) | first launch → Club Owner, or Profile → Register a club | the form, demo data only |

**How:**
1. A17: press **Power + Volume down** briefly. iPhone 11: press **Side button + Volume up** briefly.
2. Do not crop or draw on the phone.
3. Move the files to the computer as **originals**: Quick Share, Google Drive, AirDrop or a cable, never WhatsApp.
4. Run `python3 compose_screenshots.py play out/ shot1.png shot2.png …` (and `appstore` for iPhone files), or send the originals to Aux.

**Before upload, look at every image:**
- no real name, phone number or e-mail; demo accounts only;
- no `STAGING`, test, sample or "free today" test banner;
- no status bar, no notification prompt;
- no photo upload button and no "pay online" line;
- text not cut off.
