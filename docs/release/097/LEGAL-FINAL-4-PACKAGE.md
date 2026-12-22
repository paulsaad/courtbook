# MatchSlot legal pages: FINAL CANDIDATE (Main, 22 Dec 2026 night). NOT PUBLISHED

**One candidate:** `prep/094-legal-final-4`, commit **`b942f9cd`**. It supersedes `bb38d563` and `5922dd78`, which are its parents; there is no other candidate.

**Status:** preparation only. Publishing needs Paul's explicit **GO AUTH-LEGAL-WEB**.

## 1. Changes since the reviewed version

The independent reviewer conditionally accepted `b4f49d2c`.

| Commit | Change |
|---|---|
| `bb38d563` | the reviewer's narrow corrections: legal bases; all rights (restriction, objection, portability, withdrawing consent, complaints); a transfers section; no unsupported accounting-retention claim; the Rule 4 exception for coach and club features; "designed to prevent" booking wording; the closed-test notice; walk-in and coach-client responsibilities; backups |
| `5922dd78` | Supabase, as Paul verified (DPA v2.1, 7 Dec 2026): the database **and its backups** stay in Frankfurt. Technical records (logs, usage data, support records) may be processed in the US and Singapore, including by Supabase's own providers. The SCCs are part of Supabase's DPA |
| `b942f9cd` | Sentry, as Paul verified (21 Dec): reports are kept in the EU; IP addresses are not stored; automatic removal of personal details is on. Sentry is a US company and may process reports from outside the EU under its DPA (DPF + SCCs). Nothing is said about earlier stored addresses, and EU storage is not presented as excluding all processing outside the EU |

## 2. Material statements checked against the code (22 Dec)

| Statement | Matches what is deployed? |
|---|---|
| Free; no MatchSlot fee or payment in the app; the court is paid at the club's desk | yes. Online payments are off (M12 dormant) |
| Lessons are paid between player and coach; MatchSlot keeps only what the coach records | yes (0159) |
| Bookings: the club's rules (hours, horizon, cancel cutoff) | yes |
| Deletion: what is deleted, cancelled, kept without a name ("Former player", "Former member"); 30-day aim; backups | yes (0079/0086, 0151, 0160) |
| Photos: automatic screening, no person reviews it first, 256×256 copy kept, 10 uploads an hour | yes (0117 and later) |
| Chat, report, block; reports reviewed by hand; no promised response time | yes |
| Administrators "see what is needed to run the service" | yes, a general statement. **The new phone-number restriction (0164) is NOT described: it is only in the next staging candidate.** Proposed wording for after deployment: "An administrator sees a player's full phone number only for a specific case, and each view is recorded." |
| Retention: "we have not yet set a period" where none exists; 400-day notes; 180-day report text | yes. **No retention job is promised** (none is deployed) |
| Notifications: Expo, Apple and Google carry them | yes (staging push on; the closed-test app has no push) |
| Transfers: Supabase, Sentry, Vercel/Resend/Expo, Google, Apple, OpenFreeMap | yes, per the provider compliance register v2 |
| Rights, complaints, controller (Paul Saad, e-mail) | yes |
| Closed test: fictional "(test)" clubs and coaches; simulation; real personal data | yes (ct-094) |
| Player requests for coach lessons (0163) | **not described**: not deployed. The dev website has its own privacy text DI-3 for later |

## 3. Tests on `b942f9cd`

| Test | Result |
|---|---|
| Legal and page tests (`legal.test`, `legal-release-gate`, privacy/terms/delete-account/support) | **44/44** |
| Store gate unit tests (`check-legal-pages.nodetest.mjs`) | **9/9** |
| Legal-only site (`supabase/tests/legal_site/run.sh`, built as Vercel builds it, no database keys) | **9 PASS, 0 FAIL** |

The legal-site run includes:
- W4: no database address, project id or key in the build;
- W8: Chrome at 320, 390, 768 and 1280 px: no sideways scroll, one h1, lang, named links.

