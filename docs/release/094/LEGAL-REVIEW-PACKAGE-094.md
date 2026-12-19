# MatchSlot legal pages: final review package (Main, 20 Dec 2026, overnight)

**What this is.** The complete proposed text of the four public legal pages, the facts each statement rests on, and
the few decisions Paul must make. It is plain Markdown so it can be pasted whole into ChatGPT (or sent to a lawyer)
for an independent review. Nothing here is published. I am not a lawyer: this is a factual and technical review, not
legal advice, and nothing below guarantees compliance.

**Source of the text.** Branch `prep/094-legal-web` (`4a0198f5`) = the interim version `next/094-legal-interim`
(`1223403a`) plus tonight's review fixes (`590ac064`, listed in section 3). Rendered with the legal-site settings,
exactly as matchslot.app would serve them, with the draft banner left out. The one blank is marked
**[postal address — decision D2]**.

## 1. Decisions Paul must make (minimum list)

| # | Decision | Recommendation (subject to legal confirmation) | Blocks |
|---|---|---|---|
| 1 | **D2 — operator identification.** Publish a postal address, or only name + email for now | See 2.1. If any lawyer is consulted before 26 Dec, ask only this and D3. Otherwise publish name + email now (D2-b) and add an address once confirmed; never a private home address without advice | Nothing technical. Store review: no (Google shows the developer's verified legal name and country from the Play account, not from these pages) |
| 2 | **D3 — governing law.** Keep no clause (interim), or name one | Keep no clause for the closed test | Nothing |
| 3 | **"Last updated" date** | The day the pages are published | Publication (the app's release check needs a date and no draft marks) |
| 4 | **Review fixes in section 3** (F4 lessons wording; deletion page accuracy) | Accept all: they make the text match what the software does | Publication |
| 5 | **Where MatchSlot is operated from** (fact, not wording) | Confirm the country of residence used in `COUNSEL-QUESTIONS.md` (Sweden). It decides whether EU rules apply (2.4) | Advice on 2.4 only |
| 6 | **Tester data after the closed test** | Decide later (end of test): keep tester accounts as ordinary accounts, or ask testers to delete theirs. The pages already explain self-service deletion | Nothing now |

**Do not decide tonight:** retention periods (D4) and migration 0163 stay unapplied and unpublished.

## 2. Decision sheet

Categories: **LEGAL** = a legal requirement under a law that may apply (needs confirmation); **STORE** = an app-store
policy requirement; **GOOD** = good practice; **OPTION** = a product choice.

### 2.1 D2 — postal address and operator identification
- **Undecided:** whether the pages give a postal address for the operator, or only "Paul Saad personally" and the email.
- **Why it matters:** privacy notices under the GDPR must give "the identity and the contact details of the
  controller" (Art. 13(1)(a)); an EU-established provider of an *information society service* must also publish "the
  geographic address at which the service provider is established" (E-Commerce Directive 2000/31/EC, Art. 5(1)(b)).
  Whether either applies depends on 2.4 and on whether a free service with no advertising counts as an information
  society service ("normally provided for remuneration"). Not settled here.
- **Current draft:** "MatchSlot is run by Paul Saad personally, of [postal address]. You can reach us at matchslot.contact@gmail.com."
- **Options:** (a) a postal address Paul chooses (a business or service address, not necessarily a home); (b) name +
  email only, address after advice; (c) a forwarding or registered-office service address (paid; out of scope tonight).
- **Recommendation:** (b) for the closed test if no advice arrives in time, with the sentence reworded to remove the
  blank: "MatchSlot is run by Paul Saad personally. You can reach us at matchslot.contact@gmail.com." Revisit before
  public launch. **Category:** LEGAL (possibly) / GOOD.
- **Blocks:** publication only (a page with a visible blank is not "final"). Not the store forms.

### 2.2 D3 — governing law
- **Undecided:** which law and courts the terms name.
- **Why it matters:** a choice of law usually cannot remove mandatory consumer protection of the user's own country;
  a wrong choice can be unenforceable. A missing clause means the courts' default rules apply.
- **Current draft:** no clause (interim D3-a).
- **Options:** (a) no clause; (b) Lebanese law (the service is offered only in Lebanon); (c) Swedish law.
- **Recommendation:** (a) until counsel answers. **Category:** OPTION / GOOD. **Blocks:** nothing.

### 2.3 "Last updated" date and status
- **Current:** `LEGAL_STATUS = "draft"`, no date; pages show "Draft for review" and are not indexed.
- **Needed for publication:** status final + date, one commit (`src/lib/legal.ts`), then AUTH-LEGAL-WEB.
- **Category:** STORE (Google Play needs a working, public privacy-policy URL and a deletion web resource; the app's
  own release gate needs final pages). **Blocks:** the Android closed-test build (release gate) and the Play forms.

### 2.4 Which personal-data rules apply
- **Undecided:** Lebanese Law No. 81/2018 (Part V, personal data) certainly concerns processing in Lebanon; the GDPR
  applies to processing "in the context of the activities of an establishment of a controller … in the Union,
  regardless of whether the processing takes place in the Union or not" (Art. 3(1)). If the operator is established in
  Sweden, the GDPR may apply even though users are in Lebanon.
- **Why it matters:** the GDPR adds required notice items (legal basis, retention periods or criteria, right to
  complain to a supervisory authority, transfers). Law 81/2018 requires, as summarised by DLA Piper, a declaration to
  the Ministry of Economy and Trade before processing, with exceptions, and gives access and correction rights.
- **Current draft:** no statement of which law applies, no legal-basis list, no complaint authority, no response time.
- **Options:** (a) publish as is for the closed test, ask counsel before public launch; (b) add a conservative GDPR-style
  section now (legal bases, right to complain) without claiming which law applies.
- **Recommendation:** (a) for the closed test; get one answer from counsel on 2.4 before public launch, including
  whether a Law 81/2018 declaration is needed. **Category:** LEGAL. **Blocks:** public commercial launch (not the closed test, as far as the store policies are concerned).

### 2.5 Contact and complaints
- **Current:** one email address (matchslot.contact@gmail.com) on every page and in the app; reports reviewed by hand,
  no promised response time; urgent matters to email, danger to emergency services.
- **Options:** keep; add a response-time target (OPTION, creates an obligation); add a complaint-authority line (LEGAL if
  GDPR applies).
- **Recommendation:** keep for the closed test; no new promises. **Blocks:** nothing now.

### 2.6 Retention and deletion
- **Implemented (enforced by the database or the worker):** booking-note text erased 400 days after the booking (0141);
  push device records deleted after 90 days without check-in and delivery records after 7 days (0135); photo upload
  times kept one day (0101); report text and admin notes cleared after 180 days, on the next report or admin visit,
  not on a timer (0082); account deletion: account closed at once, data removed by the worker (four times an hour on
  staging).
- **Documented only ("not yet set" on the page):** photo decision record, past bookings and payments without a name,
  past lessons and lesson chat, decided coach applications, report records themselves, and the deletion-request record
  (`account_deletions` keeps the account id, dates and counts; the page does not mention it — see claim C17).
- **Would need a database change:** the proposed periods in `RETENTION-POLICY.md` (draft migration 0163). **Not authorized.**
- **Recommendation:** publish "not yet set" honestly for the closed test (current text). **Category:** LEGAL (GDPR
  Art. 13(2)(a) asks for the period or the criteria, if the GDPR applies) / GOOD. **Blocks:** public launch at most.

### 2.7 International processing and hosting
- **Facts:** database and sign-in at Supabase (Frankfurt), website at Vercel (Frankfurt); email via Resend and Gmail;
  error reports via Sentry; app updates and notifications via Expo, Apple and Google; photo screening via Google Cloud
  Vision; maps from OpenFreeMap directly from the phone.
- **Current draft:** lists every provider and says "Several of these providers are based outside Lebanon, and your
  information may be processed in the countries where they operate."
- **Recommendation:** keep; counsel to confirm whether transfer safeguards must be named (question 6). **Category:** LEGAL (possibly). **Blocks:** public launch at most.

### 2.8 Additional disclosures for an individual operator
- **Google Play:** a personal developer account provides its legal name and legal address to Google; Google shows the
  legal name and the **country** of the address on the store, plus a developer email. The pages need not repeat the
  address for Google's purposes. **Apple:** the App Store shows the seller name; trader-status (EU Digital Services Act)
  details are needed only if the app is distributed in the EU. **Recommendation:** distribute only where intended
  (closed test: the testers' country; public: Lebanon), which also keeps EU trader rules out of scope. **Category:** STORE / OPTION.

## 3. What changed tonight (for review)

| # | Page | Change | Why (evidence) |
|---|---|---|---|
| F4 | Terms, "What MatchSlot is" | "Lessons are arranged directly with the coach, using the contact the coach shows." → "Lessons are an arrangement between you and the coach. A coach can schedule and record them in MatchSlot, but you pay the coach directly, not through MatchSlot." | Coaches schedule, record payment and chat in MatchSlot since 0159/0160 |
| L1 | Delete account, "Deleted" | "chat messages" → "game chat messages"; adds profile photo and client list | `delete_account_data` deletes `match_messages`; lesson messages are not deleted (`lesson_messages.author` set to null) |
| L2 | Delete account, new line | "Lessons kept without your name … messages show as from “Former member”." | 0160 `lesson_messages`; the privacy policy already said this, the deletion page contradicted it |
| L3 | Delete account, "Cancelled" | Removes "under the club’s normal cancellation rules"; adds upcoming lessons cancelled or left | Every upcoming booking is cancelled; nothing is paid; 0160 `coaching_on_closing` |
| L4 | Delete account, "Kept for safety" | "then cleared on schedule" → "then cleared as described in the privacy policy" | Clearing is not on a timer (0082); the privacy policy explains it |
| S1 | sitemap.xml (not visible text) | The legal-only site lists only its four pages | The other addresses redirect to /support |

Unchanged and still true: no refunds wording, "Nothing is paid through MatchSlot", the 30-day deletion aim.

## 4. Factual claims and their evidence

"Evidence" points to the repository (migrations, code, tests) at int `d607b695` unless stated. "UNRESOLVED" means the
page deliberately says nothing or says "not yet set".

| # | Topic | What the pages say | Evidence | Status |
|---|---|---|---|---|
| C1 | Operator | Paul Saad personally; contact matchslot.contact@gmail.com | Paul's decision D1 (19 Dec); `src/lib/legal.ts` CONTACT_EMAIL | Address UNRESOLVED (D2) |
| C2 | Registration | Email code, Google, or Apple on iPhone; we never receive a password | Supabase Auth email OTP + OAuth; store-reviewer accounts use passwords set by MatchSlot, players never set one | True for players |
| C3 | Account data | Email, name, optional phone, sports and levels, optional photo, 18+ answer with when and where, community-rules acceptance, up to 10 areas and 50 favourite clubs | 0080 (`age_confirmed_at`, `age_confirmed_via`), 0087/0088 limits, `legal.test.tsx` | True |
| C4 | Bookings | Club, court, time, price, how made, status; staff notes erased 400 days after the booking | `bookings`; 0141 purge in the worker | True |
| C5 | Payments | Free; no fee, subscription or in-app payment; paid at the club's desk; the amount the club records is kept; no card details | `payment_mode = 'at_desk'`, `service_fee_usd = 0`, online payments off for real clubs; no card form in app or site | True. No credits, subscriptions or online refunds exist for players |
| C6 | Games and chat | Games posted/joined; chat visible to the game's players; a deleted message is removed for everyone; reports keep a copy | 0042 `delete_match_message`; 0074 reports snapshot | True |
| C7 | Coaching | Coach profile; applications with history; client list with one-time 72-hour link code stored scrambled; lessons with price, recorded payment, attendance; lesson chat | 0159 (sha256 of the code, 72 h), 0160 | True |
| C8 | Lesson arrangement | Arrangement between player and coach; scheduled and recorded in MatchSlot; paid directly | 0159/0160 | True after F4 |
| C9 | Profile photos | Optional; reduced copy (≤640 px) screened by Google Cloud Vision, no human first; 256 px copy kept; original discarded; refused/unchecked not stored; upload times kept one day; 10 per hour; visibility rules | 0101, `screeningCopy`, `processPhoto`, `can_see_player_photo`; photo-format tests (19 Dec) | True |
| C10 | Reports and moderation | Reviewed by hand by the administrator; safety and unlawful content first; no response time promised; hide messages, suspend accounts | Admin reports page; `admin_hide_message`; `account_suspensions` | True; no automated moderation claimed except photo screening |
| C11 | Device and sign-in data | Secure storage on the phone; website cookies; Expo installation id; Sentry error reports without account data, approximate location (country, city) for app reports | Sentry scrubbing (`docs/m5/crash-privacy`), `legal.test.tsx` | True; Sentry location item kept until switched off and re-checked |
| C12 | Email notifications | Sign-in codes; club and coach application notices and decisions; no game-alert emails at present | Supabase Auth mail; `admin_notifications` sender; no game-alert sender exists | True |
| C13 | Push notifications | Only if allowed; what is kept; generic text; 30-day stop, 90-day deletion, 7-day delivery records | 0124/0135/0157; push on for staging builds; **the closed-test build never registers** (channel `closedtest`) | True as a general statement |
| C14 | Service providers | The list in "Who can see what" | Configuration of the staging stack; OpenFreeMap fetched by the phone | True; transfer wording UNRESOLVED (2.7) |
| C15 | Account deletion | In app or website, or by email; closed at once; data removed (aim 30 days) | `close_my_account`, `src/lib/deletion/pipeline.ts`; staging worker active (#424, 19 Dec) | True on staging. **Production has no worker yet** (see readiness doc P-items) |
| C16 | Retained after deletion | Bookings and payments without name; reports; club-application decision record; lessons and lesson chat without name (after L1–L2) | `delete_account_data` (bookings → "Former player"); 0160; 0151 | True after L1–L3 |
| C17 | Deletion-request record | Listed as collected; retention not stated | `account_deletions` keeps account id, dates, counts | UNRESOLVED (not stated) |
| C18 | Apple token revocation | Not mentioned on the pages | Code exists (0112, `src/lib/apple/`) but staging lacks APPLE_TEAM_ID / KEY / SIGNIN_KEY / TOKEN_KEY, so tokens are not revoked today | Not a page claim; an App Store requirement before iOS public review |
| C19 | Security | Encrypted in transit; database access rules per role | HTTPS everywhere; RLS + function grants, `exposure_audit` #421 | True; no guarantee claimed |
| C20 | Abuse prevention | Blocking, reporting, suspension; upload limits | 0074; message rate limit (30 per 10 min in lesson chat); photo 10/hour | True |
| C21 | Age | 18+ by a single answer, no verification; under-18 accounts closed when known | 0080 | True; adequacy UNRESOLVED (counsel q.19) |
| C22 | Availability | Terms: "MatchSlot is available in Lebanon" | Public service scope | Closed-test testers are in India: see 2.8 and counsel q.20 |

## 5. Full text of the four pages

### Privacy policy

URL: https://matchslot.app/privacy

This explains what MatchSlot collects when you use the website or the MatchSlot app on iPhone or Android, why, who can see it, how long it is kept, and what you can do about it. MatchSlot is run by Paul Saad personally, of **[postal address — decision D2]**. You can reach us at [matchslot.contact@gmail.com](mailto:matchslot.contact@gmail.com).

#### What we collect and why

##### Your account

- **Email address**, to sign you in. You sign in with a code we email you, with Google, or with Apple on iPhone. If you use Google or Apple, our sign-in service keeps the details they send for that sign-in, such as your email address and, from Google, your name. We never receive a password from you.
- **Your name**, so a club knows who booked and the players in your games know who you are.
- **Phone number**, only if you add one. The club you book with can see it, to reach you about the booking.
- **Your sports and playing level**, which you choose yourself, to match you with suitable games.
- **Your profile photo**, only if you add one. Before a new photo is published, a reduced copy (at most 640 × 640 pixels) is checked automatically for inappropriate content by Google Cloud Vision (see “Who can see what”); no person reviews it first. A photo that passes is published at once: our server keeps a new small copy (256 × 256 pixels) and discards the file you chose, with its location and other details. A photo that does not pass, or that cannot be checked at that moment, is not stored. We also keep when you accepted the photo rules, and the times of your uploads for one day, to limit uploads to 10 an hour. You can change or remove your photo at any time. If you think a photo was refused by mistake, write to us at matchslot.contact@gmail.com.
- **Your answer to “Are you 18 or over?”**, with when and where you gave it (app or website). We keep nothing else about your age.
- When you accepted the community rules, and your choice about game alerts by email (we do not send these emails at present).
- **Where you play and your favourite clubs**, if you save them: up to 10 areas, the area you last browsed, and up to 50 favourite clubs, kept on your account so they appear on every device you sign in on. You can change or remove them at any time, and they are deleted with your account.

##### Bookings and payments

- For each booking: the club, court, date and time, price, how it was made, and whether it was kept, cancelled or missed.
- Notes a club's staff write about a booking (for example “paid half by phone”). Only that club's staff see them, never the player. Their text is erased 400 days after the booking ends, and at once if the player deletes their account.
- MatchSlot is free: there is no MatchSlot fee, subscription or payment in the app. You pay the club at its desk, and nothing is paid through MatchSlot. When the club records your payment at the desk, MatchSlot keeps the amount and its status with the booking, for the club's accounts. MatchSlot never receives card details.

##### Games and chat

- Games you post or join: the club, time, level range, your note, join requests and who took part.
- Messages you send in a game’s chat. A message you delete is removed for everyone; if someone had already reported it, the report keeps its copy until that copy is cleared (see “How long we keep it”). You can also remove a finished game from your own list.

##### Safety and support

- Players you block.
- Reports you make about a message, a game, a player, a coach or a club, with a copy of what was reported, and the problems and suggestions you send us from the app.
- What our moderators decide about a report and any note they add, and any suspension of an account.
- Your account deletion request, if you make one: when and how you asked, and its progress.

##### Coaches and club staff

- If you are a coach: your coach profile, including the price, description and WhatsApp number you choose to show to signed-in players.
- If you apply to be listed as an independent coach: your application (sports, levels, town, description, price, and a WhatsApp number if you add one) and its history: when it was sent, changed and decided, by whom, and the reason given. Before you can send it, we check that your email address is verified and that you answered that you are 18 or over. We email a short notice to MatchSlot’s administrator when you send it, and email you the decision and any reason.
- If you are a listed coach: what you add to your coach profile (your lesson offers and prices, qualifications, your own working hours and days off), and your client list: each client’s name, and the phone number and notes you choose to write. A client can link their MatchSlot account to your list with a one-time code you give them; we keep only a scrambled form of the code, and it expires after 72 hours.
- **Lessons**: the sport, time and place (a club, or a place the coach describes), a court booking linked to it, who takes part, the price agreed, what the coach records as paid (the amount, and cash, transfer or other), and attendance. Lessons are paid between player and coach, not through MatchSlot; MatchSlot only keeps what the coach records.
- Messages sent in a lesson’s chat.
- If you work at a club: your staff role, the bookings, blocks and changes you make, and the photos you upload for the club.

##### If you register a club

- Your application: the club’s name, country, sports, description, address, map point, phone, email, website or social page, your name, phone, your role at the club, how you chose to show that you represent it (for example a code posted on the club’s official page, the page where you posted it, or a note).
- Its history: when it was saved, sent, changed and decided, by whom, and the reason given for a decision. This is how we check that a club is run by the people who register it.
- When you send an application, we email a short notice to MatchSlot’s administrator with the club’s name, its town and your name. The decision is taken only on our signed-in admin page, and we email you the decision and any reason.

##### Error reports and server records

- When something goes wrong, the website and the app send an error report so we can fix it. A report holds the kind of error, where it happened in our code, the page or screen (with names, numbers and codes taken out of its address), the app version, and the device type and system version. The text of an error is left out unless it is one of our own fixed messages or an error code. Reports carry no name, account, email address or network address.
- For reports from the app, Sentry (the service that receives them) works out an approximate location (country and city) from the connection. It does not keep the network address itself.
- If the app crashes in the phone’s own code rather than in ours, the phone’s part of Sentry builds the report itself. Such a report also carries a random identifier for this installation of the app (not linked to your account), the phone’s language and time zone, technical state such as memory, storage and battery, and the system’s own error message, which our filtering does not reach.
- When the app checks for an update, Expo (the service that delivers app updates) receives a random identifier for this installation of the app. We never receive it, and it is not linked to your account.
- Our hosting and database providers keep ordinary server records, including network (IP) addresses, for security and to fix problems.

##### Notifications

- Only if you allow notifications on your phone: the app registers the phone with our server, so we can tell you about your bookings, games, messages, lessons and account. We keep a random identifier for this installation of the app, the delivery address Expo gives your phone (a push token), whether it is an iPhone or an Android phone, the app version, when the app last checked in, and which kinds of notice you chose to get. A notification says only what kind of thing happened (for example “You have a new message.”), never the message itself; you open the app to read it. You can turn notifications off in the app’s notification settings or in your phone’s settings, and signing out removes the phone from your account. A phone that has not checked in for 30 days gets no more notifications, and its record is deleted automatically after 90 days without a check-in. Delivery records are deleted after 7 days.

##### On your device

- The app keeps your sign-in in the phone’s secure storage. The website keeps your sign-in in cookies and remembers the area and sport you last chose in your browser.
- **Near me** is optional. Only when you tap it, the app or the website asks your phone or browser for your approximate position, rounds it to about a kilometre and uses it on your device to sort clubs by distance. It is never sent to us or stored; we only remember, on your device, that you chose Near me. If you say no, you choose an area instead.

#### What we do not do

- We never ask for your precise location or track it in the background, and your position never reaches us (Near me stays on your device, see above). The only location information we receive is the approximate location (country and city) that Sentry works out for app error reports, described under “Error reports and server records”.
- **The app’s map** is drawn from map images that your phone downloads directly from OpenFreeMap, an independent free map service (see “Who can see what”). Like any website, it receives your network (IP) address and which area is on screen; when Near me centres the map, that area shows roughly where you are. MatchSlot does not send it your position, your account or what you book.
- The app does not ask for access to your contacts or microphone. It asks to use the camera only when you choose to take your profile photo with it, and uses it only for that picture: the picture is not saved to your phone’s photo library, and the app’s temporary copies are deleted once the upload is over or you cancel. If you choose a photo instead, you pick one picture in your phone’s own photo picker; the app does not read the rest of your photo library. Older versions of the app have no camera option.
- We show no advertising, use no advertising or analytics trackers, do not track you across other apps or websites, and do not sell information about you.

#### Who can see what

- **Other players** see the name of a game’s organiser, the game’s details, and how many have joined. Only the players in a game see each other’s names and that game’s chat. Other players never see your email address or phone number through MatchSlot.
- **Your profile photo**, if you add one, is seen by you; by the organiser and accepted players of a game you share (not a cancelled one), until 30 days after that game; and by the coach and players of a lesson you share (not a cancelled one), until 30 days after that lesson. If you are a listed coach, your photo is part of your coach profile and signed-in players see it there. Never by someone you blocked or who blocked you. Other than a listed coach’s, a photo is never shown in public lists or search. If someone reports you, a copy is kept with the report for our moderators.
- **Coaching**: a listed coach’s profile (name, photo, description, sports, levels, town, prices and lesson offers, qualifications, working hours, days off in the next 30 days, clubs, and the WhatsApp number if they show it) is seen by signed-in players. A coach application is seen only by you and by MatchSlot’s administrators. A coach sees their own client list and lessons. A player who has linked their account sees their own lessons, with the coach’s name, the price and what was recorded as paid. A lesson’s chat, with the name of each sender, is seen by its coach and the players taking part.
- **A club’s staff** see your name and phone number (if you gave one) for your bookings at that club only.
- **Anyone** can see whether a court is available or booked, but not who booked it.
- **A club application** is seen only by you and by MatchSlot’s administrators. Once a club is approved and its owner publishes it, the club’s own details (name, address, phone, hours and courts) are public. Your verification details are never shown on the club’s page.
- **MatchSlot’s administrators** can see what is needed to run the service, handle reports, and process deletion requests.
- **Our service providers** process data for us: Supabase (database and sign-in, hosted in Frankfurt, Germany), Vercel (website, Frankfurt), Resend (sending our emails, such as sign-in codes), Google (Gmail, which carries our emails about club and coach applications, to our administrator and to the person who applied), Google (Google sign-in if you use it), Google Cloud Vision (the automatic check of new profile photos: it receives the reduced copy of the photo, not your name or account), Apple (Sign in with Apple), Sentry (error reports), Expo (delivering app updates and notifications), and Apple and Google, which carry notifications to iPhones and Android phones. Several of these providers are based outside Lebanon, and your information may be processed in the countries where they operate.
- **OpenFreeMap** (openfreemap.org) supplies the app’s map images. It is not our service provider: your phone asks it for the images directly. Its own privacy notice (openfreemap.org/privacy) says that its access logs do not keep IP addresses, that its error logs may keep the IP address and the address requested, how long it keeps its logs, that it uses no cookies, and that it may deliver the images through Cloudflare. The list of clubs and the club page work without the map.
- When the law requires us to, we share information, for example with a court or the police.

#### How long we keep it

- Your account and what belongs to it are kept while your account exists.
- An unpaid booking hold expires after a few minutes.
- Reports: once a report has been closed for 180 days, the copy of the reported content and the note written by the person who reported it are due to be cleared. Clearing does not run on a timer: it runs each time anyone files a new report and each time an administrator opens the reports page, so this text can stay for some time after the 180 days. It is never cleared while the report is open or under a legal hold. The report itself (its kind, reason, dates and decision) is kept without this text. We do not yet promise a latest date for clearing, or a period after which the report itself is deleted.
- Notes written by administrators while handling reports and suspensions are cleared the same way once the note itself is 180 days old (counted from when it was written, not from when the report closed). They are kept while their report is open or under a legal hold, and while a suspension they concern is still in force.
- Your profile photo is deleted when you remove it, and hidden at once and then deleted when your account is deleted. A copy kept with a report follows that report’s rules above. A photo that does not pass the automatic check is never stored. Photos approved by a moderator before automatic checking began have a record of that decision (which photo version, approved or not, a reason code, the moderator and the time, but not the image), kept also after your account is deleted. Google Cloud Vision checks the photo as it arrives and does not store it: under Google’s terms for this kind of check, the image is processed in memory and not written to disk. We have not yet set a period after which this decision record is deleted; until we do, it is kept as described here.
- Coaching: when a coach’s account is closed or suspended, their future lessons are cancelled and the players are told; when a player’s account is closed or suspended, they are taken out of future lessons and the coach is told. Past lessons and their payment records are kept. If a coach’s account is deleted, their client list is deleted and their lessons and amounts are kept without names. If a client’s account is deleted, the coach keeps the lessons and amounts, with the client shown as “Former client” and no phone number or notes. Lesson chat messages are kept with the lesson; a message whose sender’s account is deleted shows “Former member”. We have not yet set a period after which past lessons, their payment records, lesson chats and decided coach applications are deleted; until we do, they are kept as described here.
- A club application is kept while your account exists. If you delete your account, an application still open is withdrawn, and the personal and verification details in every application you made are erased. The record that a decision was taken, when and why, is kept, so the club’s ownership can still be explained.
- If you delete your account, we delete or anonymise your data as described on [Delete your account](https://matchslot.app/delete-account). We have not yet set a period after which past bookings and payment records kept without your name are deleted. Our hosting and database providers keep their server records under their own retention rules.

#### Your choices and rights

- Change your name, phone number, sports and level in your profile at any time.
- Delete your own chat messages, block players, and remove finished games from your list.
- Delete your account in the app or on the website (Profile → Delete my account), or by email: see [Delete your account](https://matchslot.app/delete-account).
- Ask us at matchslot.contact@gmail.com for a copy of your information, to correct it, or to delete it.

#### Age

MatchSlot is for people aged 18 and over. We ask once, before you book, join a game or chat. If we learn that an account belongs to someone under 18, we will close it.

#### Security

Everything between your device and MatchSlot travels encrypted. Access rules in our database decide who can read or change each piece of information, so players, club staff and administrators each see only what their role allows.

#### Changes to this policy

When we change this policy, we change the “Last updated” date at the top of this page. If a change matters, we will also tell you before it takes effect, by email to the address on your account.

Questions: [matchslot.contact@gmail.com](mailto:matchslot.contact@gmail.com)

### Terms of use

URL: https://matchslot.app/terms

These terms apply when you use the MatchSlot website or app. MatchSlot is run by Paul Saad personally, of **[postal address — decision D2]**. By creating an account or using MatchSlot, you agree to these terms. How we handle your information is in the [privacy policy](https://matchslot.app/privacy).

#### What MatchSlot is

MatchSlot lets you book courts at sports clubs, find other players and organise games, and lets clubs run their calendar. **The courts and everything that happens at a club are the club’s.** A booking is an arrangement between you and the club. Lessons are an arrangement between you and the coach. A coach can schedule and record them in MatchSlot, but you pay the coach directly, not through MatchSlot.

MatchSlot is available in Lebanon.

#### Your account

- You must be 18 or over. We ask before you book, join a game or chat.
- Use your own name and true details. You are responsible for what is done with your account.
- You can delete your account at any time: see [Delete your account](https://matchslot.app/delete-account).

#### Bookings and cancellation

- A booking is confirmed when MatchSlot shows it as confirmed. A court cannot be booked twice for the same time.
- Each club sets its opening hours, how far ahead you can book, how short or long a booking can be, how many upcoming bookings you can hold there, and how long before the start you can cancel free of charge (shown with the booking).
- You can cancel a booking until it starts. Once it has started, only the club can change or cancel it.
- If you do not turn up, the club can record it.
- A club can cancel a booking, for example for weather or maintenance.

#### Paying

MatchSlot is free to use, for players and for clubs: there is no MatchSlot fee, subscription or payment in the app. You pay the club for a court at its desk, at the club's own price, as you would for a booking made by phone. Nothing is paid through MatchSlot.

#### Games and chat

When you post a game you choose the level, the number of players and whether you approve each person who asks to join. Before your first message, you agree to these community rules:

1. Keep it about sports. MatchSlot is for finding players, booking courts and organising games.
2. Respect others. Harassment, threats, insults and hate speech are not allowed.
3. Respect personal boundaries. Don't make unwanted romantic or sexual advances toward other players.
4. No advertising or solicitation. Do not use MatchSlot to sell products, promote services, recruit people or ask for money.
5. Respect privacy. Only use another player's contact information to arrange a game. If someone breaks these rules, report it. MatchSlot may remove messages or suspend accounts.

You can report a message, a game or a player, and block a player, from the game or from Help in the app.

#### When rules are broken

Reports are reviewed by hand by MatchSlot's administrator. Reports about someone's safety, or about content that may be unlawful, are looked at first. We cannot promise how quickly a report is reviewed; if it is urgent, also write to [matchslot.contact@gmail.com](mailto:matchslot.contact@gmail.com), and if someone is in danger, contact the emergency services first.

We can hide a message, and suspend an account: a suspended account cannot post, join or organise games or send messages until the suspension is lifted.

#### Our responsibility

We try to keep MatchSlot working and accurate, but cannot promise it is always available or free of errors. We are not responsible for a club’s decisions, a club calendar being wrong, a game that does not take place, an injury, or anything lost or damaged at a club. Nothing in these terms removes a responsibility that the law does not allow us to remove.

#### Ending your use

You can stop using MatchSlot and delete your account at any time. We can suspend or close an account that breaks these terms.

#### Changes to these terms

When we change these terms, we change the “Last updated” date at the top of this page. If a change matters, we will also tell you before it takes effect, by email to the address on your account.

Questions: [matchslot.contact@gmail.com](mailto:matchslot.contact@gmail.com)

### Delete your MatchSlot account

URL: https://matchslot.app/delete-account

#### In the app or on the website

1. Sign in with the email address on your account.
2. Open **Profile** and choose **Delete my account**.
3. Confirm. Your account is closed at once and you are signed out. This cannot be undone.

On this site you can't sign in: use the MatchSlot app (Profile → Delete my account), or e-mail us as below.

#### Without the app

Email [matchslot.contact@gmail.com](mailto:matchslot.contact@gmail.com?subject=Delete%20my%20MatchSlot%20account) from the email address on your account, with the subject “Delete my MatchSlot account”. We may ask you to confirm with a code sent to that address, so that nobody else can delete your account.

#### What happens

- We aim to finish deleting your data within 30 days of your request. Once your account is deleted, signing in with your email starts a new, empty account.
- **Deleted:** your name, phone number, email sign-in, profile photo, playing levels and sports, favourite clubs and saved playing areas, coach profile and client list, game chat messages, notifications and blocked-player list. You are taken out of the games you joined.
- **Cancelled:** your upcoming bookings and the games you organise (their players are told). If you are a coach, your upcoming lessons are cancelled and the players are told; if you take part in lessons, you are taken out of the upcoming ones and the coach is told.
- **Lessons kept without your name:** past lessons, what was recorded as paid, and lesson chat messages stay with the lesson for the coach and the other players; your messages show as from “Former member”.
- **Kept without your name:** past bookings and payments, because clubs and MatchSlot must keep them for their accounts for the period the law requires.
- **Kept for safety:** reports about content or players, as required to handle abuse, then cleared as described in the [privacy policy](https://matchslot.app/privacy).
- **Club applications:** one still open is withdrawn; your name, phone and verification details are erased from every application. The record that a club was approved, when and why, is kept without them.

Club staff: deleting your account ends your roles at the club; the club keeps its bookings and records. If you are a club's only owner, your account is closed at once and the club is hidden (no new bookings; existing bookings stay) while MatchSlot hands it to another owner; then your account is deleted. MatchSlot admins: another admin removes your role first.

### MatchSlot support

URL: https://matchslot.app/support

Questions: [matchslot.contact@gmail.com](mailto:matchslot.contact@gmail.com)

## 6. References (opened 19–20 Dec 2026)
- Google Play: [Understanding Google Play’s app-account deletion requirements](https://support.google.com/googleplay/android-developer/answer/13327111) — in-app path and a web link for deletion.
- Google Play: [Required information to create a Play Console developer account](https://support.google.com/googleplay/android-developer/answer/13628312) and [account verification](https://support.google.com/googleplay/android-developer/answer/14177239) — personal accounts give a legal name and address; the legal name and the country are shown.
- Google Play: [App testing requirements for new personal developer accounts](https://support.google.com/googleplay/android-developer/answer/14151465) — 12 testers opted in for 14 continuous days.
- Apple: [Offering account deletion in your app](https://developer.apple.com/support/offering-account-deletion-in-your-app) and [5.1.1(v)](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion) — Sign in with Apple apps should revoke tokens with the REST API.
- GDPR (EU) 2016/679: [Art. 13](https://www.legislation.gov.uk/eur/2016/679/article/13) (information to be given); Art. 3(1) territorial scope (EDPB Guidelines 3/2018).
- E-Commerce Directive 2000/31/EC, Art. 5 (provider name, geographic address, email): [EUR-Lex](https://eur-lex.europa.eu/eli/dir/2000/31/eng).
- Lebanon Law No. 81/2018: [DLA Piper summary](https://www.dlapiperdataprotection.com/?c=LB&t=law) (declaration to the Ministry of Economy and Trade, with exceptions; last reviewed by DLA Piper in 2022); [DataGuidance overview](https://www.dataguidance.com/jurisdiction/lebanon).
