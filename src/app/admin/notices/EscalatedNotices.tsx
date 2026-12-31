"use client";
import { useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";

export type Escalated = { id: number; kind: string; club: string | null; starts_at: string | null; attempts: number; last_sqlstate: string | null; waiting_since: string; escalated_at: string };

const KIND: Record<string, string> = {
  booking_cancelled: "Booking cancelled", booking_changed: "Booking changed", booking_confirmed: "Booking confirmed",
  booking_unlinked: "Game lost its court", booking_moved: "Game's court moved", booking_cancelled_platform: "Cancelled (our fault)",
};
export const REASONS = [
  { key: "club_told_player", label: "The club told the player" },
  { key: "not_needed", label: "No longer needed" },
  { key: "other", label: "Other" },
] as const;
const when = (iso: string | null) => (iso ? formatInTimeZone(new Date(iso), "Asia/Beirut", "EEE d MMM HH:mm") : "not known");

/** No player names, phones or emails here: the kind, the club and the booking's time are enough to call the club. */
export default function EscalatedNotices({ initial, unavailable = false }: { initial: Escalated[]; unavailable?: boolean }) {
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState<number | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [reason, setReason] = useState<Record<number, string>>({});

  async function retry(id: number) {
    setBusy(id); setSaid(null);
    const { error } = await createClient().rpc("retry_notice_now", { p_id: id });
    setBusy(null);
    setSaid(error ? "Couldn't ask for a retry. Try again." : "It will be tried again within 15 minutes.");
  }
  async function resolve(id: number) {
    const r = reason[id];
    if (!r) { setSaid("Choose why it is resolved first."); return; }
    setBusy(id); setSaid(null);
    const { error } = await createClient().rpc("resolve_notice", { p_id: id, p_reason: r });
    setBusy(null);
    if (error) { setSaid("Couldn't resolve it. Try again."); return; }
    setRows((x) => x.filter((n) => n.id !== id));   // resolved now, or already finished: either way it no longer needs anyone
    setSaid("Resolved.");
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-5">
      <h1 className="text-[28px] font-bold">Notices not delivered</h1>
      {/* WS8 (24 Dec): the live region is always in the page, empty until there is something to say. A role="status"
          element inserted together with its text is often not announced by screen readers, and a check that looked for
          it before the server's answer arrived failed (CI 51461458442). Visually hidden while empty, so no gap. */}
      <p role="status" aria-live="polite" className={said ? "text-sm" : "sr-only"}>{said ?? ""}</p>
      {unavailable ? <p className="text-sm text-muted">Not available on this database yet.</p>
        : rows.length === 0 ? <p className="text-sm text-muted">Nothing waiting. Every notice was delivered.</p>
        : (
          <ul className="card divide-y divide-grid">
            {rows.map((n) => (
              <li key={n.id} className="flex flex-col gap-2 p-4" data-testid="escalated">
                <div className="font-semibold">{KIND[n.kind] ?? n.kind} · {n.club ?? "Unknown club"} · {when(n.starts_at)}</div>
                <div className="text-xs text-muted">{n.attempts} attempts since {when(n.waiting_since)}; last error {n.last_sqlstate ?? "none"}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy === n.id} onClick={() => void retry(n.id)} className="chip">Retry now</button>
                  <select aria-label="Why it is resolved" value={reason[n.id] ?? ""} onChange={(e) => setReason((x) => ({ ...x, [n.id]: e.target.value }))} className="rounded-lg border border-grid px-2 py-1 text-sm">
                    <option value="">Resolve because…</option>
                    {REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                  </select>
                  <button type="button" disabled={busy === n.id} onClick={() => void resolve(n.id)} className="chip text-cedar">Resolve</button>
                </div>
              </li>
            ))}
          </ul>
        )}
    </main>
  );
}
