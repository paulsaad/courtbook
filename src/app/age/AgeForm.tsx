"use client";

import { forgetDeskWalkInsOnSignOut } from "@/app/staff/[slug]/walkInRequest";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/types";
import { LegalLinks } from "@/components/legal";
import { FullLogo } from "@/components/Brand";

/**
 * The question and the two answers. Website visual design v1 (approved 4 Dec): the sign-in's split screen with the full
 * approved logo; "Signed in as … Sign out" on every setup step; the legal links.
 * "Under 18" records nothing: no answer is saved (confirm_age is called only for "yes"). The sign-in account itself (the
 * email address) is not removed by this answer: it stays until the person deletes it, which the page says, with the way
 * to do it (Profile, Delete my account; not behind the 18+ gate).
 */
export default function AgeForm({ next, email = null }: { next: string; email?: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [under, setUnder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true); setError(null);
    const { error } = await createClient().rpc("confirm_age", { p_is_18_or_over: true, p_via: "web" });
    if (error) { setBusy(false); setError(friendlyError(error.message)); return; }
    router.replace(next);
    router.refresh();
  }

  const signedInAs = (
    <form action="/auth/signout" method="post" onSubmit={forgetDeskWalkInsOnSignOut} className="text-[14px] text-muted">
      {email ? <>Signed in as <span className="font-medium text-ink">{email}</span> · </> : null}Not you?{" "}
      <button className="min-h-11 font-semibold text-cedar underline-offset-2 hover:underline">Sign out</button>
    </form>
  );

  return (
    <main className="flex min-h-screen flex-col lg:-mt-16 lg:grid lg:grid-cols-2">
      <section className="flex flex-col items-center justify-center gap-5 border-b-[3px] border-signature bg-night px-6 pb-7 pt-10 text-center text-white lg:border-b-0 lg:px-14 lg:py-16">
        <FullLogo size={420} tone="dark" className="w-[200px] lg:w-[400px]" />
      </section>
      <section className="flex flex-1 flex-col px-6 py-7 lg:justify-center lg:px-14">
        {under ? (
          <div className="mx-auto flex w-full max-w-[420px] flex-col gap-4">
            <h1 className="text-[26px] font-bold tracking-[-0.02em] lg:text-[30px]">Accounts are for ages 18 and over</h1>
            <p className="text-[15px] leading-relaxed text-muted lg:text-[16px]">You can&apos;t book courts, join games or chat with this account. We did not record this answer. The account you signed in with (your email address) stays until you delete it.</p>
            <form action="/auth/signout" method="post" onSubmit={forgetDeskWalkInsOnSignOut}><button className="btn btn-signout">Sign out</button></form>
            <button type="button" onClick={() => setUnder(false)} className="min-h-11 text-[15px] font-semibold text-turf">I answered by mistake</button>
            <Link href="/profile#account" className="flex min-h-11 items-center justify-center text-[15px] font-semibold text-danger">Delete my account</Link>
            <LegalLinks current="/delete-account" className="justify-center" />
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-[420px] flex-col gap-4">
            <h1 className="text-[26px] font-bold tracking-[-0.02em] lg:text-[30px]">Are you 18 or over?</h1>
            <p className="text-[15px] leading-relaxed text-muted lg:text-[16px]">To book courts, join games and chat, you need to be 18 or over. We ask once and keep only your answer and when you gave it, not your date of birth.</p>
            <button type="button" onClick={confirm} disabled={busy} className="btn btn-primary">{busy ? "Saving…" : "Yes, I am 18 or over"}</button>
            <button type="button" onClick={() => setUnder(true)} disabled={busy} className="btn btn-secondary">No, I am under 18</button>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            {signedInAs}
            {/* as the app (#234): an account that has not answered can still delete itself; the question is unchanged */}
            <Link href="/profile#account" className="self-center text-[14px] font-semibold text-danger">Delete my account</Link>
            <LegalLinks current="/delete-account" className="justify-center" />
          </div>
        )}
      </section>
    </main>
  );
}
