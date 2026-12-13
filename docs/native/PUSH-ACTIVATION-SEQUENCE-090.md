# Push notifications and icon badges for the 0.9.0 pilot: exact sequence (Aux, 13 Dec; nothing activated)

Paul, 13 Dec: icon badges are a pilot requirement, and the explanation card is accepted subject to a wording review.
Badges need push: the number on the icon comes from the server with each notification and each sync. This document
puts in order what is already prepared in `PUSH-QUALIFICATION-090.md` (credentials §2, rows PQ-1 to PQ-23) and
`BADGE-ACTIVATION-090.md`. It also adds PQ-24 and the explanation card.

## 1. Wording of the explanation card (for Paul's review)

The card appears once, under the confirmation, after a booking is made or a game is joined. It appears only if push is
on in that build and the phone has not been asked yet:

> **Know when something changes**
> Get a notification, and a number on the MatchSlot icon, when a booking changes, someone wants to join your game, or you
> get a message.
> [Turn on notifications] [Not now]

- "Turn on notifications" opens the phone's own permission question. "Not now" hides the card for good on this phone.
- Profile → Notifications says the same sentence and explains how to turn notifications on later in the phone's settings.
- The wording is one sentence and promises only what is sent. No marketing notifications exist, so none are mentioned.
- Points for Paul: "a number on the MatchSlot icon" is accurate on iPhone. On the Samsung A17 the number shows only while
  notifications sit in the tray (One UI behaviour, PQ-15). The alternative wording "a badge on the app icon" is vaguer.
  Aux recommends keeping the current text.

## 2. Sequence (each numbered step needs Paul's separate authorization; none is done)

| # | Step | Who | Needs a build? |
|---|---|---|---|
| 1 | Paul picks the Android notification icon (A, B or C; C recommended, not chosen) | Paul | — |
| 2 | Paul approves the card wording (§1), or gives a change | Paul | no (JS) |
| 3 | Read-only credential check (screenshots): APNs key and Ad hoc profile with Push; FCM V1 key; Firebase file in **development**; `EXPO_PUBLIC_PUSH` absent | Paul | — |
| 4 | Any missing credential: add it in expo.dev / Firebase. A separate authorization, no key files sent to Claude | Paul | — |
| 5 | PR: icon copied to `mobile/assets/notification-icon.png`; `release/requirements.json` `approvedFeatures.push = true` (without it the build and update guards refuse any build carrying the switch) | Aux, reviewed by Main | — |
| 6 | Server on staging: 0124/0135 present (already); push sender configured; `push_delivery` **on for staging only** | Main | — |
| 7 | `EXPO_PUBLIC_PUSH=1` in the EAS **development** environment only | Paul | — |
| 8 | Staging builds as `BUILD-PROCEDURE-090.md`: the switch and the icon are build-time, so a native build is required. **Fold this into the 0.9.0 build** (A8 and A9 in `FINAL-SEQUENCE-090.md`), not a separate one | Aux runs, Paul authorizes | **yes** |
| 9 | Device session 11 (rows below) | Paul | — |
| 10 | Pilot decision: push and badges on for the pilot clubs' players (production comes later, with the live path) | Paul | — |

Rollback at any time: Main turns `push_delivery` off. Notifications and syncs stop at once, and Bell and Messages inside
the app keep working. Then remove `EXPO_PUBLIC_PUSH` for the next build.

**Ordering consequence.** If push is to be in the pilot, steps 1–7 must be done **before** the 0.9.0 freeze and build.
Otherwise a second native build is needed later.

## 3. Paul's test list, mapped to rows (A17 = Alpha, iPhone 11 = Bravo)

| Paul's case | Row(s) | Automated already |
|---|---|---|
| iOS numeric badge | PQ-5, PQ-20, PQ-21 | tray badge tests |
| Samsung launcher | PQ-15 (record One UI's behaviour), PQ-3, PQ-4 | — (native) |
| Read sync across devices | PQ-7, PQ-16, PQ-22 | pushTray, sync tests |
| Account switch | PQ-10 | pushRegisterNow §19, lifecycle sequences |
| Logout | PQ-9 | beforeSignOut / forget tests |
| Stale and out-of-order updates | PQ-22 | tray serialization (R-5.1, R-5.1b) |
| Permission refused | PQ-12, PQ-13 | registerNow "permission turned off" |
| Permission granted later | **PQ-24 (new)**, PQ-23 | **pushRegisterNow PQ-24 (new, 11/11)** |

**PQ-24 (new).**
- Setup: a fresh install on the iPhone, refusing at the permission question.
- Action: iPhone Settings → MatchSlot Staging → Notifications on, then back to the app; Bravo then sends a message.
- Expected:
  - the phone binds without reinstalling (on return to the app);
  - the banner arrives and the badge shows the right number.
- Pass required: yes.

## 4. What stays off

No notification is sent by any step before 6. No real users receive push in 0.9.0 without step 10. Nothing in this
document has been done.
