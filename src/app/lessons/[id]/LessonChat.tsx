"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { friendlyError } from "@/lib/types";
import Avatar from "@/components/Avatar";
import { photoUrl } from "@/lib/playerPhoto/shared";

export type ChatMessage = { id: string; seq: number; author_id: string | null; author_name: string; mine: boolean; from_coach: boolean; body: string; created_at: string };
const REASONS = [{ value: "abuse", label: "Abusive" }, { value: "inappropriate", label: "Inappropriate" }, { value: "spam", label: "Spam" }, { value: "danger", label: "Dangerous" }, { value: "other", label: "Something else" }];

/** The lesson's messages (oldest first), refreshed every 10 seconds while open; reading marks the chat read (and its
 *  Bell row). Each message from someone else can be reported; blocking is on the player's page, as for games. */
export default function LessonChat({ lessonId, open, initial, photos }: { lessonId: string; open: boolean; initial: ChatMessage[]; photos: Record<string, number> }) {
  const [msgs, setMsgs] = useState(initial);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const [reported, setReported] = useState<Set<string>>(new Set());
  const last = msgs.at(-1)?.seq ?? 0;
  const lastRef = useRef(last);
  useEffect(() => { lastRef.current = last; }, [last]);

  useEffect(() => {
    let alive = true;
    const sb = createClient();
    const tick = async () => {
      const { data } = await sb.rpc("lesson_chat_messages", { p_lesson: lessonId, p_after: lastRef.current, p_limit: 100 });
      const fresh = (data ?? []) as ChatMessage[];
      if (alive && fresh.length) setMsgs((m) => [...m, ...fresh.filter((x) => !m.some((y) => y.id === x.id))]);
    };
    const t = setInterval(tick, 10000);
    return () => { alive = false; clearInterval(t); };
  }, [lessonId]);
  useEffect(() => { if (last > 0) void createClient().rpc("lesson_chat_read", { p_lesson: lessonId, p_seq: last }); }, [lessonId, last]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true); setError(null);
    const sb = createClient();
    const { error: err } = await sb.rpc("lesson_chat_send", { p_lesson: lessonId, p_body: text });
    if (err) { setBusy(false); setError(friendlyError(err.message)); return; }
    const { data } = await sb.rpc("lesson_chat_messages", { p_lesson: lessonId, p_after: lastRef.current, p_limit: 100 });
    setMsgs((m) => [...m, ...((data ?? []) as ChatMessage[]).filter((x) => !m.some((y) => y.id === x.id))]);
    setText(""); setBusy(false);
  }
  async function report(id: string, reason: string) {
    const { error: err } = await createClient().rpc("report_content", { p_kind: "lesson_message", p_target: id, p_reason: reason, p_note: null });
    setReporting(null);
    if (err) { setError(friendlyError(err.message)); return; }
    setReported((s) => new Set(s).add(id));
  }

  return (
    <>
      <ol className="flex flex-col gap-2" data-testid="lesson-chat" aria-live="polite">
        {msgs.length === 0 && <li className="card p-4 text-sm text-muted">No messages yet.</li>}
        {msgs.map((m) => (
          <li key={m.id} className={`flex items-end gap-2 ${m.mine ? "flex-row-reverse" : ""}`}>
            {!m.mine && <Avatar name={m.author_name} src={m.author_id && photos[m.author_id] ? photoUrl(m.author_id, photos[m.author_id]) : null} size={28} />}
            <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-[15px] ${m.mine ? "bg-turf text-white" : "border border-grid bg-white"}`}>
              {!m.mine && <p className="text-xs font-semibold">{m.author_name}{m.from_coach ? " · Coach" : ""}</p>}
              <p translate="no" className="whitespace-pre-line break-words">{m.body}</p>
              <p className={`mt-0.5 text-[11px] ${m.mine ? "text-white/80" : "text-muted"}`}>{new Date(m.created_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Beirut" })}
                {!m.mine && !reported.has(m.id) && <button type="button" className="ms-2 underline" onClick={() => setReporting(reporting === m.id ? null : m.id)}>Report</button>}
                {reported.has(m.id) && <span className="ms-2">Reported</span>}</p>
              {reporting === m.id && <div className="mt-1 flex flex-wrap gap-1" role="group" aria-label="Why are you reporting this message?">
                {REASONS.map((r) => <button type="button" key={r.value} className="min-h-9 rounded-full border border-grid bg-white px-2 text-xs text-ink" onClick={() => report(m.id, r.value)}>{r.label}</button>)}</div>}
            </div>
          </li>
        ))}
      </ol>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}
      {open ? (
        <form className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] flex gap-2 bg-white/95 py-2 lg:bottom-0" onSubmit={send}>
          <label className="sr-only" htmlFor="lesson-msg">Message</label>
          <textarea id="lesson-msg" rows={1} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Message"
            className="min-h-11 flex-1 resize-none rounded-xl border border-grid bg-white px-3 py-2 text-base outline-none focus:border-action" />
          <button type="submit" disabled={busy || !text.trim()} className="min-h-11 rounded-xl bg-action px-4 font-medium text-white disabled:opacity-50">Send</button>
        </form>
      ) : <p className="card p-3 text-sm text-muted">This chat is closed.</p>}
    </>
  );
}
