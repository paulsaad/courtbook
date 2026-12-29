import Link from "next/link";
import { LegalLinks } from "@/components/legal";
import { CONTACT_EMAIL } from "@/lib/legal";

export const metadata = { title: "Support · MatchSlot" };

/**
 * The public support page (the App Store "Support URL"; docs/m5/store-package.md, E5). Works without signing in.
 * Only what already exists: the contact address the legal pages give, and the legal pages. No other contact channel
 * and no response time are promised here until one exists and is decided.
 */
export default function SupportPage() {
  return (
    <main id="main" lang="en" dir="ltr" translate="no" className="mx-auto flex min-h-screen max-w-md flex-col gap-5 p-5 pt-12 md:max-w-2xl lg:max-w-[720px]">
      <Link href="/" className="text-sm text-muted">‹ MatchSlot</Link>
      <h1 className="text-[28px] font-extrabold tracking-tight">MatchSlot support</h1>
      <p className="text-[15px]">
        Questions: <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-turf">{CONTACT_EMAIL}</a>
      </p>
      <LegalLinks />
    </main>
  );
}