## 4. Legal decisions still open (none blocks publication, on Paul's earlier decisions)
- **D2 / L1: DECIDED by Paul (22 Dec): MatchSlot operates under Paul's personal name for the initial launch.** The pages say "MatchSlot is run by Paul Saad personally", give the contact e-mail and publish no residential address. This is exactly `b942f9cd`'s text, so no change is needed. Paul stopped the company-formation and developer-account investigations the same day. **Open for counsel before the public launch:** whether a postal address must be given and in which form (for example, a service address), and the country whose law applies. No country of establishment is assumed in the text.
- **Publication date:** `LEGAL_UPDATED` is changed to the publication day in the GO commit.
- **Arabic:** the legal pages stay English. A binding Arabic version needs owner and counsel review (L9).

## 5. Publication, on GO AUTH-LEGAL-WEB (legal publication preparation resumed 22 Dec; nothing is published without the GO)
1. **Main:**
   - on `b942f9cd`, set `LEGAL_UPDATED` to the day, in one commit;
   - CI green; `legal_site/run.sh` PASS;
   - fast-forward that commit into `legal-web` (today `1223403a`, draft). Only the Vercel project `matchslot-legal` builds `legal-web`.
2. **Paul:** Vercel → `matchslot-legal` → Settings → Build and Deployment → Build Command → switch **Override off**. Then Deployments → the new `legal-web` deployment shows **Ready**.
3. **Main, external verification:** see the checklist below.
4. **Main:** post on #517 so Aux can start the free checks-only runs.

**Isolation:** `matchslot-legal` has no database variable. W4 proves the build contains no database address or key, and every non-legal path answers 307 to `/support` (W2, W3).

## 6. External verification checklist (after the deployment is Ready)
- [ ] `https://matchslot.app/privacy`, `/terms`, `/delete-account`, `/support`: 200 over HTTPS
- [ ] `https://www.matchslot.app/...` → 308 to the apex
- [ ] each page shows "Last updated: <publication day>" and no "draft" notice
- [ ] `/robots.txt` allows them; no `noindex` on the four pages
- [ ] any other path (for example `/login`, `/api/health`) → 307 to `/support`
- [ ] the page source contains no `supabase.co` address and no key
- [ ] `node mobile/scripts/check-legal-pages.mjs --mode fail` against `https://matchslot.app`: passes
- [ ] the text matches §7 of this file word for word (compare the rendered pages)

## 7. First deployment: rollback and containment
- **Wrong text or a broken page:** Vercel → `matchslot-legal` → Deployments → the previous deployment → ⋯ → **Promote to Production** (instant, Paul). Then Main reverts `legal-web` to the previous commit, so the next build does not bring it back.
- **Wrong content of any kind:** the store builds are not started until the checklist passes, so nothing depends on the pages yet. The draft pages can stay up meanwhile.
- **Database exposure suspected:** impossible by construction (W4). If doubted anyway: Vercel → `matchslot-legal` → Settings → Domains → remove `matchslot.app` (the site goes offline). Report on #517.
- **Undo the whole project:** delete `matchslot-legal`. It holds no data and no secret.

## 8. Exact final text (rendered from `b942f9cd`, legal-only build; the date line shows the candidate's 21 December, replaced by the publication day at GO)


---

<!-- PAGE /privacy -->

Loading…‹ MatchSlot

# Privacy policy

Last updated: 21 December 2026

This explains what MatchSlot collects when you use the website or the MatchSlot app on iPhone or Android, why, who can see it, how long it is kept, and what you can do about it. MatchSlot is run by Paul Saad personally, who is responsible for your information (the “controller”). You can reach us at matchslot.contact@gmail.com.

## What we collect and why

