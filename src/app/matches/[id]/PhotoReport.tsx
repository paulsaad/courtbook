"use client";

import { useState } from "react";
import { useDialog } from "@/components/useDialog";
import { createClient } from "@/lib/supabase/client";
import { REPORT_NOTE_MAX, REPORT_THANKS, reportPlayerPhoto } from "@/lib/gameSafety";

/**
 * "Report photo" next to a co-player whose photo this viewer can see (never on the viewer's own row, never where no
 * photo is shown). One optional note, then "Send report". The report keeps a copy of the photo for the photo
 * moderators (0101); the reported player is not told who reported them.
 */
export default function PhotoReport({ profileId, name }: { profileId: string; name: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 px-2 text-xs text-muted underline">Report photo</button>
      {open && <Sheet profileId={profileId} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function Sheet({ profileId, name, onClose }: { profileId: string; name: string | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ref = useDialog<HTMLElement>(true, onClose, { canClose: !busy });
  const title = sent ? "Report sent" : `Report ${name ?? "this player"}'s photo`;

  async function send() {
    if (busy) return;
    setBusy(true); setProblem(null);
    const p = await reportPlayerPhoto((fn, args) => createClient().rpc(fn, args), profileId, note);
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
              <p>Report this profile photo if it is inappropriate, offensive or not a real photo of a player. A moderator will review it.</p>
              <label className="flex flex-col gap-1">
                <span className="text-muted">Anything else we should know (optional)</span>
                <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, REPORT_NOTE_MAX - 20))} maxLength={REPORT_NOTE_MAX - 20} rows={3}
                  className="rounded-xl border border-grid bg-white px-3 py-2 text-base outline-none focus:border-action" />
              </label>
              {problem && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-danger">{problem}</p>}
              <button type="button" onClick={() => void send()} disabled={busy} className="rounded-xl bg-action px-4 py-3 font-medium text-white disabled:opacity-50">
                {busy ? "Sending…" : "Send report"}
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
