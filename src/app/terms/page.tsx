import Link from "next/link";
import { LegalPage, Pending, Section } from "@/components/legal";
import { COMMUNITY_RULES } from "@/lib/types";
import { CONTACT_EMAIL, LEGAL_STATUS } from "@/lib/legal";

/**
 * M5: the terms of use. Public (no sign-in). Every unmarked rule below is one the website, apps and database already
 * apply (evidence: docs/m5/privacy-evidence.md, section "Terms"); marked items (Pending) are not final.
 * The community rules are the ones players accept before their first chat message (src/lib/types.ts), shown verbatim.
 */
export const metadata = {
  title: "Terms of use · MatchSlot",
  robots: LEGAL_STATUS === "draft" ? { index: false, follow: false } : undefined,
};

export default function TermsPage() {
  return (
    <LegalPage
      path="/terms"
      title="Terms of use"
      intro={<p>
        These terms apply when you use the MatchSlot website or app. MatchSlot is run by Paul Saad personally.
        By creating an account or using MatchSlot,
        you agree to these terms. How we handle your information is in the{" "}
        <Link href="/privacy" className="font-semibold text-turf">privacy policy</Link>.
      </p>}
    >
      <Section id="what" title="What MatchSlot is">
        <p>MatchSlot lets you book courts at sports clubs, find other players and organise games, and lets clubs run their
          calendar. <b>The courts and everything that happens at a club are the club’s.</b> A booking is an arrangement
          between you and the club. Lessons are an arrangement between you and the coach. A coach can schedule and record them in MatchSlot, but you pay the coach directly, not through MatchSlot.</p>
        <p>MatchSlot is available in Lebanon.</p>
      </Section>

      <Section id="closed-test" title="During the closed test">
        <p>Until MatchSlot opens to the public, an invited group of testers is testing the app. This section applies only
          to that test and will be removed when MatchSlot opens to the public.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>The test app uses a separate test copy of MatchSlot, not the public service.</li>
          <li>Clubs with “(test)” in their name, the demo club marked as not a real venue, and coaches whose profile says “Test
            coach for MatchSlot’s closed test” are invented for the test. They are not real venues or people.</li>
          <li>A booking or game at a test club is a simulation: no court is reserved, no coach is engaged and nothing is
            paid.</li>
          <li>Your own account and what you do in the test are real personal information, handled as the{" "}
            <Link href="/privacy" className="font-semibold text-turf">privacy policy</Link> describes.</li>
        </ul>
      </Section>

      <Section id="account" title="Your account">
        <ul className="list-disc space-y-1 pl-5">
          <li>You must be 18 or over. We ask before you book, join a game or chat.</li>
          <li>Use your own name and true details. You are responsible for what is done with your account.</li>
          <li>You can delete your account at any time: see{" "}
            <Link href="/delete-account" className="font-semibold text-turf">Delete your account</Link>.</li>
        </ul>
      </Section>

      <Section id="bookings" title="Bookings and cancellation">
        <ul className="list-disc space-y-1 pl-5">
          <li>A booking is confirmed when MatchSlot shows it as confirmed. MatchSlot is designed to prevent two confirmed
            bookings of the same court at overlapping times.</li>
          <li>Each club sets its opening hours, how far ahead you can book, how short or long a booking can be, how many
            upcoming bookings you can hold there, and how long before the start you can cancel free of charge (shown with
            the booking).</li>
          <li>You can cancel a booking until it starts. Once it has started, only the club can change or cancel it.</li>
          <li>If you do not turn up, the club can record it.</li>
          <li>A club can cancel a booking, for example for weather or maintenance.</li>
        </ul>
      </Section>

      <Section id="paying" title="Paying">
        <p>MatchSlot is free to use, for players and for clubs: there is no MatchSlot fee, subscription or payment in the
          app. You pay the club for a court at its desk, at the club&apos;s own price, as you would for a booking made by phone.
          Nothing is paid through MatchSlot.</p>
      </Section>

      <Section id="games" title="Games and chat">
        <p>When you post a game you choose the level, the number of players and whether you approve each person who asks
          to join. Before your first message, you agree to these community rules:</p>
        <ol className="list-decimal space-y-1 pl-5">{COMMUNITY_RULES.map((r) => <li key={r}>{r}</li>)}</ol>
        <p>Rule 4 does not stop coaches and clubs from offering their lessons and courts through MatchSlot’s own coach
          and club features: coach profiles and lesson offers, club pages and bookings.</p>
        <p>You can report a message, a game or a player, and block a player, from the game or from Help in the app.</p>
      </Section>

      <Section id="moderation" title="When rules are broken">
        <p>Reports are reviewed by hand by MatchSlot&apos;s administrator. Reports about someone&apos;s safety, or about content
          that may be unlawful, are looked at first. We cannot promise how quickly a report is reviewed; if it is urgent,
          also write to <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-turf">{CONTACT_EMAIL}</a>, and if
          someone is in danger, contact the emergency services first.</p>
        <p>We can hide a message, and suspend an account: a suspended account cannot post, join or organise games or send
          messages until the suspension is lifted.</p>
      </Section>

      <Section id="responsibility" title="Our responsibility">
        <p>We try to keep MatchSlot working and accurate, but cannot promise it is always available or
          free of errors. We are not responsible for a club’s decisions, a club calendar being wrong, a game that does not
          take place, an injury, or anything lost or damaged at a club. Nothing in these terms removes a responsibility
          that the law does not allow us to remove.</p>
      </Section>

      <Section id="ending" title="Ending your use">
        <p>You can stop using MatchSlot and delete your account at any time. We can suspend or close an account that
          breaks these terms.</p>
      </Section>

      <Section id="changes" title="Changes to these terms">
        <p>When we change these terms, we change the “Last updated” date at the top of this page. If a change matters, we
          will also tell you before it takes effect, by email to the address on your account.</p>
      </Section>
    </LegalPage>
  );
}
