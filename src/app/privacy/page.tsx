import Link from "next/link";
import { LegalPage, Pending, Section } from "@/components/legal";
import { CONTACT_EMAIL, LEGAL_STATUS } from "@/lib/legal";

/**
 * M5: the privacy policy. Public (no sign-in, nothing read about the visitor), linked from sign-in, profile, the 18+
 * question, the deletion page and the apps; it is the URL given to both app stores.
 * Every unmarked statement describes what the code does today; the evidence for each is in docs/m5/privacy-evidence.md.
 * Marked items (Pending) are not final. Do not add a commitment here without the evidence or a decision behind it.
 */
export const metadata = {
  title: "Privacy policy · MatchSlot",
  robots: LEGAL_STATUS === "draft" ? { index: false, follow: false } : undefined,
};

export default function PrivacyPage() {
  return (
    <LegalPage
      path="/privacy"
      title="Privacy policy"
      intro={<p>
        This explains what MatchSlot collects when you use the website or the MatchSlot app on iPhone or Android, why, who
        can see it, how long it is kept, and what you can do about it. MatchSlot is run by Paul Saad personally, of{" "}
        <Pending kind="decision">[postal address]</Pending>. You can reach us at <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-turf">{CONTACT_EMAIL}</a>.
      </p>}
    >
      <Section id="collect" title="What we collect and why">
        <h3 className="font-semibold">Your account</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Email address</b>, to sign you in. You sign in with a code we email you, with Google, or with Apple on iPhone.
            If you use Google or Apple, our sign-in service keeps the details they send for that sign-in, such as your
            email address and, from Google, your name. We never receive a password from you.</li>
          <li><b>Your name</b>, so a club knows who booked and the players in your games know who you are.</li>
          <li><b>Phone number</b>, only if you add one. The club you book with can see it, to reach you about the booking.</li>
          <li><b>Your sports and playing level</b>, which you choose yourself, to match you with suitable games.</li>
          <li><b>Your profile photo</b>, only if you add one. Before a new photo is published, a reduced copy (at most
            640 × 640 pixels) is checked automatically for inappropriate content by Google Cloud Vision (see “Who can see
            what”); no person reviews it first. A photo that passes is published at once: our server keeps a new small
            copy (256 × 256 pixels) and discards the file you chose, with its location and other details. A photo that
            does not pass, or that cannot be checked at that moment, is not stored. We also keep when you accepted the
            photo rules, and the times of your uploads for one day, to limit uploads to 10 an hour. You can change or
            remove your photo at any time.{" "}
            <Pending kind="legal">Wording and legal basis to be confirmed (profile-photo privacy review).</Pending></li>
          <li><b>Your answer to “Are you 18 or over?”</b>, with when and where you gave it (app or website). We keep
            nothing else about your age.</li>
          <li>When you accepted the community rules, and your choice about game alerts by email (we do not send these
            emails at present).</li>
          <li><b>Where you play and your favourite clubs</b>, if you save them: up to 10 areas, the area you last browsed,
            and up to 50 favourite clubs, kept on your account so they appear on every device you sign in on. You can
            change or remove them at any time, and they are deleted with your account.</li>
        </ul>

        <h3 className="mt-2 font-semibold">Bookings and payments</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>For each booking: the club, court, date and time, price, how it was made, and whether it was kept,
            cancelled or missed.</li>
          <li>Notes a club&apos;s staff write about a booking (for example “paid half by phone”). Only that club&apos;s staff see
            them, never the player. Their text is erased 400 days after the booking ends, and at once if the player
            deletes their account.</li>
          <li>MatchSlot is free: there is no MatchSlot fee, subscription or payment in the app. You pay the club at its desk,
            and nothing is paid through MatchSlot. When the club records your payment at the desk, MatchSlot keeps the
            amount and its status with the booking, for the club&apos;s accounts. MatchSlot never receives card details.</li>
        </ul>

        <h3 className="mt-2 font-semibold">Games and chat</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>Games you post or join: the club, time, level range, your note, join requests and who took part.</li>
          <li>Messages you send in a game’s chat. A message you delete is removed for everyone; if someone had already
            reported it, the report keeps its copy until that copy is cleared (see “How long we keep it”). You can also
            remove a finished game from your own list.</li>
        </ul>

        <h3 className="mt-2 font-semibold">Safety and support</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>Players you block.</li>
          <li>Reports you make about a message, a game, a player, a coach or a club, with a copy of what was reported, and the problems and
            suggestions you send us from the app.</li>
          <li>What our moderators decide about a report and any note they add, and any suspension of an account.</li>
          <li>Your account deletion request, if you make one: when and how you asked, and its progress.</li>
        </ul>

        <h3 className="mt-2 font-semibold">Coaches and club staff</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>If you are a coach: your coach profile, including the price, description and WhatsApp number you choose to
            show to signed-in players.</li>
          <li>If you apply to be listed as an independent coach: your application (sports, levels, town, description,
            price, and a WhatsApp number if you add one) and its history: when it was sent, changed and decided, by whom,
            and the reason given. Before you can send it, we check that your email address is verified and that you
            answered that you are 18 or over. We email a short notice to MatchSlot’s administrator when you send it, and
            email you the decision and any reason.</li>
          <li>If you are a listed coach: what you add to your coach profile (your lesson offers and prices,
            qualifications, your own working hours and days off), and your client list: each client’s name, and the
            phone number and notes you choose to write. A client can link their MatchSlot account to your list with a
            one-time code you give them; we keep only a scrambled form of the code, and it expires after 72 hours.</li>
          <li><b>Lessons</b>: the sport, time and place (a club, or a place the coach describes), a court booking linked to
            it, who takes part, the price agreed, what the coach records as paid (the amount, and cash, transfer or
            other), and attendance. Lessons are paid between player and coach, not through MatchSlot; MatchSlot only
            keeps what the coach records.</li>
          <li>Messages sent in a lesson’s chat.</li>
          <li><b>Lesson requests</b>: when you ask a coach for a lesson, the coach, the lesson you chose, the day, time and
            place, the price shown, your note if you write one, when you sent it, and what happened to it (waiting,
            accepted, declined with the reason the coach chose, withdrawn, or no answer in time). We count the requests
            you send to slow down repeated requests. Nothing is paid through MatchSlot.</li>
          <li>If you work at a club: your staff role, the bookings, blocks and changes you make, and the photos you upload
            for the club.</li>
        </ul>

        <h3 className="mt-2 font-semibold">If you register a club</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>Your application: the club’s name, country, sports, description, address, map point, phone, email, website
            or social page, your name, phone, your role at the club, how you chose to show that you represent it (for
            example a code posted on the club’s official page, the page where you posted it, or a note).</li>
          <li>Its history: when it was saved, sent, changed and decided, by whom, and the reason given for a decision.
            This is how we check that a club is run by the people who register it.</li>
          <li>When you send an application, we email a short notice to MatchSlot’s administrator with the club’s name,
            its town and your name. The decision is taken only on our signed-in admin page, and we email you the
            decision and any reason.</li>
        </ul>

        <h3 className="mt-2 font-semibold">Error reports and server records</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>When something goes wrong, the website and the app send an error report so we can fix it. A report holds
            the kind of error, where it happened in our code, the page or screen (with names, numbers and codes taken
            out of its address), the app version, and the device type and system version. The text of an error is left
            out unless it is one of our own fixed messages or an error code. Reports carry no name, account, email
            address or network address.</li>
          {/* Keep this item until Sentry's location inference is switched off AND a staging report is checked without it
              (docs/m5/sentry-location-change.md). Decided 23 Nov: prepare the change; not executed. */}
          <li>For reports from the app, Sentry (the service that receives them) works out an approximate location
            (country and city) from the connection. It does not keep the network address itself.</li>
          <li>If the app crashes in the phone’s own code rather than in ours, the phone’s part of Sentry builds the
            report itself. Such a report also carries a random identifier for this installation of the app (not linked
            to your account), the phone’s language and time zone, technical state such as memory, storage and battery,
            and the system’s own error message, which our filtering does not reach.</li>
          <li>When the app checks for an update, Expo (the service that delivers app updates) receives a random
            identifier for this installation of the app. We never receive it, and it is not linked to your account.</li>
          <li>Our hosting and database providers keep ordinary server records, including network (IP) addresses, for
            security and to fix problems.</li>
        </ul>

        <h3 className="mt-2 font-semibold">Notifications</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>Only if you allow notifications on your phone: the app registers the phone with our server, so we can tell
            you about your bookings, games, messages, lessons and account. We keep a random identifier for this
            installation of the app, the delivery address Expo gives your phone (a push token), whether it is an
            iPhone or an Android phone, the app version, when the app last checked in, and which kinds of notice you
            chose to get. A notification says only what kind of thing happened (for example “You have a new
            message.”), never the message itself; you open the app to read it. You can turn notifications off in the
            app’s notification settings or in your phone’s settings, and signing out removes the phone from your
            account. A phone that has not checked in for 30 days gets no more notifications, and its record is deleted
            automatically after 90 days without a check-in. Delivery records are deleted after 7 days.</li>
        </ul>

        <h3 className="mt-2 font-semibold">On your device</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li>The app keeps your sign-in in the phone’s secure storage. The website keeps your sign-in in cookies and
            remembers the area and sport you last chose in your browser.</li>
          <li><b>Near me</b> is optional. Only when you tap it, the app or the website asks your phone or browser for your
            approximate position, rounds it to about a kilometre and uses it on your device to sort clubs by distance.
            It is never sent to us or stored; we only remember, on your device, that you chose Near me. If you say no,
            you choose an area instead.</li>
        </ul>
      </Section>

      <Section id="not-collected" title="What we do not do">
        <ul className="list-disc space-y-1 pl-5">
          <li>We never ask for your precise location or track it in the background, and your position never reaches us
            (Near me stays on your device, see above). The only location information we receive is the approximate
            location (country and city) that Sentry works out for app error reports, described under “Error reports and
            server records”.</li>
          <li><b>The app’s map</b> is drawn from map images that your phone downloads directly from OpenFreeMap, an
            independent free map service (see “Who can see what”). Like any website, it receives your network (IP)
            address and which area is on screen; when Near me centres the map, that area shows roughly where you are.
            MatchSlot does not send it your position, your account or what you book.</li>
          <li>The app does not ask for access to your contacts or microphone. It asks to use the camera only when you
            choose to take your profile photo with it, and uses it only for that picture: the picture is not saved to
            your phone’s photo library, and the app’s temporary copies are deleted once the upload is over or you
            cancel. If you choose a photo instead, you pick one picture in your phone’s own photo picker; the app does
            not read the rest of your photo library. Older versions of the app have no camera option.</li>
          <li>We show no advertising, use no advertising or analytics trackers, do not track you across other apps or
            websites, and do not sell information about you.</li>
        </ul>
      </Section>

      <Section id="who-sees" title="Who can see what">
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Other players</b> see the name of a game’s organiser, the game’s details, and how many have joined. Only
            the players in a game see each other’s names and that game’s chat. Other players never see your email address
            or phone number through MatchSlot.</li>
          <li><b>Your profile photo</b>, if you add one, is seen by you; by the organiser and accepted players of a game
            you share (not a cancelled one), until 30 days after that game; and by the coach and players of a lesson you
            share (not a cancelled one), until 30 days after that lesson. If you are a listed coach, your photo is part
            of your coach profile and signed-in players see it there. Never by someone you blocked or who blocked you.
            Other than a listed coach’s, a photo is never shown in public lists or search. If someone reports you, a copy
            is kept with the report for our moderators.</li>
          <li><b>Coaching</b>: a listed coach’s profile (name, photo, description, sports, levels, town, prices and
            lesson offers, qualifications, working hours, days off in the next 30 days, clubs, and the WhatsApp number if
            they show it) is seen by signed-in players. A coach application is seen only by you and by MatchSlot’s
            administrators. A coach sees their own client list and lessons. A player who has linked their account sees
            their own lessons, with the coach’s name, the price and what was recorded as paid. A lesson’s chat, with the
            name of each sender, is seen by its coach and the players taking part. A lesson request is seen only by the
            player who sent it and the coach it was sent to: the coach sees the player’s name, the lesson, the time,
            the place and the note. When the coach accepts, the player becomes one of the coach’s clients (with their
            name) and the lesson appears for both.</li>
          <li><b>A club’s staff</b> see your name and phone number (if you gave one) for your bookings at that club
            only.</li>
          <li><b>Anyone</b> can see whether a court is available or booked, but not who booked it.</li>
          <li><b>A club application</b> is seen only by you and by MatchSlot’s administrators. Once a club is approved and
            its owner publishes it, the club’s own details (name, address, phone, hours and courts) are public. Your
            verification details are never shown on the club’s page.</li>
          <li><b>MatchSlot’s administrators</b> can see what is needed to run the service, handle reports, and process
            deletion requests.</li>
          <li><b>Our service providers</b> process data for us: Supabase (database and sign-in, hosted in Frankfurt,
            Germany), Vercel (website, Frankfurt), Resend (sending our emails, such as sign-in codes), Google (Gmail, which carries our emails about club and coach applications, to our administrator and to the person who applied), Google (Google sign-in if you use it), Google Cloud Vision (the automatic check of new profile photos: it receives the reduced copy of the photo, not your name or account), Apple
            (Sign in with Apple), Sentry (error reports), Expo (delivering app updates and notifications), and Apple and Google, which carry notifications to iPhones and Android phones.{" "}
            <Pending kind="legal">Confirm the list, where each provider processes data, and the wording on transfers
            outside Lebanon.</Pending></li>
          <li><b>OpenFreeMap</b> (openfreemap.org) supplies the app’s map images. It is not our service provider: your
            phone asks it for the images directly. Its own privacy notice (openfreemap.org/privacy) says that its access
            logs do not keep IP addresses, that its error logs may keep the IP address and the address requested, how
            long it keeps its logs, that it uses no cookies, and that it may deliver the images through Cloudflare. The list of clubs and the club page work without the map.{" "}
            <Pending kind="legal">Confirm how to describe an independent service the phone contacts directly.</Pending></li>
          <li><Pending kind="legal">When the law requires us to share information, for example with a court or the
            police.</Pending></li>
        </ul>
      </Section>

      <Section id="how-long" title="How long we keep it">
        <ul className="list-disc space-y-1 pl-5">
          <li>Your account and what belongs to it are kept while your account exists.</li>
          <li>An unpaid booking hold expires after a few minutes.</li>
          <li>Reports: once a report has been closed for 180 days, the copy of the reported content and the note
            written by the person who reported it are due to be cleared. Clearing does not run on a timer: it runs
            each time anyone files a new report and each time an administrator opens the reports page, so this text
            can stay for some time after the 180 days. It is never cleared while the report is open or under a legal
            hold. The report itself (its kind, reason, dates and decision) is kept without this text. We do not yet
            promise a latest date for clearing, or a period after which the report itself is deleted.</li>
          <li>Notes written by administrators while handling reports and suspensions are cleared the same way once
            the note itself is 180 days old (counted from when it was written, not from when the report closed). They
            are kept while their report is open or under a legal hold, and while a suspension they concern is still
            in force.</li>
          <li>Your profile photo is deleted when you remove it, and hidden at once and then deleted when your account is
            deleted. A copy kept with a report follows that report’s rules above. A photo that does not pass the
            automatic check is never stored. Photos approved by a moderator before automatic checking began have a record
            of that decision (which photo version, approved or not, a reason code, the moderator and the time, but not the
            image), kept also after your account is deleted. Google Cloud Vision checks the photo as it arrives and does
            not store it: under Google’s terms for this kind of check, the image is processed in memory and not written to
            disk.{" "}
            <Pending kind="legal">How long the decision record is kept, and when it is anonymised (photo moderation
            review).</Pending></li>
          <li>Coaching: when a coach’s account is closed or suspended, their future lessons are cancelled and the players
            are told; when a player’s account is closed or suspended, they are taken out of future lessons and the coach
            is told. Past lessons and their payment records are kept. Lesson requests still waiting are withdrawn when the
            player’s account is closed or suspended, and declined (“Coach unavailable”) when the coach’s is; a request
            gets no answer after 24 hours or once its lesson time starts. Lesson requests are deleted when the account
            of the player or of the coach is deleted; we have not yet set a period after which other past requests are
            deleted. If a coach’s account is deleted, their client list
            is deleted and their lessons and amounts are kept without names. If a client’s account is deleted, the coach
            keeps the lessons and amounts, with the client shown as “Former client” and no phone number or notes. Lesson
            chat messages are kept with the lesson; a message whose sender’s account is deleted shows “Former member”. We
            have not yet set a period after which past lessons, their payment records, lesson chats and decided coach
            applications are deleted; until we do, they are kept as described here.</li>
          <li>A club application is kept while your account exists. If you delete your account, an application still
            open is withdrawn, and the personal and verification details in every application you made are erased. The
            record that a decision was taken, when and why, is kept, so the club’s ownership can still be explained.</li>
          <li>If you delete your account, we delete or anonymise your data as described on{" "}
            <Link href="/delete-account" className="font-semibold text-turf">Delete your account</Link>.{" "}
            <Pending kind="legal">How long past bookings and payment records are kept without your name, and how long
            server records are kept.</Pending></li>
        </ul>
      </Section>

      <Section id="choices" title="Your choices and rights">
        <ul className="list-disc space-y-1 pl-5">
          <li>Change your name, phone number, sports and level in your profile at any time.</li>
          <li>Delete your own chat messages, block players, and remove finished games from your list.</li>
          <li>Delete your account in the app or on the website (Profile → Delete my account), or by email: see{" "}
            <Link href="/delete-account" className="font-semibold text-turf">Delete your account</Link>.</li>
          <li>Ask us at {CONTACT_EMAIL} for a copy of your information or to correct it.{" "}
            <Pending kind="legal">The rights that apply (under Lebanese law, and under the GDPR if it applies because
            MatchSlot is run from Sweden), how quickly we answer, and where you can complain.</Pending></li>
        </ul>
      </Section>

      <Section id="age" title="Age">
        <p>MatchSlot is for people aged 18 and over. We ask once, before you book, join a game or chat.{" "}
          If we learn that an account belongs to someone under 18, we will close it.</p>
      </Section>

      <Section id="security" title="Security">
        <p>Everything between your device and MatchSlot travels encrypted. Access rules in our database decide who can
          read or change each piece of information, so players, club staff and administrators each see only what their
          role allows.</p>
      </Section>

      <Section id="changes" title="Changes to this policy">
        <p>When we change this policy, we change the “Last updated” date at the top of this page. If a change matters, we
          will also tell you before it takes effect, by email to the address on your account.</p>
      </Section>
    </LegalPage>
  );
}
