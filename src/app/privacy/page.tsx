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
        can see it, how long it is kept, and what you can do about it. MatchSlot is run by{" "}
        <Pending kind="decision">[operator: name of the company that runs MatchSlot]</Pending>, of{" "}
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
          <li><b>Your profile photo</b>, only if you add one. Our server keeps a new small copy (256 × 256 pixels) and
            discards the file you chose, with its location and other details. You can change or remove it at any time. A
            new photo is checked by our photo moderators before anyone else can see it.{" "}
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
          <li>Today you pay the club at its desk, and nothing is paid through MatchSlot. Where a booking has a payment
            record, it holds the amount, any fee, its status and the payment provider’s reference.{" "}
            <Pending kind="proposed">When payment in the app is introduced, card details will be handled by the payment
            provider and never seen or stored by MatchSlot. The provider will be named here before that starts.</Pending></li>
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
            its town and your name. The decision is taken only on our signed-in admin page.</li>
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
          <li>The app does not ask for access to your contacts, camera or microphone. If you add a profile photo, you choose
            one picture in your phone’s own photo picker; the app does not read the rest of your photo library.</li>
          <li>We show no advertising, use no advertising or analytics trackers, do not track you across other apps or
            websites, and do not sell information about you.</li>
        </ul>
      </Section>

      <Section id="who-sees" title="Who can see what">
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Other players</b> see the name of a game’s organiser, the game’s details, and how many have joined. Only
            the players in a game see each other’s names and that game’s chat. Other players never see your email address
            or phone number through MatchSlot.</li>
          <li><b>Your profile photo</b>, if you add one, is seen by you and by the organiser and accepted players of a
            game you share (not a cancelled one), until 30 days after that game. Never by someone you blocked or who
            blocked you, and never in public lists or search. A new photo is first seen only by you and our photo
            moderators; until they approve it, other players see your previous photo or your initials. If someone
            reports you, a copy is kept with the report for our moderators.</li>
          <li><b>A club’s staff</b> see your name and phone number (if you gave one) for your bookings at that club
            only.</li>
          <li><b>Anyone</b> can see whether a court is free or busy, but not who booked it.</li>
          <li><b>A club application</b> is seen only by you and by MatchSlot’s administrators. Once a club is approved and
            its owner publishes it, the club’s own details (name, address, phone, hours and courts) are public. Your
            verification details are never shown on the club’s page.</li>
          <li><b>MatchSlot’s administrators</b> can see what is needed to run the service, handle reports, and process
            deletion requests.</li>
          <li><b>Our service providers</b> process data for us: Supabase (database and sign-in, hosted in Frankfurt,
            Germany), Vercel (website, Frankfurt), Resend (sending our emails, such as sign-in codes), Google (Gmail, which carries our notice of a new club application to our administrator), Google (Google sign-in if you use it), Apple
            (Sign in with Apple), Sentry (error reports), and Expo (delivering app updates).{" "}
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
            hold. The report itself (its kind, reason, dates and decision) is kept without this text.{" "}
            <Pending kind="decision">No latest date for clearing, and no period for keeping the report itself, is
            promised until a retention policy is approved and can be enforced.</Pending></li>
          <li>Notes written by administrators while handling reports and suspensions are cleared the same way once
            the note itself is 180 days old (counted from when it was written, not from when the report closed). They
            are kept while their report is open or under a legal hold, and while a suspension they concern is still
            in force.</li>
          <li>Your profile photo is deleted when you remove it, and hidden at once and then deleted when your account is
            deleted. A copy kept with a report follows that report’s rules above. A photo that is not approved is
            deleted at once. We keep a record of each approval decision (which photo version, approved or not, a reason
            code, the moderator and the time, but not the image), also after your account is deleted.{" "}
            <Pending kind="legal">How long the decision record is kept, and when it is anonymised (photo moderation
            review).</Pending></li>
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
            <Pending kind="legal">The rights that apply under Lebanese law and how quickly we answer.</Pending></li>
        </ul>
      </Section>

      <Section id="age" title="Age">
        <p>MatchSlot is for people aged 18 and over. We ask once, before you book, join a game or chat.{" "}
          <Pending kind="proposed">If we learn that an account belongs to someone under 18, we will close it.</Pending></p>
      </Section>

      <Section id="security" title="Security">
        <p>Everything between your device and MatchSlot travels encrypted. Access rules in our database decide who can
          read or change each piece of information, so players, club staff and administrators each see only what their
          role allows.</p>
      </Section>

      <Section id="changes" title="Changes to this policy">
        <p><Pending kind="proposed">If we change this policy in a way that matters, we will tell you in the app before the
          change takes effect, and update the date at the top.</Pending></p>
      </Section>
    </LegalPage>
  );
}
