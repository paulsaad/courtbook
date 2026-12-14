# MatchSlot 0.8.0 candidate 8: physical-device acceptance campaign (Aux, 9 Dec)

> **13 Dec: the 0.8.0 fixture accounts and clubs no longer exist.** They were removed by Staging database runs
> #355, #356, #358 and #359: 5 accounts, 2 clubs, 16 bookings and 8 games. Do not sign in to any of them. Any step
> below that needs a fixture account is historical. The current 0.8.0 status is in `DEVICE-ACCEPTANCE-REGISTER-080-12-DEC.md` (§ 13 Dec status).


**Devices:** Galaxy A17 (**A17**) and iPhone 11 (**iP**). **Tester:** Paul.

This document replaces `DEVICE-SESSIONS-CORE-080.md` for candidate 8. The rows are the same, and the accounts are now
the fixture email accounts. Fixture states come from `mobile/e2e/device-states` `dfx-080-c8.2` (#392), loaded by Main's
#378 workflow.

**What only a phone can prove:** installation, the real network, the real keyboard, the screen reader, app switching and two
devices acting at once. Everything else is proven automatically and is **not** repeated here (§8).

**Evidence:**
- one screenshot, or a recording of 10 seconds or less, per row, named `<row>-A17` or `<row>-iP`, in one shared folder;
- after each stage, Main reads the "Database" column with a read-only query.

**Stop at once** if any of these appears, send the evidence and wait:
- two bookings from one tap;
- an amount you were not shown;
- anything belonging to another account;
- a Pay button;
- a notification-permission question;
- the "connection blocked" screen;
- a crash.

## The 13 steps, each a separate authorization (nothing here is authorized yet)

| # | Step | Who | Done when |
|---|---|---|---|
| 1 | Final database verification (smoke and cancellation in the 11:00–19:00 Beirut window) | Paul, then Main | Main's postcheck green |
| 2 | G4: EAS **development** environment screenshot (`BUILD-READINESS-C8-9-DEC.md` §4) | Paul | screenshot received; `EXPO_PUBLIC_PUSH` / `EXPO_PUBLIC_FEE_PAYMENTS` absent |
| 3 | Build authorization | Paul | written "I authorize the staging builds of candidate 8" |
| 4 | Android and iOS staging builds (§6 and §7 of the readiness doc) | Aux | Q1–Q6 pass |
| 5 | Installation (Stage 2) | Paul | About shows 0.8.0 / 0.8.0 / staging / Built-in on both phones |
| 6 | Basic checks B1–B7, doors **open** (Stage 3) | Paul | all seven pass |
| 7 | S1 authorization | Paul | the phrase `close the legacy booking doors on staging` |
| 8 | Legacy booking closure (Stage 4) | Main runs; Paul checks | S1 rows pass |
| 9 | Fixture load authorization | Paul | `load device fixtures on staging`, evidence `2df7be08…` (or the commit Main and I finally agree) |
| 10 | Full acceptance (Stage 5) | Paul | every "blocks" row passes |
| 11 | Fixture account retirement | Main runs after Paul's phrase | `retired: 5 … remove possible from <time> UTC` |
| 12 | Token expiry wait, at least 65 minutes | — | the time printed by step 11 has passed |
| 13 | Fixture removal | Main runs after Paul's phrase | `remove: done`; every real row unchanged |

## Stage 1: before installation (checklist only)
- [ ] Step 1 green.
- [ ] Step 2 screenshot received.
- [ ] Manifest verified on a clean checkout: `PASS this is the reviewed candidate 56c55b2fbfa8 for staging`.
- [ ] Step 3 authorization.
- [ ] Both EAS build pages show commit `56c55b2f`, profile staging, version 0.8.0, runtime 0.8.0.

## Stage 2: install candidate 8
Follow `BUILD-READINESS-C8-9-DEC.md` §8 exactly. Install **over** the 0.7.0 staging app, without uninstalling it first.

On each phone, Profile → About this app must show: Version **0.8.0** (build N), Runtime **0.8.0**, Channel **staging**,
Code **Built-in**.

## Stage 3: basic checks, legacy doors OPEN

Use your own tester account `paul.tester@courtbook.test` and the ordinary demo club. No fixture accounts are used yet.
Do it on the **A17**, then repeat B1–B2 on the **iP**.

| Row | Do | Expected | Stop if |
|---|---|---|---|
| B1 | Open the app, sign in as `paul.tester@courtbook.test` | Home opens; About shows 0.8.0 | an older version, or "connection blocked" |
| B2 | Use the app for a minute | no notification question; no Pay button anywhere | either appears |
| B3 | Courts → the demo club | Its free courts are listed, and the same times as on the website's club page | different times |
| B4 | Tap a free time → Reserve | The panel shows the date, start–end, court and "$X, pay at the club"; then "Booked" | an amount you were not shown; two bookings |
| B5 | Bookings; then the website → staff calendar | The booking appears once in both | missing or twice |
| B6 | Open the booking → Cancel → confirm | "Cancelled"; the time is free on Courts again | still booked |
| B7 | Book again → Find players → post a game; open the club's games and the game chat; then cancel the game | The game appears under the club and has a chat; after cancelling it is gone from Find a game | the game stays listed |

## Stage 4: S1 legacy booking closure (only after step 7)

Main closes the doors. Then:

| Row | Device | Do | Expected |
|---|---|---|---|
| L1 | A17 (candidate 8) | Book a free time at the demo club | Booked as in B4 |
| L2 | iP, website in Safari | Book a free time | Booked |
| L3 | any phone that still has the 0.7.0 app (if one is kept) | Try to book | "Update required"; nothing is booked |
| L4 | A17 | Open the booking made in B4 or L1 → Cancel | Cancels |

Clean up: cancel the L1 and L2 bookings.

## Stage 5: full acceptance with the fixtures (only after step 9)

**Accounts.** The password is Paul's `STAGING_DEVICE_PASSWORD`; it is not written anywhere here.

| Account | Device | Role |
|---|---|---|
| `device.alpha@courtbook.test` | **A17** | main tester |
| `device.bravo@courtbook.test` | **iP** | main tester |
| `device.charlie@courtbook.test` | A17, in session 3 only | account switching |
| `device.staff@courtbook.test` | the website on a laptop | staff of both Device clubs |

**Clubs.**
- **Device Desk Club:** pay at the club, open all day, $30 per hour, courts "Device Court 1", "Device Court 2" and "Device Tennis".
- **Device Fee Club:** fee online. It is used for the "payments disabled" check only.

**Timing.** Fixture times are relative to the load, so start within 30 minutes of "load: done". Total about 100 minutes.

"Blocks" means release-blocking: stop that session, send the evidence, then go on to the next session.

### Session 1: booking and pricing
| Row | A17 (Alpha) | iP (Bravo) | Expected | Database | Blocks |
|---|---|---|---|---|---|
| 1.1 | Courts → Device Desk Club → a free time → Reserve | — | "$30, pay at the club" → Booked | 1 new confirmed booking at $30 | yes |
| 1.2 | Tap Reserve twice quickly on another free time | — | Booked once | 1 booking, not 2 | yes |
| 1.3 | Open a free time and keep the panel open | — | — | — | — |
| 1.4 | — | (Staff, on the laptop: change the Device Desk Club price to $35) | — | — | — |
| 1.5 | Tap Reserve on the open panel | — | "The price has changed", showing $35; nothing booked until you Accept; then Booked at $35 | 1 booking at $35 | yes |
| 1.6 | Device Fee Club → a free time | — | No Pay button; nothing is booked from the app. **Wording (corrected 12 Dec, WS4):** "Online payment for this club isn't available at the moment. Book at the club's desk or contact the club." The button reads "Online payment not available" and is disabled. Builds before the wording fix still say "Reserve on the website", which is wrong because online payment is off there too | no booking | yes |

### Session 2: two devices, one court (concurrent booking)
| Row | A17 (Alpha) | iP (Bravo) | Expected | Database | Blocks |
|---|---|---|---|---|---|
| 2.1 | Device Desk Club → **tomorrow 12:00, Device Court 2** → stop at the Reserve button | Same club, same time, same court → stop at Reserve | — | — | — |
| 2.2 | Count "3, 2, 1" aloud, then both tap Reserve | | One phone says Booked; the other says the time was just taken and offers other times | exactly 1 booking for that court and time | yes |
| 2.3 | Pull to refresh Courts | Pull to refresh Courts | 12:00 on Court 2 is no longer free on either phone | — | yes |

### Session 3: account isolation and switching
| Row | A17 | iP | Expected | Blocks |
|---|---|---|---|---|
| 3.1 | While Courts and Bookings are still loading, sign out Alpha and sign in Charlie | — | Only Charlie's one booking is shown; nothing of Alpha's, not even for a moment | yes |
| 3.2 | Open Messages and the Bell | — | Charlie's own items only | yes |
| 3.3 | Sign out Charlie, sign in Alpha | — | Alpha's bookings, games and chats are back; nothing of Charlie's | yes |

### Session 4: cancellation rules
| Row | A17 (Alpha) | Expected | Database | Blocks |
|---|---|---|---|---|
| 4.1 | Bookings → the booking 3 days ahead at 20:00 → Cancel | You are asked first, then "Cancelled"; the time is free again | `cancelled` | yes |
| 4.2 | The booking starting in about 2 hours | **Corrected 12 Dec (WS3):** "Cancel booking" is offered (cancellation is allowed until the start). The text says "Less than 6 h before start" and gives the club's refund rule (pay-at-club: "Please tell the club", with a Call club button). After confirming: cancelled under that rule. (Before 12 Dec this row wrongly expected "No Cancel button".) | `cancelled`, late | no (note it) |
| 4.3 | Bell → "cancelled by the club" | The notice opens **that** booking, showing "cancelled by the club" | — | yes |
| 4.4 | — (Staff on the laptop cancels Alpha's booking from 1.1) | Within a minute, without restarting, the booking shows cancelled and a Bell notice arrives | — | yes |

### Session 5: notifications and messages (Bell and Messages are counted separately)
| Row | A17 (Alpha) | iP (Bravo) | Expected | Blocks |
|---|---|---|---|---|
| 5.1 | — | Open the app on Home | Bell shows unread notices (booking confirmed, club cancellation, join accepted); Messages shows the unread chats separately | yes |
| 5.2 | — | Bell → open each notice | Each opens its own booking or game; the Bell count falls by one each time; Messages unchanged | yes |
| 5.3 | Open the "Device notice game" chat | Stay on **Home** (not in that chat) | — | — |
| 5.4 | Send "test 5.4" | — | Within a few seconds Messages on the iP goes up by 1, and the Bell does not change | yes |
| 5.5 | Send "test 5.5" | Open the **other** chat ("Device chat game") | That chat does not become unread; the "Device notice game" stays unread | yes |
| 5.6 | — | Now open "Device notice game" | "test 5.4/5.5" visible; Messages count falls; the Bell is unchanged | yes |
| 5.7 | Send "test 5.7" | Press Home to put the app in the background for 20 s, then return | The message arrives and is unread until the chat is opened; no "offline" banner while switching | yes |

### Session 6: matchmaking
| Row | A17 (Alpha) | iP (Bravo) | Expected | Database | Blocks |
|---|---|---|---|---|---|
| 6.1 | Bookings → the booking 3 days ahead at 10:00 → Find players → post, 1 more player, approval | Find a game → the new game → Request to join | Alpha sees Bravo's request | Bravo `pending` | yes |
| 6.2 | Accept Bravo | Pull to refresh | Bravo sees "Accepted" and the game chat | `accepted` | yes |
| 6.3 | Join requests: "Device approval game" → decline Charlie | — | Charlie is removed from the list | Charlie gone | no |
| 6.4 | — | Find a game | "Device full game" shows **Full** (cannot join); "Device private game" is **not listed** | — | yes |
| 6.5 | "Device last place" → stop at Join | Same game → stop at Join | — | — | — |
| 6.6 | "3, 2, 1": both tap Join | | One phone is in; the other sees "just filled up" | exactly 1 accepted | yes |
| 6.7 | Bookings → the booking under "Device linked game" → Cancel | Open "Device linked game" | Bravo cannot request to join (joining is paused) | no new request | yes |

### Session 7: chat on a real keyboard and network
| Row | A17 | iP | Expected | Blocks |
|---|---|---|---|---|
| 7.1 | "Device chat game" (24 messages): scroll to the top | same | Older messages load; no jump | no |
| 7.2 | Tap the text box | Tap the text box | The newest message and the text box stay above the keyboard | no (note it) |
| 7.3 | Airplane mode → type and Send "offline 7.3" → airplane off | — | Sent **once** after reconnecting; never twice | yes |

### Session 8: offline and recovery
| Row | A17 (Alpha) | iP | Expected | Database | Blocks |
|---|---|---|---|---|---|
| 8.1 | Reserve a free time → **at once** airplane mode → wait 10 s → airplane off | Alpha signed in on the iP too: Bookings → pull | Both end with **one** booking. The A17 may say "couldn't confirm", then shows it. Never "nothing was booked" while it exists | 1 booking | yes |
| 8.2 | Reserve → airplane mode → **force-close** the app → airplane off → reopen | — | The booking is found and shown once | 1 booking | yes |
| 8.3 | Move between Wi-Fi and mobile data; switch apps several times | — | No "offline" banner while the connection works | — | no |

### Session 9: profile and account security
| Row | Device | Do | Expected | Blocks |
|---|---|---|---|---|
| 9.1 | A17 (Alpha) | Profile → edit the name to "Device Alpha 2" → save | Saved; the iP (Bravo) sees the new name in the game chat after a refresh | no |
| 9.2 | A17 | Profile → photo | A message that photo uploads are paused; nothing is uploaded | yes |
| 9.3 | iP (Bravo) | Open a link to Alpha's booking or a private game Bravo is not in (Main gives it as a `matchslot-staging://` link) | "Not available"; nothing of Alpha's is shown | yes |
| 9.4 | both | Sign out | Signed out; Bookings and Messages are empty until you sign in again | yes |

### Session 10: push and payments are disabled
| Row | Device | Expected | Blocks |
|---|---|---|---|
| 10.1 | A17 → Settings → Apps → MatchSlot Staging → Notifications | Not allowed, never asked | yes |
| 10.2 | iP → Settings → MatchSlot Staging | No "Notifications" entry | yes |
| 10.3 | both → Profile | No "Notifications" row; the Bell and Messages work (Session 5) | no |
| 10.4 | (Main) | No `push_devices` row for any fixture account | yes |

### Session 11: usability (not release-blocking; note it)
| Row | Do | Expected |
|---|---|---|
| 11.1 | TalkBack (A17), VoiceOver (iP): Home, Courts, the club panel, the price dialog, a game, a chat | Every control is named; the reading order follows the screen |
| 11.2 | Largest system font: Courts and a club page | Nothing is cut off; Reserve is visible |
| 11.3 | Mobile data at 3G or a weak spot: Courts, a club, Bookings | "Checked … ago" or "Couldn't refresh"; never a blank list with no message |

## Stage 6: cleanup (steps 11–13)
1. On both phones: sign out of every fixture account. Sign back in with your own tester account if you want.
2. Tell Main "sitting finished". Main runs **retire** after your phrase `retire device fixture accounts on staging`. It
   prints the earliest removal time.
3. Wait until that time, at least 65 minutes. Fixture sessions are already ended. Do not sign in to a fixture account
   again; it is refused, because the accounts are banned.
4. Main runs **remove** after your phrase `remove device fixtures on staging`. Expected: `remove: done`, no fixture row,
   every real row unchanged.
5. The apps stay installed. Candidate 8 remains on both phones for the observation week.

## 8. Not repeated on phones (proven automatically)

| Area | Automatic evidence |
|---|---|
| Price acceptance, tampered quotes, ownership, amounts | server authority SA-1–SA-7 |
| Payment recovery | R1–R10 and the two-phone payment races R3–R7. In-app payment is OFF; only 1.6 checks it on the phone |
| Overlap and double booking | the overlap control is caught; stress at 3 seeds, about 8,000 invariant checks each |
| Push off | on the server PO-a–PO-e; in the app `pushOff` (17 tests) |
| Release bundle | test tools excluded; release bundle scan (readiness §3) |
| Fixture lifecycle | identity, isolation, retire and wait, remove: Main's rehearsal with these files, 75/75 |
