"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { BOOKING_ORIGINS, NOTE_MAX, type FaultBooking, bookingRef, eligible, faultError, faultResult, feeText, noteOk, statusText } from "@/lib/platformFault";

// M1 (0125): the booking is read through admin_booking_summary (admins only), never the bookings table, whose policy
// 0126 narrows to the owner. It returns the FaultBooking shape, or null when no booking has that id.

function Summary({ b }: { b: FaultBooking }) {
  const tz = b.clubs?.timezone ?? "Asia/Beirut";
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg border border-grid p-3" data-testid="fault-summary">
      <dt className="text-muted">Club</dt><dd>{b.clubs?.name ?? "Unknown"}</dd>
      <dt className="text-muted">Court</dt><dd>{b.courts?.name ?? "Unknown"}</dd>
      <dt className="text-muted">When</dt><dd>{formatInTimeZone(new Date(b.start_at), tz, "EEE d MMM yyyy, HH:mm")}–{formatInTimeZone(new Date(b.end_at), tz, "HH:mm")}</dd>
      <dt className="text-muted">Status</dt><dd>{statusText(b.status)}</dd>
      <dt className="text-muted">MatchSlot fee</dt><dd>{feeText(b)}</dd>
      <dt className="text-muted">Booking</dt><dd className="break-all font-mono text-xs">{b.id}</dd>
    </dl>
  );
}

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
  const [booking, setBooking] = useState<FaultBooking | null>(null);
  const [checking, setChecking] = useState(false);
  // Each check gets a number; only the latest one may change the page. An answer for a reference the admin has since
  // edited is dropped, so a stale booking can never stand in for the one now typed.
  const latestCheck = useRef(0);
  const origins = typeof window === "undefined" ? [...BOOKING_ORIGINS] : [...BOOKING_ORIGINS, window.location.origin];
  const id = bookingRef(ref, origins);
  const shown = booking && booking.id === id ? booking : null;
  const ready = !!shown && eligible(shown.status) && noteOk(note);

  // Read only: what the admin is about to decide on. Nothing can be recorded without it.
  async function check() {
    if (!id) return;
    const n = ++latestCheck.current;
    const asked = id;
    setChecking(true); setMessage(null); setBooking(null);
    let res: { data: unknown; error: { message?: string } | null };
    try { res = await createClient().rpc("admin_booking_summary", { p_booking: asked }); }
    catch { res = { data: null, error: { message: "network" } }; }
    if (n !== latestCheck.current) return; // the reference changed meanwhile: this answer is not about it
    setChecking(false);
    if (res.data && (res.data as FaultBooking).id !== asked) { setMessage({ text: "Couldn't load this booking. Nothing was changed; try again.", tone: "error" }); return; }
    if (res.error) { setMessage({ text: "Couldn't load this booking. Nothing was changed; try again.", tone: "error" }); return; }
    if (!res.data) { setMessage({ text: "No booking has that reference.", tone: "error" }); return; }
    setBooking(res.data as FaultBooking);
  }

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
    setRef(""); setNote(""); setBooking(null);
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
        <input aria-label="Booking id or link" placeholder="Booking id or link (…/bookings/…)" value={ref} disabled={busy || confirming || checking}
          onChange={(e) => { latestCheck.current++; setChecking(false); setRef(e.target.value); setMessage(null); setBooking(null); setConfirming(false); }} className="rounded-lg border border-grid px-3 py-1.5" />
        {ref.trim() && !id && <p className="text-xs text-danger">Paste the booking&apos;s id, or its link on a MatchSlot address (…/bookings/…).</p>}
        {id && !shown && <button disabled={checking || busy} onClick={check} className="self-start rounded-lg border border-grid px-3 py-1.5 disabled:opacity-50">{checking ? "Checking…" : "Check booking"}</button>}
        {shown && <Summary b={shown} />}
        {shown && !eligible(shown.status) && <p className="text-xs text-danger">Only a confirmed or cancelled booking can be recorded as our fault.</p>}
        <textarea aria-label="Reason" placeholder="What went wrong on our side (kept with the record)" value={note} maxLength={NOTE_MAX} rows={2} disabled={busy || confirming}
          onChange={(e) => { setNote(e.target.value); setMessage(null); }} className="rounded-lg border border-grid px-3 py-1.5" />
        {!confirming ? (
          <button disabled={!ready || busy} onClick={() => setConfirming(true)} className="self-start rounded-lg border border-grid px-3 py-1.5 disabled:opacity-50">Record as our fault…</button>
        ) : (
          <div className="flex flex-col gap-2 rounded-lg bg-paper p-3">
            {shown && <Summary b={shown} />}
            <p>{shown?.status === "confirmed" ? "This booking will be cancelled now" : "This booking is already cancelled"}; any MatchSlot fee kept for it becomes owed back to the player, and the player is notified. This can&apos;t be undone here. Continue?</p>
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
