"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/types";

/** Approve, ask for changes or decline; a note is required for the last two (the applicant reads it). */
export default function CoachDecision({ id, revision }: { id: string; revision: number }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function decide(decision: "approve" | "request_changes" | "reject") {
    setBusy(true); setError(null);
    const { error } = await createClient().rpc("admin_decide_coach_application", { p_id: id, p_decision: decision, p_reason: note, p_revision: revision });
    setBusy(false);
    if (error) { setError(friendlyError(error.message)); return; }
    router.refresh();
  }
  return (
    <div className="flex flex-col gap-2 border-t border-grid pt-3">
      <label className="flex flex-col gap-1 text-sm">Note to the applicant <span className="text-muted">(needed to ask for changes or decline)</span>
        <textarea className="rounded-xl border border-grid px-3 py-2" rows={2} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => decide("approve")} className="min-h-11 rounded-xl bg-action px-4 font-medium text-white disabled:opacity-50">Approve and list</button>
        <button type="button" disabled={busy} onClick={() => decide("request_changes")} className="min-h-11 rounded-xl border border-grid px-4 disabled:opacity-50">Ask for changes</button>
        <button type="button" disabled={busy} onClick={() => decide("reject")} className="min-h-11 rounded-xl border border-grid px-4 text-danger disabled:opacity-50">Decline</button>
      </div>
    </div>
  );
}
