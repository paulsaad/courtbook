"use client";

import { useState } from "react";
import { useDialog } from "@/components/useDialog";
import { createClient } from "@/lib/supabase/client";
import { REPORT_DANGER, REPORT_NOTE_MAX, REPORT_REASONS, REPORT_THANKS, reportCoach, type ReportReason } from "@/lib/gameSafety";

/**
 * "Report this coach" on a coach's page (never on the coach's own). A reason, an optional note, then "Send report".
 * Admins are told at once; the coach is not told who reported them.
 */
export default function CoachReport({ coachId, name }: { coachId: string; name: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 self-start px-1 text-sm text-muted underline">Report this coach</button>
      {open && <Sheet coachId={coachId} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function Sheet({ coachId, name, onClose }: { coachId: string; name: string | null; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ref = useDialog<HTMLElement>(true, onClose, { canClose: !busy });
  const title = sent ? "Report sent" : `Report ${name ?? "this coach"}`;

  async function send() {
    if (busy || !reason) return;
    setBusy(true); setProblem(null);
    // the call is written out here (not passed through), so CI's stage check reads its function and keys directly
    const p = await reportCoach((_fn, a) => createClient().rpc("report_content", { p_kind: a.p_kind, p_target: a.p_target, p_reason: a.p_reason, p_note: a.p_note }), coachId, reason, note);
    setBusy(false);
    if (p) setProblem(p); else setSent(true);
  }

  return (
    <div className="fixed inset-0 z-30 flex items-end bg-ink/45 lg:items-center lg:justify-center lg:p-6" onClick={() => { if (!busy) onClose(); }}>
      <section ref={ref} role="dialog" aria-modal="true" aria-label={title} className="sheet-enter flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-paper shadow-2xl outline-none lg:max-h-[85vh] lg:max-w-lg lg:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 pt-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="-mr-2 flex h-11 w-11 items-center justify-center text-xl text-muted">×</button>
        </div>
        <div className="flex flex-col gap-3 overflow-y-auto px-5 pt-2 text-sm" style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}>
          {sent ? (
            <>
              <p role="status">{REPORT_THANKS}</p>
              <button type="button" onClick={onClose} className="rounded-xl px-4 py-3 font-medium text-muted">Done</button>
            </>
          ) : (
            <>
              <div role="radiogroup" aria-label="Reason" className="flex flex-col gap-2">
                {REPORT_REASONS.map((r) => (
                  <button key={r.key} type="button" role="radio" aria-checked={reason === r.key} onClick={() => setReason(r.key)}
                    className={`rounded-xl border px-3 py-2 text-left ${reason === r.key ? "border-ink bg-white" : "border-grid bg-white"}`}>{r.label}</button>
                ))}
              </div>
              {reason === "danger" && <p role="note" className="rounded-lg bg-red-50 px-3 py-2 text-danger">{REPORT_DANGER}</p>}
              <label className="flex flex-col gap-1">
                <span className="text-muted">Anything else we should know (optional)</span>
                <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, REPORT_NOTE_MAX))} maxLength={REPORT_NOTE_MAX} rows={3}
                  className="rounded-xl border border-grid bg-white px-3 py-2 text-base outline-none focus:border-action" />
              </label>
              {problem && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-danger">{problem}</p>}
              <button type="button" onClick={() => void send()} disabled={busy || !reason} className="rounded-xl bg-action px-4 py-3 font-medium text-white disabled:opacity-50">{busy ? "Sending…" : "Send report"}</button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
