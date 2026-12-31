"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const WORDS: Record<string, string> = {
  club_not_ready: "Some required steps are not done yet.",
  club_not_approved: "MatchSlot has not approved this club yet.",
  reason_required: "Say why the club is hidden (players don't see it; it is kept in the club's record).",
  not_found: "Only the club's owner can publish it.",
};

/** 0150 (Paul's brief WS6): after MatchSlot approved the club once, its OWNER publishes it when every required step is
 *  done, and can hide it again with a reason. The database checks the same steps again (club_set_published). */
export default function OwnerPublish({ clubId, published, approved, ready }: { clubId: string; published: boolean; approved: boolean; ready: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [hide, setHide] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function go(p: boolean) {
    setBusy(true); setError(null);
    try {
      const { error: e } = await createClient().rpc("club_set_published", { p_club: clubId, p_published: p, p_reason: p ? null : reason });
      if (e) { setError(WORDS[e.message] ?? "Something went wrong. Please try again."); return; }
      setHide(false); router.refresh();
    } catch { setError("You seem to be offline. Nothing changed."); }
    finally { setBusy(false); }
  }
  if (!approved) return null;
  return (
    <div className="mt-4 flex flex-col gap-2 border-t border-grid pt-4" data-testid="owner-publish">
      {published ? (
        hide ? (
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-sm font-medium">Why hide the club?
              <input className="min-h-11 rounded-xl border border-grid px-3 text-[15px]" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || !reason.trim()} onClick={() => go(false)} className="inline-flex min-h-11 items-center rounded-xl border border-cedar px-4 text-sm font-semibold text-cedar">Hide from players</button>
              <button type="button" disabled={busy} onClick={() => setHide(false)} className="inline-flex min-h-11 items-center rounded-xl border border-grid px-4 text-sm">Keep published</button>
            </div>
            <p className="text-xs text-muted">Bookings already made stay valid.</p>
          </div>
        ) : <button type="button" onClick={() => setHide(true)} className="inline-flex min-h-11 w-fit items-center rounded-xl border border-grid bg-white px-4 text-sm font-semibold text-muted">Hide from players…</button>
      ) : (
        <>
          <button type="button" disabled={busy || !ready} onClick={() => go(true)} className="inline-flex min-h-12 w-fit items-center rounded-xl bg-turf px-5 text-[15px] font-semibold text-white disabled:opacity-50" data-testid="publish-club">Publish to players</button>
          {!ready && <p className="text-sm text-muted">Finish the steps above to publish.</p>}
        </>
      )}
      {error && <p role="alert" className="text-sm text-cedar">{error}</p>}
    </div>
  );
}
