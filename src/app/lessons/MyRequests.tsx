"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { fmtDay, fmtTime, usd } from "@/lib/coaching";
import { effectiveStatus, STATUS_LABEL, withdrawRequest, type LessonRequest, type RpcClient } from "@/lib/lessonRequests";

/** 0163 (development): the player's lesson requests, newest lesson time first among the waiting ones; Withdraw while waiting. */
export default function MyRequests({ rows, now, client }: { rows: LessonRequest[]; now: number; client?: RpcClient }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (rows.length === 0) return null;
  async function withdraw(r: LessonRequest) {
    setBusy(r.id); setMsg(null);
    const res = await withdrawRequest(client ?? (createClient() as unknown as RpcClient), r.id);
    setBusy(null);
    setMsg(res.ok ? { ok: true, text: "Request withdrawn; the coach was told." } : { ok: false, text: res.text });
    router.refresh();
  }
  return (
    <section className="flex flex-col gap-2" aria-labelledby="my-requests-h" data-testid="my-requests">
      <h2 id="my-requests-h" className="font-medium">Lesson requests</h2>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-turf-soft text-turf" : "bg-red-50 text-danger"}`}>{msg.text}</p>}
      <ul className="flex flex-col gap-2">
        {rows.map((r) => {
          const st = effectiveStatus(r, now), start = new Date(r.starts_at), end = new Date(start.getTime() + r.minutes * 60_000);
          return (
            <li key={r.id} className={`card flex flex-col gap-1 p-4 ${st === "pending" ? "" : "opacity-70"}`} data-status={st}>
              <b>{fmtDay(start)} · {fmtTime(start)}–{fmtTime(end)}</b>
              <span>Lesson with {r.coach_name ?? "the coach"}{r.place ? ` · ${r.place}` : ""} · {usd(r.price_usd)}</span>
              <span className="text-sm text-muted">{STATUS_LABEL[st]}{st === "declined" && r.decline_reason ? `: ${r.decline_reason}` : ""}
                {st === "pending" ? ` · answer by ${fmtDay(new Date(r.expires_at))} ${fmtTime(new Date(r.expires_at))}` : ""}</span>
              {st === "pending" && <button type="button" className="self-start text-sm underline" disabled={busy !== null} onClick={() => void withdraw(r)}>Withdraw request</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
