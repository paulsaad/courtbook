"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { applyError, type ApplicationStatus } from "@/lib/clubApply";

const CHECKS = [
  { value: "official_page_code", label: "Code seen on the club's official page" },
  { value: "club_phone_callback", label: "Called the club's public number" },
  { value: "registration_number", label: "Registration number checked" },
  { value: "in_person", label: "Met in person" },
  { value: "other", label: "Other (say how in the reason)" },
];
type Notice = { status: string; attempts: number; last_error: string | null; sent_at: string | null; next_attempt_at: string };

/** Approve, ask for changes or reject — with a reason the applicant sees, and (to approve) how ownership was verified.
 *  The decision names the revision on screen, so a decision on an older view is refused by the database. */
export default function DecisionPanel({ id, status, revision, isMine, clubSlug, decisionReason, notices }: {
  id: string; status: ApplicationStatus; revision: number; isMine: boolean; clubSlug: string | null; decisionReason: string | null; notices: Notice[];
}) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [check, setCheck] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = notices[notices.length - 1];

  async function decide(decision: "approve" | "reject" | "request_changes") {
    setBusy(true); setError(null);
    try {
      const { error: e } = await createClient().rpc("admin_decide_club_application", { p_id: id, p_decision: decision, p_reason: reason, p_revision: revision, p_verified_by: decision === "approve" ? check || null : null });
      if (e) { setError(applyError(e)); return; }
      router.refresh();
    } catch { setError("You seem to be offline. Nothing was decided; reload to check."); }
    finally { setBusy(false); }
  }
  async function resend() {
    setBusy(true); setError(null);
    try { const { error: e } = await createClient().rpc("admin_retry_notification", { p_application: id }); if (e) setError(applyError(e)); else router.refresh(); }
    catch { setError("You seem to be offline."); } finally { setBusy(false); }
  }

  return (
    <>
      <section className="card flex flex-col gap-3 p-4" aria-labelledby="d-h">
        <h2 id="d-h" className="font-semibold">Decision</h2>
        {status !== "submitted" ? (
          <>
            <p className="text-sm">{status === "approved" ? "Approved." : status === "rejected" ? "Not approved." : status === "changes_requested" ? "Waiting for the applicant's changes." : "Withdrawn by the applicant."}</p>
            {decisionReason && <p className="rounded-xl bg-paper p-3 text-sm">{decisionReason}</p>}
            {clubSlug && <Link href={`/admin/clubs/${clubSlug}`} className="text-sm font-semibold text-turf underline">Open the club</Link>}
          </>
        ) : isMine ? (
          <p className="text-sm text-cedar">This is your own application. Another admin must decide it.</p>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-sm font-medium">Reason (the applicant sees it)
              <textarea className="min-h-24 rounded-xl border border-grid p-2 text-[15px]" maxLength={600} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <fieldset className="flex flex-col gap-1.5 text-sm"><legend className="mb-1 font-medium">To approve: how you verified the ownership</legend>
              {CHECKS.map((c) => <label key={c.value} className="flex items-center gap-2"><input type="radio" name="check" checked={check === c.value} onChange={() => setCheck(c.value)} />{c.label}</label>)}
            </fieldset>
            <p className="text-xs text-muted">Approving creates the club (unpublished) or takes the claimed one, and makes the applicant its owner. The owner sets it up and publishes it.</p>
            <div className="flex flex-col gap-2">
              <button type="button" disabled={busy || !reason.trim() || !check} onClick={() => decide("approve")} className="btn btn-primary" data-testid="approve">Approve</button>
              <button type="button" disabled={busy || !reason.trim()} onClick={() => decide("request_changes")} className="btn btn-secondary">Ask for changes</button>
              <button type="button" disabled={busy || !reason.trim()} onClick={() => decide("reject")} className="btn btn-danger">Reject</button>
            </div>
          </>
        )}
        {error && <p role="alert" className="text-sm text-cedar">{error}</p>}
      </section>
      <section className="card flex flex-col gap-2 p-4 text-sm" aria-labelledby="n-h">
        <h2 id="n-h" className="font-semibold">Email to MatchSlot</h2>
        {!last ? <p className="text-muted">None for this application.</p> : (
          <>
            <p>{last.status === "sent" ? `Delivered ${new Date(last.sent_at as string).toLocaleString("en-GB", { timeZone: "Asia/Beirut" })}.` : last.status === "dead" ? `Not delivered after ${last.attempts} attempts.` : last.attempts ? `Not delivered yet (${last.attempts} attempt${last.attempts === 1 ? "" : "s"}); next try ${new Date(last.next_attempt_at).toLocaleString("en-GB", { timeZone: "Asia/Beirut" })}.` : "Waiting to be sent."}</p>
            {last.last_error && last.status !== "sent" && <p className="text-muted">Last error: {last.last_error}</p>}
            {last.status === "dead" && <button type="button" disabled={busy} onClick={resend} className="btn btn-secondary">Send again</button>}
          </>
        )}
      </section>
    </>
  );
}
