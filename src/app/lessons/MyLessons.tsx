"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/types";
import { fmtDay, fmtTime, paidLabel, usd } from "@/lib/coaching";

export type MyLesson = { lesson_id: string; starts_at: string; ends_at: string; kind: string; sport: string; status: string; coach_id: string; coach_name: string | null;
  place_club: string | null; place_text: string | null; price_usd: number; paid_usd: number };

export default function MyLessons({ rows, now }: { rows: MyLesson[]; now: number }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function run(fn: () => PromiseLike<{ data: unknown; error: { message: string } | null }>, ok: (d: unknown) => string) {
    setBusy(true); setMsg(null);
    const { data, error } = await fn();
    setBusy(false);
    setMsg(error ? { ok: false, text: friendlyError(error.message) } : { ok: true, text: ok(data) });
    if (!error) router.refresh();
  }
  return (
    <>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-turf-soft text-turf" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      {rows.length === 0 ? <p className="card p-4 text-muted">No lessons. A coach who adds you as a client can link you with a code.</p> : (
        <ul className="flex flex-col gap-2" data-testid="my-lessons">
          {rows.map((l) => {
            const start = new Date(l.starts_at), end = new Date(l.ends_at), future = end.getTime() > now;
            return (
              <li key={l.lesson_id} className={`card flex flex-col gap-1 p-4 ${l.status === "cancelled" ? "opacity-60" : ""}`}>
                <b>{fmtDay(start)} · {fmtTime(start)}–{fmtTime(end)}</b>
                <span>{l.kind === "group" ? "Group lesson" : "Lesson"} with {l.coach_name ?? "your coach"}{l.place_club || l.place_text ? ` · ${l.place_club ?? l.place_text}` : ""}</span>
                <span className="text-sm text-muted">{usd(l.price_usd)} · {paidLabel(Number(l.price_usd), Number(l.paid_usd))}{l.status === "cancelled" ? " · Cancelled" : ""}</span>
                {future && l.status === "scheduled" && <button type="button" className="self-start text-sm underline" disabled={busy}
                  onClick={() => run(() => createClient().rpc("leave_lesson", { p_lesson: l.lesson_id }), () => "You left the lesson; your coach was told.")}>Leave this lesson</button>}
              </li>
            );
          })}
        </ul>
      )}
      <form className="card flex flex-wrap items-end gap-2 p-4" onSubmit={(e) => { e.preventDefault(); run(() => createClient().rpc("accept_coach_client_link", { p_code: code }), (d) => `Linked to ${(d as { coach?: string })?.coach ?? "your coach"}. Their lessons with you appear here.`); }}>
        <label className="flex flex-1 flex-col gap-1 text-sm">Code from your coach<input className="min-h-11 rounded-xl border border-grid px-3 font-mono uppercase" maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <button type="submit" disabled={busy || code.trim().length < 8} className="min-h-11 rounded-xl bg-action px-4 font-medium text-white disabled:opacity-50">Link</button>
      </form>
    </>
  );
}
