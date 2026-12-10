"use client";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { acceptInvite, type TeamState } from "../staff/[slug]/team/actions";

export default function AcceptInvite() {
  // the #fragment, read in the browser only (null while rendering on the server)
  const token = useSyncExternalStore(() => () => {}, () => window.location.hash.slice(1), () => null);
  const [s, setS] = useState<TeamState>(null);
  const [busy, setBusy] = useState(false);
  // once answered, the answer stays (the token was taken out of the address bar after use)
  if (s?.ok) return <p role="status" className="mt-3 text-turf">{s.ok}</p>;
  if (token === null) return null;
  if (!token && !s) return <p className="mt-3 text-muted">This link has no invitation in it. Ask the club to send it again.</p>;
  return (
    <div className="mt-3 space-y-3">
      <p className="text-muted">A club invited you to work in its MatchSlot workspace. Accept with the account you will use at the club; the club then confirms it is you.</p>
      {!s?.ok && <button disabled={busy} onClick={async () => { setBusy(true); setS(await acceptInvite(token)); setBusy(false); history.replaceState(null, "", "/club-invite"); }}
        className="h-11 rounded-lg bg-turf px-4 font-semibold text-white disabled:opacity-60">{busy ? "Accepting…" : "Accept the invitation"}</button>}
      {s?.ok && <p role="status" className="text-turf">{s.ok}</p>}
      {s?.error && <p role="alert" className="text-danger">{s.error} {s.error.startsWith("Sign in") && <Link href="/login?next=/club-invite" className="underline">Sign in</Link>}</p>}
    </div>
  );
}
