import Link from "next/link";
import { LegalLinks, LegalStatusNotice, Pending } from "@/components/legal";
import { CONTACT_EMAIL, LEGAL_STATUS } from "@/lib/legal";
import { isLegalSurface } from "@/lib/siteSurface";

// Same draft/final behaviour as /privacy and /terms: not indexed while draft (the page stays public; only search
// engines are asked to skip it), indexable once final.
export const metadata = {
  title: "Delete your MatchSlot account",
  robots: LEGAL_STATUS === "draft" ? { index: false, follow: false } : undefined,
};

/**
 * M2: the public page app stores link to ("how to delete your account and data"). Works without signing in, for
 * people who no longer have the app.
 * LAUNCH REQUIREMENTS (master checklist M2): (1) the processing time and the retention wording below are provisional
 * until the legal review (L6) and are shown marked (Pending) until then; (2) no confirmation email is sent yet (needs the CourtBook sender, M5) — do not promise
 * one here until it exists.
 */
const CONTACT = CONTACT_EMAIL;

export default function DeleteAccountInfo() {
  return (
    <main lang="en" dir="ltr" translate="no" className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5 pt-12">
      <Link href="/" className="text-sm text-muted">‹ MatchSlot</Link>
      <h1 className="text-[28px] font-extrabold tracking-tight">Delete your MatchSlot account</h1>
      {/* As on /privacy and /terms: the draft notice, or once final the date (the app's release gate requires it). */}
      <LegalStatusNotice />

      <section className="card p-4">
        <h2 className="font-bold">In the app or on the website</h2>
        <ol className="mt-2 list-decimal space-y-1 ps-5 text-sm">
          <li>Sign in with the email address on your account.</li>
          <li>Open <b>Profile</b> and choose <b>Delete my account</b>.</li>
          <li>Confirm. Your account is closed at once and you are signed out. This cannot be undone.</li>
        </ol>
        {/* Paul (16 Dec): on the legal-only site (matchslot.app before launch) there is no sign-in or profile page, so the
            page points to the app and to e-mail instead of a link that would only lead to /support */}
        {isLegalSurface()
          ? <p className="mt-3 text-sm" data-testid="legal-only-delete">On this site you can&apos;t sign in: use the MatchSlot app (Profile → Delete my account), or e-mail us as below.</p>
          : <p className="mt-3 text-sm"><Link href="/profile" className="font-semibold text-turf">Go to your profile</Link></p>}
      </section>

      <section className="card p-4">
        <h2 className="font-bold">Without the app</h2>
        <p className="mt-2 text-sm">
          Email <a href={`mailto:${CONTACT}?subject=Delete%20my%20MatchSlot%20account`} className="font-semibold text-turf">{CONTACT}</a> from
          the email address on your account, with the subject “Delete my MatchSlot account”. We may ask you to confirm with
          a code sent to that address, so that nobody else can delete your account.
        </p>
      </section>

      <section className="card p-4">
        <h2 className="font-bold">What happens</h2>
        <ul className="mt-2 list-disc space-y-1 ps-5 text-sm">
          <li><Pending kind="legal">We aim to finish deleting your data within 30 days of your request.</Pending> Once your account is deleted, signing in with your email starts a new, empty account.</li>
          <li><b>Deleted:</b> your name, phone number, email sign-in, playing levels and sports, favourite clubs and saved playing areas, coach profile, chat messages,
            lesson requests (sent or received), notifications and blocked-player list. You are taken out of the games you joined.</li>
          <li><b>Cancelled:</b> your upcoming bookings, under the club’s normal cancellation rules, and the games you organise
            (their players are told).</li>
          <li><b>Kept without your name:</b> past bookings and payments, because clubs and MatchSlot must keep them for their
            accounts <Pending kind="legal">for the period the law requires</Pending>; refunds already owed to you are still paid.</li>
          <li><b>Kept for safety:</b> reports about content or players, as required to handle abuse, then cleared on schedule.</li>
          <li><b>Club applications:</b> one still open is withdrawn; your name, phone and verification details are erased
            from every application. The record that a club was approved, when and why, is kept without them.</li>
        </ul>
      </section>
      <p className="text-sm text-muted">Club staff: deleting your account ends your roles at the club; the club keeps its
        bookings and records. If you are a club&apos;s only owner, your account is closed at once and the club is hidden
        (no new bookings; existing bookings stay) while MatchSlot hands it to another owner; then your account is deleted. MatchSlot
        admins: another admin removes your role first.</p>
      <LegalLinks current="/delete-account" />
    </main>
  );
}
