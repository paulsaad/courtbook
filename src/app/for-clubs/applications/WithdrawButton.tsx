"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { applyError } from "@/lib/clubApply";

export default function WithdrawButton({ id }: { id: string }) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true); setError(null);
    try {
      const { error: e } = await createClient().rpc("club_application_withdraw", { p_id: id });
      if (e) { setError(applyError(e)); return; }
      router.refresh();
    } catch { setError("You seem to be offline. Nothing changed."); }
    finally { setBusy(false); setAsk(false); }
  }
  if (!ask) return <button type="button" onClick={() => setAsk(true)} className="inline-flex min-h-11 items-center rounded-xl border border-grid bg-white px-4 text-sm font-semibold text-muted">Withdraw</button>;
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      Withdraw this application?
      <button type="button" disabled={busy} onClick={go} className="inline-flex min-h-11 items-center rounded-xl border border-cedar px-3 font-semibold text-cedar">Withdraw</button>
      <button type="button" disabled={busy} onClick={() => setAsk(false)} className="inline-flex min-h-11 items-center rounded-xl border border-grid px-3">Keep</button>
      {error && <span role="alert" className="text-cedar">{error}</span>}
    </span>
  );
}