### Your account
- Email address, to sign you in. You sign in with a code we email you, with Google, or with Apple on iPhone. If you use Google or Apple, our sign-in service keeps the details they send for that sign-in, such as your email address and, from Google, your name. We never receive a password from you.
- Your name, so a club knows who booked and the players in your games know who you are.
- Phone number: the app asks for it before your first court booking, so the club can reach you about it. The club you book with can see it.
- Your sports and playing level, which you choose yourself, to match you with suitable games.
- Your profile photo, only if you add one. Before a new photo is published, a reduced copy (at most 640 × 640 pixels) is checked automatically for inappropriate content by Google Cloud Vision (see “Who can see what”); no person reviews it first. A photo that passes is published at once: our server keeps a new small copy (256 × 256 pixels) and discards the file you chose, with its location and other details. A photo that does not pass, or that cannot be checked at that moment, is not stored. We also keep when you accepted the photo rules, and the times of your uploads for one day, to limit uploads to 10 an hour. You can change or remove your photo at any time. If you think a photo was refused by mistake, write to us at matchslot.contact@gmail.com.
- Your answer to “Are you 18 or over?”, with when and where you gave it (app or website). We keep nothing else about your age.
- When you accepted the community rules, and your choice about game alerts by email (we do not send these emails at present).
- Where you play and your favourite clubs, if you save them: up to 10 areas, the area you last browsed, and up to 50 favourite clubs, kept on your account so they appear on every device you sign in on. You can change or remove them at any time, and they are deleted with your account.

### Bookings and payments
- For each booking: the club, court, date and time, price, how it was made, and whether it was kept, cancelled or missed.
- Notes a club's staff write about a booking (for example “paid half by phone”). Only that club's staff see them, never the player. Their text is erased 400 days after the booking ends, and at once if the player deletes their account.
- MatchSlot is free: there is no MatchSlot fee, subscription or payment in the app. You pay the club at its desk, and nothing is paid through MatchSlot. When the club records your payment at the desk, MatchSlot keeps the amount and its status with the booking, for the club's accounts. MatchSlot never receives card details.

### Games and chat
- Games you post or join: the club, time, level range, your note, join requests and who took part.
- Messages you send in a game’s chat. A message you delete is removed for everyone; if someone had already reported it, the report keeps its copy until that copy is cleared (see “How long we keep it”). You can also remove a finished game from your own list.

### Safety and support
- Players you block.
- Reports you make about a message, a game, a player, a coach or a club, with a copy of what was reported, and the problems and suggestions you send us from the app.
- What our moderators decide about a report and any note they add, and any suspension of an account.
- Your account deletion request, if you make one: when and how you asked, and its progress.

### Coaches and club staff
- If you are a coach: your coach profile, including the price, description and WhatsApp number you choose to show to signed-in players.
- If you apply to be listed as an independent coach: your application (sports, levels, town, description, price, and a WhatsApp number if you add one) and its history: when it was sent, changed and decided, by whom, and the reason given. Before you can send it, we check that your email address is verified and that you answered that you are 18 or over. We email a short notice to MatchSlot’s administrator when you send it, and email you the decision and any reason.
- If you are a listed coach: what you add to your coach profile (your lesson offers and prices, qualifications, your own working hours and days off), and your client list: each client’s name, and the phone number and notes you choose to write. A client can link their MatchSlot account to your list with a one-time code you give them; we keep only a scrambled form of the code, and it expires after 72 hours.
- Lessons: the sport, time and place (a club, or a place the coach describes), a court booking linked to it, who takes part, the price agreed, what the coach records as paid (the amount, and cash, transfer or other), and attendance. Lessons are paid between player and coach, not through MatchSlot; MatchSlot only keeps what the coach records.
- Messages sent in a lesson’s chat.
- If you work at a club: your staff role, the bookings, blocks and changes you make, and the photos you upload for the club.

### If you register a club
- Your application: the club’s name, country, sports, description, address, map point, phone, email, website or social page, your name, phone, your role at the club, how you chose to show that you represent it (for example a code posted on the club’s official page, the page where you posted it, or a note).
- Its history: when it was saved, sent, changed and decided, by whom, and the reason given for a decision. This is how we check that a club is run by the people who register it.
- When you send an application, we email a short notice to MatchSlot’s administrator with the club’s name, its town and your name. The decision is taken only on our signed-in admin page, and we email you the decision and any reason.

