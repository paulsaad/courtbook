# Google Play store assets (0.9.0)

Prepared by Aux, 16 Dec. **Nothing has been uploaded.** Uploading needs Paul's authorisation.

## Ready now (from the approved brand files)

| File | Size | Source |
|---|---|---|
| `MatchSlot_Play_Icon_512.png` | 512 × 512, 32-bit PNG | `03_Google_Play/MatchSlot_Google_Play_Visual.png`, scaled down only |
| `MatchSlot_Play_Feature_1024x500.png` | 1024 × 500 | `06_Website/MatchSlot_Website_A.png` (emblem + wordmark + FIND • BOOK • PLAY), centred on the same brand green |

## Phone screenshots: 6–8 genuine captures, 1080 × 1920

These cannot be made in Aux's workspace, which has no emulator or phone. Making them up would break Play's rules and would not be genuine. Take them on the A17 or an iPhone, from the **staging** app, using the demo accounts. Then run:

```
python3 compose_screenshots.py out/ capture1.png capture2.png ...
```

The script only removes the status bar and fits each capture to 1080 × 1920. It never draws on the app.

| # | Who | Screen | How to get there |
|---|---|---|---|
| 1 | Player | Home: clubs nearby with the map | Open the app as the demo player |
| 2 | Player | A club's page: courts, prices, facilities | Tap a club |
| 3 | Player | Choosing a time: the day's free slots | "Book a court" on the club page |
| 4 | Player | The booking ticket | After booking |
| 5 | Player | Open games: find players at your level | Games tab |
| 6 | Club owner | Club mode overview: today's bookings | Profile → Club workspace, as the demo owner |
| 7 | Club owner | Courts / Prices from the phone | Club settings → Manage the club |
| 8 | Club owner | Register your club | First launch → Club Owner, or Profile → Register a club |

Before uploading, check every image:
- It shows no real person's name, phone number or e-mail. Only the demo accounts may appear.
- It has no "staging", test or sample banner.
- It has no status bar.
- It shows no notification prompt (push is off in 0.9.0).
