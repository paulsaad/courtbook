"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * 0164 (Paul, 21 Dec): an admin sees a player's full phone number only for a real case, with a written reason, and every
 * such read is recorded (admin_player_contact → admin_support_access). Here the case is the unfinished account deletion
 * on this board. The board itself shows only the last 3 digits.
 */
const MIN = 10;
const MAX = 300;
const ERR: Record<string, string> = {
  contact_reason_required: `Write why you need the number (${MIN} to ${MAX} characters).`,
  contact_no_case: "This deletion is finished or no longer open: the number can't be shown.",
  contact_no_account: "This account no longer exists.",
  forbidden: "Admins only, and not for your own account.",
};

export default function ShowNumber({ subject }: { subject: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [number, setNumber] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const why = reason.trim();

  async function show() {
    setBusy(true); setError(null);
    try {
      const { data, error: e } = await createClient().rpc("admin_player_contact",
        { p_profile: subject, p_purpose: "account_deletion", p_reason: why });
      if (e) setError(Object.entries(ERR).find(([k]) => e.message.includes(k))?.[1] ?? "That did not work. Try again.");
      else setNumber(((data as { phone: string | null }[] | null) ?? [])[0]?.phone ?? "No number on this account.");
    } catch { setError("That did not work. Try again."); }
    setBusy(false);
  }

  if (number) return <p className="text-sm">Number: <b>{number}</b> <span className="text-muted">(this view is recorded)</span></p>;
  if (!open) return <button type="button" className="btn btn-secondary self-start" onClick={() => setOpen(true)}>Show full number</button>;
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm">
        Why do you need the number? Every view is recorded with your reason.
        <input className="input" value={reason} maxLength={MAX} onChange={(ev) => setReason(ev.target.value)} />
      </label>
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary" disabled={busy || why.length < MIN} onClick={show}>{busy ? "Working…" : "Show number"}</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setOpen(false); setReason(""); setError(null); }}>Cancel</button>
      </div>
      {error && <p role="alert" className="text-sm text-cedar">{error}</p>}
    </div>
  );
}