### Information clubs and coaches enter about other people
- Walk-in customers: when a club books a court for someone at its desk, its staff can record that person’s name and phone number with the booking, and notes about it. Coaches’ clients: a coach can record a client’s name, phone number and notes in their client list. The club or the coach decides to record this, and is responsible for having a good reason to, for telling the person, and for keeping it correct. MatchSlot stores it for them and shows it only to that club’s staff or to that coach.
- A club’s owner or manager can remove a walk-in customer’s name, phone number and notes from that person’s past bookings at the club, and so can MatchSlot. A coach can change or clear a client’s phone number and notes. If a club or a coach recorded information about you, you can ask them, or write to us.

### Error reports and server records
- When something goes wrong, the website and the app send an error report so we can fix it. A report holds the kind of error, where it happened in our code, the page or screen (with names, numbers and codes taken out of its address), the app version, and the device type and system version. The text of an error is left out unless it is one of our own fixed messages or an error code. Reports carry no name, account, email address or network address. Sentry, the service that receives them, keeps them in the European Union; we have set it not to store network (IP) addresses and to apply its automatic removal of personal details.
- For reports from the app, Sentry (the service that receives them) works out an approximate location (country and city) from the connection. It does not keep the network address itself.
- If the app crashes in the phone’s own code rather than in ours, the phone’s part of Sentry builds the report itself. Such a report also carries a random identifier for this installation of the app (not linked to your account), the phone’s language and time zone, technical state such as memory, storage and battery, and the system’s own error message, which our filtering does not reach.
- When the app checks for an update, Expo (the service that delivers app updates) receives a random identifier for this installation of the app. We never receive it, and it is not linked to your account.
- Our hosting and database providers keep ordinary server records, including network (IP) addresses, for security and to fix problems.

### Notifications
- Only if you allow notifications on your phone: the app registers the phone with our server, so we can tell you about your bookings, games, messages, lessons and account. We keep a random identifier for this installation of the app, the delivery address Expo gives your phone (a push token), whether it is an iPhone or an Android phone, the app version, when the app last checked in, and which kinds of notice you chose to get. A notification says only what kind of thing happened (for example “You have a new message.”), never the message itself; you open the app to read it. You can turn notifications off in the app’s notification settings or in your phone’s settings, and signing out removes the phone from your account. A phone that has not checked in for 30 days gets no more notifications, and its record is deleted automatically after 90 days without a check-in. Delivery records are deleted after 7 days.

### On your device
- The app keeps your sign-in in the phone’s secure storage. The website keeps your sign-in in cookies and remembers the area and sport you last chose in your browser.
- Near me is optional. Only when you tap it, the app or the website asks your phone or browser for your approximate position, rounds it to about a kilometre and uses it on your device to sort clubs by distance. It is never sent to us or stored; we only remember, on your device, that you chose Near me. If you say no, you choose an area instead.

## Why we may use your information
- To provide MatchSlot to you (our agreement with you, the terms of use): your account and sign-in, your answer to the 18+ question, bookings, games and chat, lessons, club and coach applications, your profile and photo, the notices about your own bookings, games and lessons, and deleting your account when you ask.
- Our legitimate interests in keeping MatchSlot safe, working and fair for everyone who uses it: error reports and server records, the automatic check of new profile photos, reports, moderation, blocks and suspensions, limits on repeated actions, and keeping past bookings and payments without your name after you delete your account (see “How long we keep it”). You can object to these uses (see “Your choices and rights”).
- Your consent, where we ask for it: notifications on your phone, which you allow on the phone and can turn off at any time, and your choice about game alerts by email. Your phone or browser also asks your permission for Near me and for the camera; that information stays on your device. Turning consent off does not affect what was done before.
- Legal obligations: only where a law actually requires it, for example answering a lawful request from a court or the police.

