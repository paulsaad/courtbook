# Pilot support: common phone issues (0.9.0)

Who acts: **U** user · **C** club (owner/manager) · **A** MatchSlot administration · **D** developers. Never ask anyone to
repeat a booking or a payment to "test" it: ask them to refresh and check first.

| Issue | First check (U) | Club (C) | Administration (A) | Developers (D) |
|---|---|---|---|---|
| Cannot sign in | right phone/email; mobile data on; the latest app version (Profile, bottom) | — | the account exists, is not suspended or closing | auth logs for that time |
| Cannot find a club | sport and area filters; search by name; List instead of Map | the club is published | the club is approved and published, not retired | `club_discovery` for that club |
| Court shows "Not free" | it is booked or closed (players are not told which) | Calendar: a booking or a closure there? Reopen if it should be open | — | — |
| Reservation said "couldn't confirm yet" | wait; open My bookings: it shows booked once, or nothing | — | look the booking up by player and time | request id in the app's log |
| Booking not visible elsewhere | pull down to refresh (lists refresh every minute) | staff calendar updates every few seconds | — | if still missing after refresh: the booking id |
| Cannot open club mode | Profile shows "Club workspace" only for staff | the owner checks the person is in the team | the person's role at that club | `my_clubs` for the account |
| Staff permissions changed | the app says "no longer has access" and returns to the player app | the owner checks the role | — | — |
| Cannot reopen a court | the closure may already be gone: refresh | any staff of the club can reopen; a weekly closure: reopen one date, or a manager ends the series | — | — |
| Map does not load | switch to List; check data connection; the map works without location | — | — | the tile service status (OpenFreeMap) |
| Notification not received | notifications are off in 0.9.0 staging unless activated; the bell inside the app still counts | — | push delivery switch and sender monitor | the device registration |
| Profile photo not available | expected: "Profile photos are not available yet." | — | — | — |
| Payment recorded wrongly | do not record again | void your own within 24 h with a reason; otherwise the owner on the website | — | the booking's money history |
| Arabic names look wrong | the app stays English, left to right; Arabic text reads right to left inside its own box | — | correct the name in the account | screenshot + phone language |
| Keyboard covers a box | scroll; rotate back to portrait | — | — | screenshot, phone model, text size |
