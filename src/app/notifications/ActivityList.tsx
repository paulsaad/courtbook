"use client";

import Link from "next/link";
import { noticeText } from "@/lib/noticeText";
import { useMemo, useState } from "react";
import { SeenProvider, SeenZone } from "@/components/seen/Seen";
import type { SeenItem } from "@/lib/seen/readRules";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { BOOKING_OFFLINE as OFFLINE, isNetworkFailure } from "@/lib/reserve";

export type Note = { id: string; kind: string; match_id: string | null; booking_id?: string | null; application_id?: string | null; coach_application_id?: string | null; lesson_id?: string | null; body: string; created_at: string; read_at: string | null; rev?: number };

/** Where a notice opens: its game; else its booking (0115 booking notices: cancelled, changed, confirmed by the club or
 *  the server); else Home. The booking page re-checks that the booking is the reader's own. */
export function noticeHref(n: Pick<Note, "match_id" | "booking_id"> & { kind?: string; application_id?: string | null; coach_application_id?: string | null; lesson_id?: string | null }): string {
  if (n.match_id) return `/matches/${n.match_id}`;
  if (n.booking_id) return `/bookings/${n.booking_id}`;
  if (n.kind === "notice_delivery_failed") return "/admin/notices";   // admins only (0119)
  // 0154: a decision on the reader's club application, opened by its stable id (Paul, 17 Dec: never matched by time);
  // the list page re-reads the reader's own applications and marks this one. No id (none written before 0154): the list.
  if (n.kind === "club_application") return n.application_id ? `/for-clubs/applications#application-${encodeURIComponent(n.application_id)}` : "/for-clubs/applications";
  // 0157: a new club application to review (MatchSlot administrators only); the review page checks the reader is one
  // 0159: coaching
  if (n.kind === "coach_application_submitted") return n.coach_application_id ? `/admin/coach-applications?open=${encodeURIComponent(n.coach_application_id)}` : "/admin/coach-applications";
  if (n.kind === "coach_application") return "/coach/apply";
  if (n.kind === "lesson_left" || n.kind === "lesson_booking_unlinked") return "/coach/workspace?tab=calendar";   // to the coach
  if (n.kind === "lesson_update" || n.kind === "lesson_cancelled") return "/lessons";                          // to a participant
  if (n.kind === "lesson_request") return "/coach/workspace?tab=today";            // 0163: to the coach (received or withdrawn)
  if (n.kind === "lesson_request_update") return "/lessons";                       // 0163: to the player (declined or expired)
  if (n.kind === "lesson_message") return n.lesson_id ? `/lessons/${encodeURIComponent(n.lesson_id)}` : "/lessons";   // 0160: that lesson's chat
  if (n.kind === "club_application_submitted") return n.application_id ? `/admin/applications/${encodeURIComponent(n.application_id)}` : "/admin/applications";
  return "/";
}

/** Activity with per-item delete and "Clear all". Only your own items — nobody else's activity is touched. */
/** One zone per row: a row unread when the page was rendered is marked (that exact version) once it has been seen. */
export function rowZones(rows: Note[]): Record<string, SeenItem[]> {
  const out: Record<string, SeenItem[]> = {};
  for (const r of rows) if (!r.read_at && Number.isInteger(r.rev)) out[`row:${r.id}`] = [{ id: r.id, rev: r.rev as number }];
  return out;
}

export default function ActivityList({ initial, title = "Notifications", userId }: { initial: Note[]; title?: "Notifications" | "Messages"; userId?: string }) {
  const [rows, setRows] = useState(initial);
  const zones = useMemo(() => rowZones(initial), [initial]);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const failure = (message: string | undefined, what: string) => (isNetworkFailure(message) ? OFFLINE : `Couldn't ${what}. Try again.`);

  async function remove(id: string) {
    const at = rows.findIndex((x) => x.id === id);
    const item = rows[at];
    if (!item) return;
    setProblem(null);
    setRows((r) => r.filter((x) => x.id !== id));                       // optimistic
    const { error } = await createClient().rpc("delete_notification", { p_id: id });
    if (!error) return;
    // put back only this item, where it was: never the page's first list (items already deleted would return)
    setRows((r) => (r.some((x) => x.id === id) ? r : [...r.slice(0, at), item, ...r.slice(at)]));
    setProblem(failure(error.message, "delete it"));
  }
  async function clearAll() {
    setBusy(true); setProblem(null);
    const { error } = await createClient().rpc("clear_notifications");
    setBusy(false); setConfirmClear(false);
    if (error) { setProblem(failure(error.message, "clear your activity")); return; }
    setRows([]);
  }

  const list = (
    <>
      <div className="flex items-baseline justify-between">
        <h1 className="text-[28px] font-bold tracking-[-0.02em] lg:text-[36px]">{title}</h1>
        {rows.length > 0 && (confirmClear
          ? <span className="flex gap-3 text-sm"><button disabled={busy} onClick={clearAll} className="font-semibold text-cedar">Clear all</button><button onClick={() => setConfirmClear(false)} className="text-muted">Cancel</button></span>
          : <button onClick={() => setConfirmClear(true)} className="text-sm text-muted">Clear all</button>)}
      </div>
      {problem && <p role="alert" className="rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger">{problem}</p>}
      <ul className="card divide-y divide-grid overflow-hidden">
        {rows.length === 0 && <li className="p-6 text-center text-sm text-muted">{title === "Messages" ? "No messages yet. New messages in your games appear here." : "No notifications yet. Join requests, bookings and game changes appear here."} <Link href="/play" className="font-semibold text-turf">Find a game</Link></li>}
        {rows.map((n) => (
          <SeenZone as="li" key={n.id} zones={[`row:${n.id}`]} label={false} className="flex items-start">
            <Link href={noticeHref(n)} className={`flex min-w-0 flex-1 items-start gap-3 px-4 py-3 ${n.read_at ? "" : "bg-turf-soft/40"}`}>
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-cedar" style={{ opacity: n.read_at ? 0 : 1 }} aria-hidden="true" />
              <span className="min-w-0 flex-1">{!n.read_at && <span className="sr-only">New: </span>}<span data-body className={`block text-[15px] ${n.read_at ? "" : "font-semibold"}`}>{noticeText(n)}</span><span className="block text-xs text-muted">{formatInTimeZone(new Date(n.created_at), "Asia/Beirut", "EEE d MMM HH:mm")}</span></span>
            </Link>
            <button onClick={() => remove(n.id)} aria-label="Delete this item" className="px-4 py-4 text-muted">✕</button>
          </SeenZone>
        ))}
      </ul>
    </>
  );
  // without the account (a list that is not the Bell's), nothing is marked
  return userId ? <SeenProvider userId={userId} readVia="web-bell" byZone={zones}>{list}</SeenProvider> : list;
}