## What we do not do
- We never ask for your precise location or track it in the background, and your position never reaches us (Near me stays on your device, see above). The only location information we receive is the approximate location (country and city) that Sentry works out for app error reports, described under “Error reports and server records”.
- The app’s map is drawn from map images that your phone downloads directly from OpenFreeMap, an independent free map service (see “Who can see what”). Like any website, it receives your network (IP) address and which area is on screen; when Near me centres the map, that area shows roughly where you are. MatchSlot does not send it your position, your account or what you book.
- The app does not ask for access to your contacts or microphone. It asks to use the camera only when you choose to take your profile photo with it, and uses it only for that picture: the picture is not saved to your phone’s photo library, and the app’s temporary copies are deleted once the upload is over or you cancel. If you choose a photo instead, you pick one picture in your phone’s own photo picker; the app does not read the rest of your photo library. Older versions of the app have no camera option.
- We show no advertising, use no advertising or analytics trackers, do not track you across other apps or websites, and do not sell information about you.

## Who can see what
- Other players see the name of a game’s organiser, the game’s details, and how many have joined. Only the players in a game see each other’s names and that game’s chat. Other players never see your email address or phone number through MatchSlot.
- Your profile photo, if you add one, is seen by you; by the organiser and accepted players of a game you share (not a cancelled one), until 30 days after that game; and by the coach and players of a lesson you share (not a cancelled one), until 30 days after that lesson. If you are a listed coach, your photo is part of your coach profile and signed-in players see it there. Never by someone you blocked or who blocked you. Other than a listed coach’s, a photo is never shown in public lists or search. If someone reports you, a copy is kept with the report for our moderators.
- Coaching: a listed coach’s profile (name, photo, description, sports, levels, town, prices and lesson offers, qualifications, working hours, days off in the next 30 days, clubs, and the WhatsApp number if they show it) is seen by signed-in players. A coach application is seen only by you and by MatchSlot’s administrators. A coach sees their own client list and lessons. A player who has linked their account sees their own lessons, with the coach’s name, the price and what was recorded as paid. A lesson’s chat, with the name of each sender, is seen by its coach and the players taking part.
- A club’s staff see your name and phone number (if you gave one) for your bookings at that club only.
- Anyone can see whether a court is available or booked, but not who booked it.
- A club application is seen only by you and by MatchSlot’s administrators. Once a club is approved and its owner publishes it, the club’s own details (name, address, phone, hours and courts) are public. Your verification details are never shown on the club’s page.
- MatchSlot’s administrators can see what is needed to run the service, handle reports, and process deletion requests.
- Our service providers process data for us, some of them under their own terms (see “Where your information is processed”): Supabase (database and sign-in, hosted in Frankfurt, Germany), Vercel (website, Frankfurt), Resend (sending our emails, such as sign-in codes), Google (Gmail, which carries our emails about club and coach applications, to our administrator and to the person who applied), Google (Google sign-in if you use it), Google Cloud Vision (the automatic check of new profile photos: it receives the reduced copy of the photo, not your name or account), Apple (Sign in with Apple), Sentry (error reports), Expo (delivering app updates and notifications), and Apple and Google, which carry notifications to iPhones and Android phones. Several of these providers are based outside Lebanon, and your information may be processed in the countries where they operate.
- OpenFreeMap (openfreemap.org) supplies the app’s map images. It is not our service provider: your phone asks it for the images directly. Its own privacy notice (openfreemap.org/privacy) says that its access logs do not keep IP addresses, that its error logs may keep the IP address and the address requested, how long it keeps its logs, that it uses no cookies, and that it may deliver the images through Cloudflare. The list of clubs and the club page work without the map.
- When the law requires us to, we share information, for example with a court or the police.

