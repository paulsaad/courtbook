# MatchSlot 0.9.0 s12 — one integrated acceptance campaign (staging), with its fixture proposal

Main, 18 Dec; app rows to be completed by Aux on #517. Run after register steps 20–23 (s12 update on both phones,
photos on, push on). **Not repeated** (already accepted by Paul): club booking, matchmaking, sign-in methods, club
onboarding. They are touched only where coaching links to them (a lesson linked to a court booking).

Phones: Samsung A17 (Android) and iPhone 11 (iOS), both on the s12 update (Profile → About shows R12).
Website: `https://staging.matchslot.app`.

## Fixture proposal (nothing loaded or created yet; needs your GO)

No SQL fixture: everything coaching-related is created **through the app and the website**, because that is what is
being accepted. Only accounts are needed. They are isolated by name, on Paul's own mailbox (plus-addressing, as in
`TEST-ACCOUNTS.md` of #509), and removable through the normal account deletion.

| Account | Email | Role in the campaign | Phone |
|---|---|---|---|
| Admin | Paul's existing admin account | approves the coach | website |
| Coach | `paul+ms-coach@…` | applies, is approved, runs lessons | A17 |
| Client 1 | `paul+ms-client1@…` | linked client; individual and group lesson | iPhone 11 |
| Client 2 | `paul+ms-client2@…` | second group participant; chat | website (or a second iPhone session) |
| Outsider | `paul+ms-player@…` (exists in #509's plan) | permission boundaries | either phone |

Creation (AUTH-A2, Paul): Supabase staging → Authentication → Users → Add user → Create new user (email; a 16+
character password from your password manager; **Auto confirm user** ticked). Then one website sign-in each: 18+ and
the rules. The lesson's place uses the demo club `batroun` (no change to it).

Cleanup after acceptance: each test account → Profile → Delete my account. The coach's lessons and amounts stay
without names (0159/0160 retention); nothing else is touched.

## A. Coach registration and approval
| # | Who / where | Do | Expect |
|---|---|---|---|
| A1 | Coach, A17 | Profile → Coach application; sports, levels, town, description, price; WhatsApp optional; send | "sent" state; the admin mailbox gets "New coach application: …" |
| A2 | Admin, website `/admin/coach-applications` | open it → Request changes with a reason | coach gets the email "MatchSlot asked for a change to your coach application" and an in-app notice |
| A3 | Coach | edit, send again | admin sees revision 2 ("resubmitted") |
| A4 | Admin | Approve | email "You're listed as a coach on MatchSlot"; Coach workspace appears in the coach's Profile |
| A5 | Outsider | open `/admin/coach-applications` | refused ("Admins only.") |

## B. Discovery, workspace, lessons, money, chat
| # | Who / where | Do | Expect |
|---|---|---|---|
| B1 | Outsider, iPhone | Home → Find a coach; filter by the coach's sport and district | the coach is listed with photo (after C), price "From $…" |
| B2 | Outsider | open the coach's profile | lesson types and prices, qualifications, usual hours, days off (next 30 days), WhatsApp if shown |
| B3 | Coach, A17 | Workspace → add an offering (individual 60 min) and a group offering (capacity 4); a qualification; usual hours | all shown on the public profile (B2 refreshed) |
| B4 | Coach | Clients → add Client 1 (name, phone, a private note) → Get a code → Share | a 10-character code, valid 72 hours |
| B5 | Client 1, iPhone | My lessons → link with your coach → enter the code | linked; the coach's name shown; a wrong code 5× is refused even with the right one after (rate limit) |
| B6 | Coach | create an individual lesson for Client 1 tomorrow, at `batroun` | Client 1 gets "New lesson with …" (push in D); sees it with the coach and the price |
| B7 | Coach | create a group lesson; add Client 1 and Client 2 (Client 2 linked the same way) | both see it; capacity shown |
| B8 | Coach | create another lesson overlapping B7 | refused (a coach cannot be in two lessons at once) |
| B9 | Coach | change B7's time; then Client 1 opens it | the new time; Client 1 told "Your lesson changed: …" |
| B10 | Coach | record payments: Client 1 paid in full (cash), Client 2 half (transfer); mark attendance | Money: collected and still owed match exactly; the lesson shows both |
| B11 | Coach | cancel the individual lesson B6 | Client 1 told "Lesson cancelled: …"; money already recorded stays in the summary |
| B12 | Client 1 | My lessons → the group lesson → Message the coach | lesson chat opens; message sent |
| B13 | Client 2 (website `/messages`) | before opening | Messages shows the lesson chat with **1 unread**; the Bell does not count it; after opening: 0 |
| B14 | Client 2 | report Client 1's chat message | admin sees it in Reports; Hide → it disappears for everyone |

## C. Profile photos (after register §6 P4)
| # | Who / where | Do | Expect |
|---|---|---|---|
| C1 | Coach, A17 | Profile → tap the photo → choose → crop → save (use `pass-court.jpg` or a photo of yourself) | published at once; rules asked once before the first upload |
| C2 | Client 1, iPhone | the same | published |
| C3 | Outsider | coach list and profile | sees the **coach's** photo (listed coach) |
| C4 | Outsider | any screen with Client 1 | sees **initials**, not the photo |
| C5 | Coach and Client 1 | the group lesson and its chat | each sees the other's photo |
| C6 | Coach | replace the photo twice quickly | the latest wins everywhere after a refresh |
| C7 | Coach | remove the photo | initials everywhere |
| C8 | Client 1 blocks Client 2 (Help → Report player / block) | Client 2 opens the lesson | Client 1's photo hidden from Client 2 |
| C9 | anyone | upload `refuse-gif.gif` (website) | refused; nothing published |

## D. Push, taps and badges (after register §5.6)
Aux's 14-row session goes here verbatim (#517). Minimum Main expects:
| # | Event | Expect on the phone (app closed) |
|---|---|---|
| D1 | Client 2 writes in the lesson chat | Client 1's iPhone: "You have a new message."; tap → the lesson chat |
| D2 | Coach changes the group lesson | both clients: "You have a lesson update."; tap → the lesson |
| D3 | a booking change at `batroun` for the coach (staff) | "You have a booking update." |
| D4 | open the chat, read | icon badge = the app's own count (Messages + notices) on both platforms |
| D5 | Profile → Notifications → Lessons off | D2 again → no push for lessons; messages still arrive |

## E. Permission boundaries and account switching
| # | Do | Expect |
|---|---|---|
| E1 | Outsider opens a lesson's address (`/lessons/<id>`) | not found / no access; no chat |
| E2 | Client 1 tries the coach workspace address | refused |
| E3 | Coach blocked by admin (admin coach page → Block) | future lessons cancelled, clients told; the coach is no longer listed; Unblock restores the listing, not the lessons |
| E4 | On the A17: sign out the coach, sign in Client 2 | the coach's pushes stop on this phone; Client 2's arrive (one account per phone) |
| E5 | Sign back in as the coach | workspace and lessons intact; pushes return |
| E6 | Client 2 deletes the account | the coach sees "Former client" in the records; amounts kept |
