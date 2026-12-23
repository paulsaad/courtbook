"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { CHANGE_REASONS, REJECT_REASONS, VERIFIED_BY, applyError, decisionText, type ApplicationStatus } from "@/lib/clubApply";

type Notice = { kind?: string; status: string; attempts: number; last_error: string | null; sent_at: string | null; next_attempt_at: string };
type Owner = { id: string; name: string | null; problem: string | null; closing: boolean };
type Mode = "approve" | "request_changes" | "reject";

/**
 * 0154 (Paul's acceptance, 17 Dec): one clear action per decision, no required typing.
 *  - Approve: choose how you verified the ownership (required, one tap), then Approve. A note is optional.
 *  - Ask for changes / Reject: choose a ready reason (one tap) and/or write one; the applicant reads it.
 * The administrator, the decision, its time and the verification method are recorded by the database. The decision names
 * the revision on screen, so a decision on an older view is refused. After a decision the applicant's email is sent at once
 * (best effort; the schedule retries).
 */
export default function DecisionPanel({ id, status, revision, isMine, clubSlug, decisionReason, notices, needsOwner = false }: {
  id: string; status: ApplicationStatus; revision: number; isMine: boolean; clubSlug: string | null; decisionReason: string | null; notices: Notice[];
  /** R5: the applicant is an authorised manager, so MatchSlot names the verified owner */
  needsOwner?: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("approve");
  const [check, setCheck] = useState("");
  const [preset, setPreset] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [owner, setOwner] = useState<Owner | null>(null);
  const [ownerNote, setOwnerNote] = useState<string | null>(null);
  const ownerOk = !needsOwner || (!!owner && !owner.problem && !owner.closing);
  const toMatchSlot = notices.filter((n) => !n.kind || n.kind === "club_application_submitted");
  const toApplicant = notices.filter((n) => n.kind === "club_application_decision");
  const last = toMatchSlot[toMatchSlot.length - 1];
  const sentToApplicant = toApplicant[toApplicant.length - 1];
  const text = decisionText(mode, preset, note, check);
  const ready = mode === "approve" ? !!check && ownerOk : !!text;

  async function decide() {
    setBusy(true); setError(null);
    try {
      const { error: e } = await createClient().rpc("admin_decide_club_application", { p_id: id, p_decision: mode, p_reason: text, p_revision: revision,
        p_verified_by: mode === "approve" ? check : null, p_owner: mode === "approve" && needsOwner && owner ? owner.id : null });
      if (e) { setError(applyError(e)); return; }
      // tell the applicant now (best effort; the scheduled sender retries anyway)
      await fetch("/api/admin/club-applications/notify-applicant", { method: "POST" }).catch(() => undefined);
      router.refresh();
    } catch { setError("You seem to be offline. Nothing was decided; reload to check."); }
    finally { setBusy(false); }
  }
  async function findOwner() {
    setBusy(true); setOwner(null); setOwnerNote(null);
    try {
      const { data, error: e } = await createClient().rpc("admin_account_by_email", { p_email: ownerEmail.trim() });
      if (e) { setOwnerNote(applyError(e)); return; }
      const o = data as Owner | null;
      if (!o) { setOwnerNote("No MatchSlot account with that e-mail."); return; }
      setOwner(o);
      setOwnerNote(o.closing ? "This account is restricted or being closed." : o.problem === "age_not_confirmed" ? "This account has not confirmed being 18 or over."
        : o.problem === "email_not_confirmed" ? "This account has not confirmed its e-mail address." : `${o.name ?? "This account"} will be the owner.`);
    } catch { setOwnerNote("You seem to be offline."); } finally { setBusy(false); }
  }
  async function resend() {
    setBusy(true); setError(null);
    try { const { error: e } = await createClient().rpc("admin_retry_notification", { p_application: id }); if (e) setError(applyError(e)); else router.refresh(); }
    catch { setError("You seem to be offline."); } finally { setBusy(false); }
  }
  const chip = (on: boolean) => `inline-flex min-h-11 items-center rounded-xl border px-3 text-start text-sm ${on ? "border-turf bg-turf-soft font-semibold text-turf" : "border-grid bg-white text-ink"}`;
  const deliveryLine = (n: Notice | undefined, who: string) => !n ? null
    : n.status === "sent" ? `${who}: delivered ${new Date(n.sent_at as string).toLocaleString("en-GB", { timeZone: "Asia/Beirut" })}.`
    : n.status === "dead" ? `${who}: not delivered after ${n.attempts} attempts.` : `${who}: waiting to be sent${n.attempts ? ` (attempt ${n.attempts})` : ""}.`;

  return (
    <>
      <section className="card flex flex-col gap-3 p-4" aria-labelledby="d-h">
        <h2 id="d-h" className="font-semibold">Decision</h2>
        {status !== "submitted" ? (
          <>
            <p className="text-sm">{status === "approved" ? (needsOwner ? "Approved. The owner you named owns the club; the applicant (an authorised manager) is its manager." : "Approved. The applicant owns the club.") : status === "rejected" ? "Not approved." : status === "changes_requested" ? "Changes requested. The applicant can edit and send it again." : "Withdrawn by the applicant."}</p>
            {decisionReason && <p className="rounded-xl bg-paper p-3 text-sm">{decisionReason}</p>}
            {clubSlug && <Link href={`/admin/clubs/${clubSlug}`} className="text-sm font-semibold text-turf underline">Open the club</Link>}
          </>
        ) : isMine ? (
          <p className="text-sm text-cedar">This is your own application. Another admin must decide it.</p>
        ) : (
          <>
            <div role="radiogroup" aria-label="Decision" className="grid grid-cols-3 gap-2">
              {([["approve", "Approve"], ["request_changes", "Ask for changes"], ["reject", "Reject"]] as const).map(([m, l]) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => { setMode(m); setPreset(""); setError(null); }} className={chip(mode === m)}>{l}</button>
              ))}
            </div>
            {mode === "approve" ? (
              <>
                <fieldset className="flex flex-col gap-1.5 text-sm"><legend className="mb-1 font-medium">How you verified the ownership (required)</legend>
                  <div className="flex flex-wrap gap-2">
                    {VERIFIED_BY.map((c) => <button key={c.value} type="button" role="radio" aria-checked={check === c.value} onClick={() => setCheck(c.value)} className={chip(check === c.value)}>{c.label}</button>)}
                  </div>
                </fieldset>
                {needsOwner && (
                  <div className="flex flex-col gap-1.5 text-sm">
                    <label htmlFor="owner-email" className="font-medium">The club&apos;s verified owner (the applicant is an authorised manager and joins as manager)</label>
                    <div className="flex gap-2">
                      <input id="owner-email" type="email" className="min-h-11 flex-1 rounded-xl border border-grid px-2 text-[15px]" placeholder="Owner's MatchSlot e-mail"
                        value={ownerEmail} onChange={(e) => { setOwnerEmail(e.target.value); setOwner(null); setOwnerNote(null); }} />
                      <button type="button" disabled={busy || !ownerEmail.trim()} onClick={findOwner} className="btn btn-secondary">Find</button>
                    </div>
                    {ownerNote && <p className={ownerOk ? "text-turf" : "text-cedar"} data-testid="owner-note">{ownerNote}</p>}
                  </div>
                )}
              </>
            ) : (
              <fieldset className="flex flex-col gap-1.5 text-sm"><legend className="mb-1 font-medium">Reason (the applicant reads it)</legend>
                <div className="flex flex-col gap-2">
                  {(mode === "reject" ? REJECT_REASONS : CHANGE_REASONS).map((r) => <button key={r} type="button" role="radio" aria-checked={preset === r} onClick={() => setPreset(preset === r ? "" : r)} className={chip(preset === r)}>{r}</button>)}
                </div>
              </fieldset>
            )}
            <label className="flex flex-col gap-1 text-sm font-medium">{mode === "approve" ? "Note (optional)" : "Your own words (optional)"}
              <textarea className="min-h-16 rounded-xl border border-grid p-2 text-[15px]" maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {mode === "approve" && <p className="text-xs text-muted">Approving creates the club (unpublished) or takes the claimed one, and makes {needsOwner ? "the owner you named its owner and the applicant its manager" : "the applicant its owner"}. The applicant is told by email and in their activity.</p>}
            <button type="button" disabled={busy || !ready} onClick={decide} data-testid={mode === "approve" ? "approve" : mode}
              className={`btn ${mode === "reject" ? "btn-danger" : mode === "approve" ? "btn-primary" : "btn-secondary"} min-h-12`}>
              {busy ? "Saving…" : mode === "approve" ? (needsOwner ? "Approve: named owner, applicant as manager" : "Approve: applicant becomes owner") : mode === "reject" ? "Reject" : "Ask for changes"}
            </button>
          </>
        )}
        {error && <p role="alert" className="text-sm text-cedar">{error}</p>}
      </section>
      <section className="card flex flex-col gap-2 p-4 text-sm" aria-labelledby="n-h">
        <h2 id="n-h" className="font-semibold">Emails</h2>
        {!last && !sentToApplicant ? <p className="text-muted">None for this application.</p> : (
          <>
            {last && <p>{deliveryLine(last, "To MatchSlot")}</p>}
            {last?.last_error && last.status !== "sent" && <p className="text-muted">Last error: {last.last_error}</p>}
            {sentToApplicant && <p>{deliveryLine(sentToApplicant, "To the applicant")}</p>}
            {sentToApplicant?.last_error && sentToApplicant.status !== "sent" && <p className="text-muted">Last error: {sentToApplicant.last_error}</p>}
            {(last?.status === "dead" || sentToApplicant?.status === "dead") && <button type="button" disabled={busy} onClick={resend} className="btn btn-secondary">Send again</button>}
          </>
        )}
      </section>
    </>
  );
}