## Where your information is processed
- Our database and its backups are stored by Supabase in Frankfurt, Germany, and our website’s server runs on Vercel in Frankfurt (Vercel may deliver pages from its servers nearer to you). Supabase may process technical records about the service, such as logs, usage data and support records, in other countries, including the United States and Singapore. Some providers are based in the United States or elsewhere outside the European Union, so your information can be processed there. Where European data protection law applies to such a transfer, it is covered as follows, according to each provider’s published terms:
- Supabase (database and sign-in): the European Commission’s standard contractual clauses, which are part of Supabase’s data processing addendum, for processing in the United States and Singapore, including by Supabase’s own service providers.
- Vercel, Resend and Expo: each is certified under the EU-U.S. Data Privacy Framework.
- Sentry (error reports): keeps our reports in the European Union. Sentry is a United States company and may process them from outside the European Union; its data processing addendum relies on the EU-U.S. Data Privacy Framework and the standard contractual clauses.
- Google (Google Cloud Vision, Gmail, Google sign-in, and notifications to Android phones): Google LLC is certified under the EU-U.S. Data Privacy Framework and also uses standard contractual clauses. Gmail and Google sign-in are used under Google’s own terms.
- Apple (Sign in with Apple and notifications to iPhones): under Apple’s own terms.
- OpenFreeMap is run from Hungary, in the European Union; your phone contacts it directly (see “Who can see what”).
- You can ask us at matchslot.contact@gmail.com for a copy of, or a link to, these safeguards.

## How long we keep it
- Your account and what belongs to it are kept while your account exists.
- An unpaid booking hold expires after a few minutes.
- Reports: once a report has been closed for 180 days, the copy of the reported content and the note written by the person who reported it are due to be cleared. Clearing does not run on a timer: it runs each time anyone files a new report and each time an administrator opens the reports page, so this text can stay for some time after the 180 days. It is never cleared while the report is open or under a legal hold. The report itself (its kind, reason, dates and decision) is kept without this text. We do not yet promise a latest date for clearing, or a period after which the report itself is deleted.
- Notes written by administrators while handling reports and suspensions are cleared the same way once the note itself is 180 days old (counted from when it was written, not from when the report closed). They are kept while their report is open or under a legal hold, and while a suspension they concern is still in force.
- Your profile photo is deleted when you remove it, and hidden at once and then deleted when your account is deleted. A copy kept with a report follows that report’s rules above. A photo that does not pass the automatic check is never stored. Photos approved by a moderator before automatic checking began have a record of that decision (which photo version, approved or not, a reason code, the moderator and the time, but not the image), kept also after your account is deleted. Google Cloud Vision checks the photo as it arrives and does not store it: under Google’s terms for this kind of check, the image is processed in memory and not written to disk. We have not yet set a period after which this decision record is deleted; until we do, it is kept as described here.
- Coaching: when a coach’s account is closed or suspended, their future lessons are cancelled and the players are told; when a player’s account is closed or suspended, they are taken out of future lessons and the coach is told. Past lessons and their payment records are kept. If a coach’s account is deleted, their client list is deleted and their lessons and amounts are kept without names. If a client’s account is deleted, the coach keeps the lessons and amounts, with the client shown as “Former client” and no phone number or notes. Lesson chat messages are kept with the lesson; a message whose sender’s account is deleted shows “Former member”. We have not yet set a period after which past lessons, their payment records, lesson chats and decided coach applications are deleted; until we do, they are kept as described here.
- A club application is kept while your account exists. If you delete your account, an application still open is withdrawn, and the personal and verification details in every application you made are erased. The record that a decision was taken, when and why, is kept, so the club’s ownership can still be explained.
- If you delete your account, we delete your data or remove your name from it as described on Delete your account. Past bookings and payments are kept without your name or account: the booking shows “Former player”. They are no longer linked to you in MatchSlot, but they are not necessarily anonymous, because the club may know from its own records who played at that time. We keep them because the club’s calendar, its payment totals and the answer to any dispute depend on them. Any duty to keep accounting records is the club’s own, under the law that applies to it; MatchSlot takes no payment and does not need these records for its own accounts. We have not yet set a period after which they are deleted.
- A walk-in customer’s name, phone number and notes are kept with the club’s bookings until the club or MatchSlot removes them (the text of booking notes is erased 400 days after the booking ends). A coach’s client details are kept until the coach changes them, or deleted with the coach’s account.
- Deleted information can remain for a while in encrypted backup copies of our database made before the deletion, until those copies expire or are deleted. Backups are used only to recover from a failure. Our hosting and database providers keep their server records under their own retention rules.

