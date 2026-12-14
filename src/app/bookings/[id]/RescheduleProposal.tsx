"use client";
/**
 * WS6 (15 Dec): the club's proposed new time, on the player's booking page (draft 0149). The page keeps showing the
 * ORIGINAL time until the server answers "accepted"; after any answer the page is read again from the server.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { decisionText, readAccept, readDecline, settle, statusText, type Decision, type Proposal } from "@/lib/reschedule090";

export default function RescheduleProposal({ proposal: p, tz }: { proposal: Proposal; tz: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Decision | null>(null);
  const [now] = useState(() => Date.now());
  const t = (iso: string) => formatInTimeZone(new Date(iso), tz, "EEE d MMM · HH:mm");
  const hm = (iso: string) => formatInTimeZone(new Date(iso), tz, "HH:mm");
  const money = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;
  const open = p.status === "open" && Date.parse(p.expires_at) > now && result === null;
  async function run(f: () => Promise<Decision>) { setBusy(true); const d = await f(); setResult(d); setBusy(false); router.refresh(); }
  return (
    <section data-testid="reschedule-proposal" aria-labelledby="rp-title" className="flex flex-col gap-3 rounded-2xl border-2 border-cedar bg-card p-4">
      <h2 id="rp-title" className="font-semibold">{open ? `${p.club_name} proposes another time` : "The club's proposal"}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="text-sm">
          <p className="text-xs text-subtle">Your booking now</p>
          <p>{t(p.from_start)}–{hm(p.from_end)}</p>
          <p className="text-muted">{p.from_court} · {money(p.current_price)}</p>
        </div>
        <div className="text-sm">
          <p className="text-xs text-subtle">Proposed</p>
          <p className="font-semibold">{t(p.to_start)}–{hm(p.to_end)}</p>
          <p className="text-muted">{p.to_court} · {money(p.price)}{p.price !== p.current_price ? " (price changes)" : ""}</p>
        </div>
      </div>
      {open ? (
        <>
          <p className="text-xs text-muted">Your booking stays as it is until you accept. The proposed time isn&apos;t held for you: if someone books it first, nothing changes. Open until {t(p.expires_at)}.</p>
          <button type="button" disabled={busy} className="btn btn-primary"
            onClick={() => { if (window.confirm(`Move your booking?\n\nTo ${t(p.to_start)}–${hm(p.to_end)}, ${p.to_court}, ${money(p.price)}.`)) void run(() => settle(() => createClient().rpc("accept_reschedule", { p_proposal: p.proposal_id }), readAccept)); }}>
            {busy ? "Sending…" : "Accept the new time"}
          </button>
          <button type="button" disabled={busy} className="btn btn-secondary"
            onClick={() => { if (window.confirm("Decline the proposal?\n\nYour booking stays as it is.")) void run(() => settle(() => createClient().rpc("decline_reschedule", { p_proposal: p.proposal_id }), readDecline)); }}>
            Keep my booking
          </button>
        </>
      ) : result === null ? <p className="text-sm">{statusText(p)}</p> : null}
      {result && <p role="alert" className="text-sm font-semibold">{decisionText(result)}</p>}
    </section>
  );
}
