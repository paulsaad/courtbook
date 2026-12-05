"use client";
import Link from "next/link";
import { useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { sportLabel } from "@/lib/labels";

export type Conversation = {
  match_id: string; sport: string; sport_name?: string | null; club_name: string | null; club_slug: string | null; timezone: string; start_at: string; end_at: string | null;
  status: string; i_organize: boolean; last_message_at: string | null; activity_at: string; unread: boolean;
};
import { CONVERSATION_PAGE as PAGE } from "@/lib/conversations";
export { PAGE };

/** No message text and no sender here (my_conversations returns none): the game, when, and whether it is unread. */
export default function ConversationList({ initial, unavailable = false }: { initial: Conversation[]; unavailable?: boolean }) {
  const [rows, setRows] = useState(initial);
  const [more, setMore] = useState(initial.length === PAGE);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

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
            <Link href={`/matches/${c.match_id}#chat`} data-testid="conversation" className={`flex items-start gap-3 px-4 py-3 ${c.unread ? "bg-turf-soft/40" : ""}`}>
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
