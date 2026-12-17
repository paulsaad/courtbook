"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { STATE_LABEL } from "@/lib/club/onboarding";
import { friendlyError } from "@/lib/types";

/**
 * WS5 (0.9.0, draft 0153): a club's onboarding as the database computes it — its state, every required and
 * recommended item, and MatchSlot's two decisions (approve with a reason; publish or hide with a reason). Replaces the
 * 0081 "Ready for players?" panel when club_onboarding_status exists.
 */
export type OnboardingRow = { state: string; section: string; item: string; required: boolean; ok: boolean; detail: string | null };

const SECTION_LABEL: Record<string, string> = {
  identity: "Club identity", hours: "Opening hours", courts: "Courts and sports", prices: "Prices", rules: "Booking rules",
  staff: "Staff and owner", payment: "Payment", photos: "Photos", other: "Other",
};
const SECTIONS = ["identity", "photos", "courts", "hours", "prices", "rules", "staff", "payment", "other"];
const ITEM_LABEL: Record<string, string> = {
  name: "Name", location: "Town, address or map link, and the exact map point", contact: "Contact phone", hours: "Opening hours",
  courts: "At least one active court", prices: "A price for every court, day and start time", prices_unambiguous: "No overlapping prices",
  staff: "A desk account", payment: "Payment at the desk", owner: "First owner (assigned by MatchSlot)",
  cancellation: "Cancellation cut-off", grid: "Booking grid and lengths", description: "Description", photos: "Photos",
  facilities: "Facilities confirmed", sports: "Sports", weekly_schedule: "Weekly schedule", special_dates: "Special dates",
};
const ERRORS: Record<string, string> = {
  club_not_approved: "MatchSlot has to approve this club before it can be published.",
  club_not_ready: "A required item is missing: see the list above.",
  owner_must_publish: "This club was hidden because no owner could run it. Only its owner can publish it again.",
  reason_required: "Write the reason first.",
  user_not_found: "No MatchSlot account uses that email. Ask the owner to sign up first.",
  owner_exists: "This club already has an owner. A change of owner is a transfer.",
};
const message = (m: string) => ERRORS[Object.keys(ERRORS).find((k) => m.includes(k)) ?? ""] ?? friendlyError(m);

export default function ClubOnboarding({ clubId, rows, isAdmin }: { clubId: string; rows: OnboardingRow[]; isAdmin: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [email, setEmail] = useState("");
  const state = rows[0]?.state ?? "draft";
  const missing = rows.filter((r) => r.required && !r.ok);
  // each call names its function literally (the stage-compat checker reads them; a wrapper taking a name would hide it)
  async function call(send: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true); setError(null);
    const { error } = await send();
    setBusy(false);
    if (error) { setError(message(error.message)); return; }
    setReason(""); setEmail(""); router.refresh();
  }
  const reasonBox = (label: string) => (
    <label className="flex flex-col gap-1 text-sm">
      <span>{label}</span>
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className="min-h-11 rounded-xl border border-grid px-3" />
    </label>
  );
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-grid bg-white p-4" aria-labelledby="onboarding">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="onboarding" className="font-medium">Onboarding</h2>
        <span className="text-sm font-semibold" data-state={state}>{STATE_LABEL[state] ?? state}</span>
      </div>
      {missing.length > 0 && <p className="text-sm">Still required: {missing.map((r) => ITEM_LABEL[r.item] ?? r.item).join(", ")}.</p>}
      {SECTIONS.filter((s) => rows.some((r) => r.section === s)).map((s) => (
        <div key={s}>
          <h3 className="text-sm font-medium text-muted">{SECTION_LABEL[s] ?? s}</h3>
          <ul className="mt-1 flex flex-col gap-1 text-sm">
            {rows.filter((r) => r.section === s).map((r) => (
              <li key={r.item} className="flex gap-2">
                <span aria-hidden className={r.ok ? "text-turf" : r.required ? "text-danger" : "text-muted"}>{r.ok ? "✓" : r.required ? "✗" : "○"}</span>
                <span>
                  <span className="sr-only">{r.ok ? "Done: " : r.required ? "Missing, required: " : "Not yet, recommended: "}</span>
                  {ITEM_LABEL[r.item] ?? r.item}
                  {!r.required && <span className="text-muted"> (recommended)</span>}
                  {r.detail ? <span className="text-muted">: {r.detail}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {isAdmin && rows.some((r) => r.item === "owner" && r.required && !r.ok) && (
        <div className="flex flex-col gap-2 border-t border-grid pt-3">
          <p className="text-sm">Assign the first owner only after confirming who legitimately owns the club. Their account must exist.</p>
          <label className="flex flex-col gap-1 text-sm"><span>Owner&apos;s account email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-11 rounded-xl border border-grid px-3" /></label>
          {reasonBox("How you confirmed the owner (for example: contract signed, met in person)")}
          <button disabled={busy || !email.trim() || !reason.trim()} onClick={() => call(() => createClient().rpc("admin_set_club_owner_by_email", { p_club: clubId, p_email: email, p_reason: reason }))}
            className="min-h-11 rounded-xl bg-action px-4 font-medium text-white disabled:opacity-50">Assign first owner</button>
        </div>
      )}
      {isAdmin && state === "ready_for_review" && (
        <div className="flex flex-col gap-2 border-t border-grid pt-3">
          {reasonBox("Why MatchSlot approves this club (for example: contract signed, owner met in person)")}
          <button disabled={busy || !reason.trim()} onClick={() => call(() => createClient().rpc("admin_approve_club", { p_club: clubId, p_reason: reason }))}
            className="min-h-11 rounded-xl bg-action px-4 font-medium text-white disabled:opacity-50">Approve this club</button>
        </div>
      )}
      {isAdmin && (state === "approved" || state === "unpublished") && (
        <button disabled={busy} onClick={() => call(() => createClient().rpc("admin_set_club_published", { p_club: clubId, p_published: true }))}
          className="min-h-11 rounded-xl bg-action px-4 font-medium text-white disabled:opacity-50">Publish to players</button>
      )}
      {isAdmin && state === "published" && (
        <div className="flex flex-col gap-2 border-t border-grid pt-3">
          {reasonBox("Why hide it (bookings already made stay valid)")}
          <button disabled={busy || !reason.trim()} onClick={() => call(() => createClient().rpc("admin_set_club_published", { p_club: clubId, p_published: false, p_reason: reason }))}
            className="min-h-11 rounded-xl border border-grid px-4 font-medium disabled:opacity-50">Hide from players</button>
        </div>
      )}
      {!isAdmin && state !== "published" && <p className="text-sm text-muted">MatchSlot approves the club once; its owner then publishes it from Set-up when every required item is done.</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </section>
  );
}
