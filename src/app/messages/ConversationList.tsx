"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { sportLabel } from "@/lib/labels";
import { NOTICES_READ_EVENT } from "@/lib/noticeRead";
import { NOTICES_CHANGED_EVENT, pollWhileVisible } from "@/lib/liveNotices";
import { chatHref } from "@/lib/conversations";

export type Conversation = {
  match_id: string; sport: string; sport_name?: string | null; club_name: string | null; club_slug: string | null; timezone: string; start_at: string; end_at: string | null;
  status: string; i_organize: boolean; last_message_at: string | null; activity_at: string; unread: boolean;
};
import { CONVERSATION_PAGE as PAGE } from "@/lib/conversations";
export { PAGE };

/** Keyset order of the inbox: activity, then match id, newest first (as my_conversations). */
const olderThan = (a: Conversation, b: Conversation) => {
  const ta = Date.parse(a.activity_at), tb = Date.parse(b.activity_at);
  return ta < tb || (ta === tb && a.match_id < b.match_id);
};

/** No message text and no sender here (my_conversations returns none): the game, when, and whether it is unread. */
export default function ConversationList({ initial, unavailable = false }: { initial: Conversation[]; unavailable?: boolean }) {
  const [rows, setRows] = useState(initial);
  const [more, setMore] = useState(initial.length === PAGE);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Review of #285 (finding 5): the inbox follows messages arriving and conversations read elsewhere (another tab,
  // device or the app). It re-reads the loaded rows (at least one page, at most 100) on a Realtime change, a read made
  // here, a return to the page and every 30 s while visible. Answers are applied in request order only: a slower,
  // older answer never replaces a newer one. A failed re-read keeps what is shown. Rows beyond the re-read (older
  // pages loaded with "Show older") are kept below it.
  const asked = useRef(0);
  const applied = useRef(0);
  const shown = useRef(rows.length);
  useEffect(() => { shown.current = rows.length; }, [rows.length]);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const n = ++asked.current;
      const limit = Math.min(100, Math.max(PAGE, shown.current));
      let res: { data: unknown; error: unknown };
      try { res = await createClient().rpc("my_conversations", { p_limit: limit, p_before_at: null, p_before_match: null }); } catch { return; }
      if (!alive || n < applied.current || res.error || !Array.isArray(res.data)) return;
      applied.current = n;
      const head = res.data as Conversation[];
      setRows((cur) => {
        const last = head[head.length - 1];
        const tail = head.length < limit || !last ? [] : cur.filter((c) => !head.some((h) => h.match_id === c.match_id)
          && olderThan(c, last));
        return [...head, ...tail];
      });
      if (head.length < limit) setMore(false);
    };
    const stop = pollWhileVisible(() => void refresh());
    const on = () => void refresh();
    window.addEventListener(NOTICES_CHANGED_EVENT, on);
    window.addEventListener(NOTICES_READ_EVENT, on);
    return () => { alive = false; stop(); window.removeEventListener(NOTICES_CHANGED_EVENT, on); window.removeEventListener(NOTICES_READ_EVENT, on); };
  }, []);

  async function loadMore() {
    const last = rows[rows.length - 1];
    if (!last) return;
    setBusy(true); setProblem(null);
    const { data, error } = await createClient().rpc("my_conversations", { p_limit: PAGE, p_before_at: last.activity_at, p_before_match: last.match_id });
    setBusy(false);
    if (error || !Array.isArray(data)) { setProblem("Couldn't load more. Try again."); return; }
    const page = data as Conversation[];
    setRows((cur) => [...cur, ...page.filter((p) => !cur.some((c) => c.match_id === p.match_id))]);
    setMore(page.length === PAGE);
  }

  if (unavailable) return <p className="text-sm text-muted">Messages will appear here soon.</p>;
  return (
    <>
      <ul className="card divide-y divide-grid overflow-hidden">
        {rows.length === 0 && <li className="p-6 text-center text-sm text-muted">No conversations yet. Games you organise or join have a chat. <Link href="/play" className="font-semibold text-turf">Find a game</Link></li>}
        {rows.map((c) => (
          <li key={c.match_id}>
            <Link href={chatHref(c.match_id)} data-testid="conversation" className={`flex items-start gap-3 px-4 py-3 ${c.unread ? "bg-turf-soft/40" : ""}`}>
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-cedar" style={{ opacity: c.unread ? 1 : 0 }} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                {c.unread && <span className="sr-only">Unread: </span>}
                <span className={`block text-[15px] ${c.unread ? "font-semibold" : ""}`}>{sportLabel(c.sport, c.sport_name)} · {c.club_name ?? "Club"}</span>
                <span className="block text-xs text-muted">{formatInTimeZone(new Date(c.start_at), c.timezone || "Asia/Beirut", "EEE d MMM HH:mm")}{c.status === "cancelled" ? " · Cancelled" : ""}{c.i_organize ? " · You organise" : ""}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {problem && <p role="alert" className="text-sm text-cedar">{problem}</p>}
      {more && <button type="button" disabled={busy} onClick={() => void loadMore()} className="chip self-center">{busy ? "Loading…" : "Show older"}</button>}
    </>
  );
}