## Your choices and rights
- Change your name, phone number, sports and level in your profile at any time.
- Delete your own chat messages, block players, and remove finished games from your list.
- Delete your account in the app or on the website (Profile → Delete my account), or by email: see Delete your account.
- Ask us at matchslot.contact@gmail.com for a copy of your information, to correct it, or to delete it.
- You can also ask us to limit how we use your information while a question about it is settled (restriction); object to a use based on our legitimate interests, and we stop unless we have a compelling reason that overrides your interests or need it for a legal claim; and receive the information you gave us, in a common machine-readable format, to take it elsewhere (portability).
- Withdraw your consent at any time: turn notifications off in the app or in your phone’s settings, and refuse or remove the phone’s permission for location or the camera.
- If you are unhappy with how we handle your information, please tell us first. You can also complain to a data protection authority: in the European Union or the European Economic Area, the authority in the country where you live or work, or where you think the problem happened. In Lebanon, you can go to the courts.

## Age

MatchSlot is for people aged 18 and over. We ask once, before you book, join a game or chat. If we learn that an account belongs to someone under 18, we will close it.

## Security

Everything between your device and MatchSlot travels encrypted. Access rules in our database decide who can read or change each piece of information, so players, club staff and administrators each see only what their role allows.

## Changes to this policy

When we change this policy, we change the “Last updated” date at the top of this page. If a change matters, we will also tell you before it takes effect, by email to the address on your account.

Questions: matchslot.contact@gmail.com

---

<!-- PAGE /terms -->

‹ MatchSlot

# Terms of use

Last updated: 21 December 2026

These terms apply when you use the MatchSlot website or app. MatchSlot is run by Paul Saad personally. By creating an account or using MatchSlot, you agree to these terms. How we handle your information is in the privacy policy.

## What MatchSlot is

MatchSlot lets you book courts at sports clubs, find other players and organise games, and lets clubs run their calendar. The courts and everything that happens at a club are the club’s. A booking is an arrangement between you and the club. Lessons are an arrangement between you and the coach. A coach can schedule and record them in MatchSlot, but you pay the coach directly, not through MatchSlot.

MatchSlot is available in Lebanon.

## During the closed test

Until MatchSlot opens to the public, an invited group of testers is testing the app. This section applies only to that test and will be removed when MatchSlot opens to the public.
- The test app uses a separate test copy of MatchSlot, not the public service.
- Clubs with “(test)” in their name, the demo club marked as not a real venue, and coaches whose profile says “Test coach for MatchSlot’s closed test” are invented for the test. They are not real venues or people.
- A booking or game at a test club is a simulation: no court is reserved, no coach is engaged and nothing is paid.
- Your own account and what you do in the test are real personal information, handled as the privacy policy describes.

## Your account
- You must be 18 or over. We ask before you book, join a game or chat.
- Use your own name and true details. You are responsible for what is done with your account.
- You can delete your account at any time: see Delete your account.

## Bookings and cancellation
- A booking is confirmed when MatchSlot shows it as confirmed. MatchSlot is designed to prevent two confirmed bookings of the same court at overlapping times.
- Each club sets its opening hours, how far ahead you can book, how short or long a booking can be, how many upcoming bookings you can hold there, and how long before the start you can cancel free of charge (shown with the booking).
- You can cancel a booking until it starts. Once it has started, only the club can change or cancel it.
- If you do not turn up, the club can record it.
- A club can cancel a booking, for example for weather or maintenance.

## Paying

MatchSlot is free to use, for players and for clubs: there is no MatchSlot fee, subscription or payment in the app. You pay the club for a court at its desk, at the club's own price, as you would for a booking made by phone. Nothing is paid through MatchSlot.

## Games and chat

