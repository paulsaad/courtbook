"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { REASON_MIN, applyError } from "@/lib/clubApply";

export type Handover = { id: string; club_id: string; club: string; from_profile: string; status: string; created_at: string };
type Owner = { id: string; name: string | null; problem: string | null; closing: boolean };

const ERR: Record<string, string> = {
  bad_outcome: "Choose an outcome.", owner_account_closing: "That account is restricted or being closed.",
};

/** 0151: a club's only owner deleted their account. The club is hidden (no new bookings; existing ones, staff and money stay) until MatchSlot hands it to a verified new
 *  owner (found by their MatchSlot e-mail) or takes it off MatchSlot. Then the person's deletion continues by itself. */
export default function HandoversPanel({ rows, failed = false }: { rows: Handover[]; failed?: boolean }) {
  if (failed) return <p role="alert" className="mx-auto w-full max-w-3xl p-4 text-sm text-cedar">Couldn&apos;t load the club hand-overs. Reload the page.</p>;
  if (!rows.length) return null;
  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-4" aria-labelledby="ho-h">
      <h2 id="ho-h" className="text-lg font-semibold">Club hand-overs waiting ({rows.length})</h2>
      <p className="text-sm text-muted">The only owner of these clubs deleted their account. The clubs are hidden meanwhile (existing bookings stay); their deletion waits for you. A new owner publishes the club again.</p>
      {rows.map((h) => <HandoverRow key={h.id} h={h} />)}
    </section>
  );
}

function HandoverRow({ h }: { h: Handover }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [owner, setOwner] = useState<Owner | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reasonOk = reason.trim().length >= REASON_MIN;
  const ownerOk = !!owner && !owner.problem && !owner.closing;

  async function find() {
    setBusy(true); setOwner(null); setNote(null);
    try {
      const { data, error: e } = await createClient().rpc("admin_account_by_email", { p_email: email.trim() });
      if (e) { setNote(applyError(e)); return; }
      const o = data as Owner | null;
      if (!o) { setNote("No MatchSlot account with that e-mail."); return; }
      setOwner(o);
      setNote(o.closing ? "This account is restricted or being closed." : o.problem === "age_not_confirmed" ? "This account has not confirmed being 18 or over."
        : o.problem === "email_not_confirmed" ? "This account has not confirmed its e-mail address." : `${o.name ?? "This account"} will be the owner.`);
    } catch { setNote("You seem to be offline."); } finally { setBusy(false); }
  }
  async function resolve(outcome: "new_owner" | "club_hidden") {
    setBusy(true); setError(null);
    try {
      const { error: e } = await createClient().rpc("admin_resolve_ownership_handover", { p_handover: h.id, p_outcome: outcome,
        p_new_owner: outcome === "new_owner" ? owner?.id ?? null : null, p_reason: reason });
      if (e) { setError(ERR[e.message] ?? applyError(e)); return; }
      router.refresh();
    } catch { setError("You seem to be offline. Nothing changed; reload to check."); } finally { setBusy(false); }
  }

  return (
    <article className="card flex flex-col gap-2 p-4 text-sm" data-testid="handover-row">
      <h3 className="font-semibold">{h.club}</h3>
      <p className="text-muted">Since {new Date(h.created_at).toLocaleString("en-GB", { timeZone: "Asia/Beirut" })}</p>
      <label className="flex flex-col gap-1 font-medium">Reason (kept with the club&apos;s history)
        <textarea className="min-h-16 rounded-xl border border-grid p-2 text-[15px]" maxLength={600} value={reason} onChange={(e) => setReason(e.target.value)} />
        <span className="text-xs font-normal text-muted">At least {REASON_MIN} characters.</span>
      </label>
      <div className="flex gap-2">
        <input type="email" aria-label="New owner's MatchSlot e-mail" placeholder="New owner's MatchSlot e-mail" className="min-h-11 flex-1 rounded-xl border border-grid px-2 text-[15px]"
          value={email} onChange={(e) => { setEmail(e.target.value); setOwner(null); setNote(null); }} />
        <button type="button" className="btn btn-secondary" disabled={busy || !email.trim()} onClick={find}>Find</button>
      </div>
      {note && <p className={ownerOk ? "text-turf" : "text-cedar"}>{note}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" disabled={busy || !reasonOk || !ownerOk} onClick={() => resolve("new_owner")}>Hand over</button>
        <button type="button" className="btn btn-danger" disabled={busy || !reasonOk} onClick={() => resolve("club_hidden")}>Take the club off MatchSlot</button>
      </div>
      {error && <p role="alert" className="text-cedar">{error}</p>}
    </article>
  );
}
