"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtDay, fmtTime, usd } from "@/lib/coaching";
import { decideRequest, DECLINE_REASONS, effectiveStatus, type LessonRequest, type RpcClient } from "@/lib/lessonRequests";

/**
 * 0163 (development): requests players sent this coach. Accept creates the lesson (the server re-checks the request's
 * expiry, the coach's current hours and days off, and that no other lesson overlaps); Decline needs one of the three
 * reasons the player sees. Only waiting requests are listed; answered and lapsed ones are the player's to see.
 */
export default function CoachRequests({ rows, now, blocked, client }: { rows: LessonRequest[]; now: number; blocked: boolean; client?: RpcClient }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [declining, setDeclining] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = rows.filter((r) => effectiveStatus(r, now) === "pending");
  if (waiting.length === 0) return null;
  async function decide(r: LessonRequest, accept: boolean, reason: string | null) {
    setBusy(r.id); setMsg(null);
    const res = await decideRequest(client ?? (createClient() as unknown as RpcClient), r, accept, reason);
    setBusy(null); setDeclining(null);
    setMsg(res.ok ? { ok: true, text: accept ? "Accepted: the lesson is in your calendar and the player was told." : "Declined; the player was told." } : { ok: false, text: res.text });
    router.refresh();
  }
  return (
    <section className="flex flex-col gap-2" aria-labelledby="coach-requests-h" data-testid="coach-requests">
      <h2 id="coach-requests-h" className="font-medium">Lesson requests ({waiting.length})</h2>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-turf-soft text-turf" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      <ul className="flex flex-col gap-2">
        {waiting.map((r) => {
          const start = new Date(r.starts_at), end = new Date(start.getTime() + r.minutes * 60_000), exp = new Date(r.expires_at);
          return (
            <li key={r.id} className="card flex flex-col gap-1 p-4">
              <b>{fmtDay(start)} · {fmtTime(start)}–{fmtTime(end)}</b>
              <span>{r.player_name ?? "A player"} · {r.minutes} min · {usd(r.price_usd)}{r.place ? ` · ${r.place}` : ""}</span>
              {r.note && <span className="text-sm">“{r.note}”</span>}
              <span className="text-xs text-muted">Answer by {fmtDay(exp)} {fmtTime(exp)}, or the request lapses.</span>
              {!blocked && (declining === r.id ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Reason for declining">
                  {DECLINE_REASONS.map((x) => <button key={x} type="button" className="min-h-11 rounded-xl border border-grid px-3 text-sm" disabled={busy !== null} onClick={() => void decide(r, false, x)}>{x}</button>)}
                  <button type="button" className="min-h-11 px-2 text-sm underline" onClick={() => setDeclining(null)}>Back</button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button type="button" className="min-h-11 rounded-xl bg-action px-4 font-medium text-white disabled:opacity-50" disabled={busy !== null} onClick={() => void decide(r, true, null)}>Accept</button>
                  <button type="button" className="min-h-11 rounded-xl border border-grid px-3 text-sm disabled:opacity-50" disabled={busy !== null} onClick={() => setDeclining(r.id)}>Decline</button>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