When you post a game you choose the level, the number of players and whether you approve each person who asks to join. Before your first message, you agree to these community rules:
- Keep it about sports. MatchSlot is for finding players, booking courts and organising games.
- Respect others. Harassment, threats, insults and hate speech are not allowed.
- Respect personal boundaries. Don't make unwanted romantic or sexual advances toward other players.
- No advertising or solicitation. Do not use MatchSlot to sell products, promote services, recruit people or ask for money.
- Respect privacy. Only use another player's contact information to arrange a game. If someone breaks these rules, report it. MatchSlot may remove messages or suspend accounts.

Rule 4 does not stop coaches and clubs from offering their lessons and courts through MatchSlot’s own coach and club features: coach profiles and lesson offers, club pages and bookings.

You can report a message, a game or a player, and block a player, from the game or from Help in the app.

## When rules are broken

Reports are reviewed by hand by MatchSlot's administrator. Reports about someone's safety, or about content that may be unlawful, are looked at first. We cannot promise how quickly a report is reviewed; if it is urgent, also write to matchslot.contact@gmail.com, and if someone is in danger, contact the emergency services first.

We can hide a message, and suspend an account: a suspended account cannot post, join or organise games or send messages until the suspension is lifted.

## Our responsibility

We try to keep MatchSlot working and accurate, but cannot promise it is always available or free of errors. We are not responsible for a club’s decisions, a club calendar being wrong, a game that does not take place, an injury, or anything lost or damaged at a club. Nothing in these terms removes a responsibility that the law does not allow us to remove.

## Ending your use

You can stop using MatchSlot and delete your account at any time. We can suspend or close an account that breaks these terms.

## Changes to these terms

When we change these terms, we change the “Last updated” date at the top of this page. If a change matters, we will also tell you before it takes effect, by email to the address on your account.

Questions: matchslot.contact@gmail.com

---

<!-- PAGE /delete-account -->

‹ MatchSlot

# Delete your MatchSlot account

Last updated: 21 December 2026

## In the app or on the website
- Sign in with the email address on your account.
- Open Profile and choose Delete my account.
- Confirm. Your account is closed at once and you are signed out. This cannot be undone.

On this site you can't sign in: use the MatchSlot app (Profile → Delete my account), or e-mail us as below.

## Without the app

Email matchslot.contact@gmail.com from the email address on your account, with the subject “Delete my MatchSlot account”. We may ask you to confirm with a code sent to that address, so that nobody else can delete your account.

## What happens
- We aim to finish deleting your data within 30 days of your request. Once your account is deleted, signing in with your email starts a new, empty account.
- Deleted: your name, phone number, email sign-in, profile photo, playing levels and sports, favourite clubs and saved playing areas, coach profile and client list, game chat messages, notifications and blocked-player list. You are taken out of the games you joined.
- Cancelled: your upcoming bookings and the games you organise (their players are told). If you are a coach, your upcoming lessons are cancelled and the players are told; if you take part in lessons, you are taken out of the upcoming ones and the coach is told.
- Lessons kept without your name: past lessons, what was recorded as paid, and lesson chat messages stay with the lesson for the coach and the other players; your messages show as from “Former member”.
- Kept without your name: past bookings and payments, shown as “Former player”, so that clubs’ calendars and payment totals stay correct. They are no longer linked to your account, but a club may still know from its own records who played. Any duty to keep accounting records is the club’s own; see the privacy policy.
- Backups: deleted information can remain for a while in encrypted backup copies made before your request, until those copies expire or are deleted. They are used only to recover from a failure.
- Kept for safety: reports about content or players, as required to handle abuse, then cleared as described in the privacy policy.
- Club applications: one still open is withdrawn; your name, phone and verification details are erased from every application. The record that a club was approved, when and why, is kept without them.

Club staff: deleting your account ends your roles at the club; the club keeps its bookings and records. If you are a club's only owner, your account is closed at once and the club is hidden (no new bookings; existing bookings stay) while MatchSlot hands it to another owner; then your account is deleted. MatchSlot admins: another admin removes your role first.

---

<!-- PAGE /support -->

‹ MatchSlot

# MatchSlot support

Questions: matchslot.contact@gmail.com