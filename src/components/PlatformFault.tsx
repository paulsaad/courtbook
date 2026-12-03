"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { NOTE_MAX, bookingRef, faultError, faultResult, noteOk } from "@/lib/platformFault";

/**
 * Record a booking as failed because of a problem on MatchSlot's side (0114 admin_platform_fault). Two steps: fill in,
 * then confirm what will happen. One decision per booking (the database refuses a second one), so an uncertain answer
 * is safe to retry after checking.
 */
export default function PlatformFault() {
  const router = useRouter();
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const id = bookingRef(ref);
  const ready = !!id && noteOk(note);

  async function record() {
    if (!id) return;
    setBusy(true); setMessage(null);
    let res: { data: unknown; error: { message?: string } | null };
    try { res = await createClient().rpc("admin_platform_fault", { p_booking: id, p_note: note.trim() }); }
    catch { res = { data: null, error: { message: "network" } }; }
    setBusy(false); setConfirming(false);
    if (res.error) {
      const e = faultError(res.error.message);
      setMessage({ text: e.text, tone: "error" });
      if (e.uncertain) router.refresh();
      return;
    }
    setMessage({ text: faultResult(res.data as { cancelled_now?: boolean; refund_owed?: boolean }), tone: "ok" });
    setRef(""); setNote("");
    router.refresh();
  }

  return (
    <section className="rounded-2xl border border-grid bg-white p-4" data-testid="platform-fault">
      <h2 className="mb-1 font-medium">A problem on our side</h2>
      <p className="mb-2 text-xs text-muted">
        When MatchSlot failed a player (for example the slot was given twice because of our error), record it here. A confirmed booking is cancelled now; any MatchSlot fee kept for it becomes owed back and appears under fees to refund. The player is told. One record per booking; it can&apos;t be undone here.
      </p>
      {message && <p className={`mb-2 rounded-lg px-3 py-2 text-sm ${message.tone === "ok" ? "bg-turf-soft text-turf" : "bg-red-50 text-danger"}`} role="status">{message.text}</p>}
      <div className="flex flex-col gap-2 text-sm">
        <input aria-label="Booking id or link" placeholder="Booking id or link (…/bookings/…)" value={ref} disabled={busy || confirming}
          onChange={(e) => { setRef(e.target.value); setMessage(null); }} className="rounded-lg border border-grid px-3 py-1.5" />
        {ref.trim() && !id && <p className="text-xs text-danger">Paste the booking&apos;s id or its link.</p>}
        <textarea aria-label="Reason" placeholder="What went wrong on our side (kept with the record)" value={note} maxLength={NOTE_MAX} rows={2} disabled={busy || confirming}
          onChange={(e) => { setNote(e.target.value); setMessage(null); }} className="rounded-lg border border-grid px-3 py-1.5" />
        {!confirming ? (
          <button disabled={!ready || busy} onClick={() => setConfirming(true)} className="self-start rounded-lg border border-grid px-3 py-1.5 disabled:opacity-50">Record as our fault…</button>
        ) : (
          <div className="flex flex-col gap-2 rounded-lg bg-paper p-3">
            <p>Booking <span className="font-mono">{id?.slice(0, 8)}</span>: if it is confirmed it is cancelled now, and any MatchSlot fee kept for it is owed back. The player is notified. Continue?</p>
            <div className="flex gap-3">
              <button disabled={busy} onClick={record} className="rounded-lg bg-danger px-3 py-1.5 text-white disabled:opacity-50">{busy ? "Recording…" : "Yes, record it"}</button>
              <button disabled={busy} onClick={() => setConfirming(false)} className="text-muted">Cancel</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
