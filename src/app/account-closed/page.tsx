import Link from "next/link";
import { APPLE_STOP_USING, CLOSED_TITLE, CLOSED_TEXT, HANDOVER_TEXT } from "@/lib/deletion/copy";

export const metadata = { title: "Your account is closed · MatchSlot" };

/**
 * M2 (0086): shown after "Delete my account" (D5). The person is already signed out. It never says the data has been
 * deleted: processing may still be running, may be retried later, or (held accounts) waits for a review.
 *
 * 0112: `?apple=1` (set by the closing page for an account that used Sign in with Apple, unless the revocation was
 * confirmed): how to remove MatchSlot from the Apple ID. The flag only adds those instructions; it reveals nothing.
 */
export default async function AccountClosed({ searchParams }: { searchParams: Promise<{ apple?: string; handover?: string }> }) {
  const { apple, handover } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5 pt-16">
      <h1 className="text-[28px] font-extrabold tracking-tight">{CLOSED_TITLE}</h1>
      <p className="text-sm">{CLOSED_TEXT}</p>
      {handover === "1" && <p className="text-sm" data-testid="handover-text">{HANDOVER_TEXT}</p>}
      {apple === "1" && <p className="text-sm font-semibold" data-testid="apple-stop-using">{APPLE_STOP_USING}</p>}
      <p className="text-sm text-muted">
        Questions? See <Link href="/delete-account" className="font-semibold text-turf">what happens to your data</Link>.
      </p>
      <Link href="/" className="btn btn-secondary self-start">Back to MatchSlot</Link>
    </main>
  );
}
