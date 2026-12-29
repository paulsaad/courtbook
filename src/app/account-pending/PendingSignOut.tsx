"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { forgetDeskWalkInsOnSignOut } from "@/app/staff/[slug]/walkInRequest";
import { ACCOUNT_CHANGED_AFTER, SESSION_UNKNOWN } from "@/lib/deletion/copy";

/**
 * Sign out on /account-pending, as on the app's screen: every other page (and so every other Sign out button) leads back
 * here. This browser only, and only the account the page was opened for: if another one has signed in since (another
 * tab), it is left alone. The deletion request goes on either way.
 */
export default function PendingSignOut({ account }: { account: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function signOut() {
    setBusy(true); setError(null);
    const supabase = createClient();
    try {
      const now = await supabase.auth.getSession();
      if (now.error) throw now.error;
      const id = now.data.session?.user?.id ?? null;
      if (id && id !== account) { setBusy(false); setError(ACCOUNT_CHANGED_AFTER); return; }
      if (id) {
        forgetDeskWalkInsOnSignOut();
        await supabase.auth.signOut({ scope: "local" });
        if ((await supabase.auth.getSession()).data.session) throw new Error("still signed in");
      }
      window.location.assign("/");
    } catch { setBusy(false); setError(SESSION_UNKNOWN); }
  }
  return (
    <div className="flex flex-col gap-2">
      <button type="button" disabled={busy} onClick={() => void signOut()} className="btn btn-signout">Sign out</button>
      {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
    </div>
  );
}
