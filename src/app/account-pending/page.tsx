import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { LoadError } from "@/lib/load";
import DeleteAccount from "@/app/profile/DeleteAccount";
import PendingSignOut from "./PendingSignOut";
import { PENDING_TITLE, PENDING_TEXT } from "@/lib/deletion/copy";

export const metadata = { title: "Your account's deletion · MatchSlot" };
export const dynamic = "force-dynamic";

/**
 * Draft 128 (28 Dec, Paul D1): once deletion is requested the database serves this account only its deletion status
 * and recovery. Every page that is refused comes here (lib/load.ts on the server, the browser client's fetch). Only
 * allowlisted calls are made: my_account_deletion here, then DeleteAccount's own (status, "Keep my account" while the
 * request is still reversible, closing, sign-out). An account with no request goes back to its profile; a closed one
 * is signed out by DeleteAccount, as on the profile page.
 */
export default async function AccountPending() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/profile");
  const { data, error } = await supabase.rpc("my_account_deletion");
  if (error) throw new LoadError("your account", error);
  if (data === null) redirect("/profile");
  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5 pt-16">
      <h1 className="text-[28px] font-extrabold tracking-tight">{PENDING_TITLE}</h1>
      <p className="text-sm">{PENDING_TEXT}</p>
      <DeleteAccount keptHref="/profile" account={user.id} />
      <PendingSignOut account={user.id} />
    </main>
  );
}
