import { gameWhen } from "./gameFormat";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { supabase } from "./supabase";
import { cacheGeneration } from "./cacheGeneration";
import { isNoAccess, NoAccess } from "./access";
import { reportCountRead } from "./realtimeSignals";
import { isMissingFunction } from "./safety";
import { readLog } from "./readLog";
import { clearRead, setBadgeFromCounts, trayAccount } from "./push/tray";

/** The Messages inbox (lib/conversations.ts); here so marking read refreshes it without an import cycle. */
export const conversationsKey = ["conversations"] as const;
import type { IconName } from "../components/Icon";

/**
 * Activity (docs/m3/04-ux-spec.md §4.7, 05-architecture.md §5.7): the player's own notices, newest
 * 50, read under their session (RLS: own rows only) — the same list the website shows. Notices are
 * marked read with mark_notifications_read (own unread rows only; the 0069 grant allows nothing but
 * read_at). Deleting notices is not in the app yet.
 */
export type Notice = { id: string; kind: string; match_id: string | null; booking_id?: string | null;
  /** 0154 (Paul, 17 Dec: a stable identifier): the club application a decision notice is about; the club once approved */
  application_id?: string | null; club_id?: string | null; lesson_id?: string | null; coach_application_id?: string | null; body: string; created_at: string; read_at: string | null; /** 0121: bumped on every in-place refresh; marked as (id, rev) */ rev?: number;
  /** who caused it (join_request: the requester); readable by the recipient (plan §12 point 2) */ actor_id?: string | null };

export const activityKey = ["activity"] as const;
export const ACTIVITY_LIMIT = 50;

/** Chat messages are counted and listed in Messages (5 Dec decision), never in the bell or the Activity list. */
export const MESSAGE_KIND = "match_message";

export async function fetchActivity(): Promise<Notice[]> {
  const { data, error } = await supabase.from("notifications")
    .select("id, kind, match_id, booking_id, body, created_at, read_at, rev, actor_id, application_id, club_id, lesson_id, coach_application_id")   // booking_id: 0115 (#258); rev: 0121; actor_id: read rules (0.8.0); application_id, club_id: 0154
    .neq("kind", "match_message")
    .order("created_at", { ascending: false }).limit(ACTIVITY_LIMIT);
  if (error) throw error;
  return (data ?? []) as Notice[];
}

/**
 * Signed-out visitors make no call. Refreshed on focus and every 60 s while on screen (§5.2), and every time the app
 * comes back to the foreground, however recent the last read (P1, 5 Dec: the Home bell's count must be current on resume).
 */
export function useActivity({ signedIn }: { signedIn: boolean }) {
  const q = useQuery({ queryKey: activityKey, enabled: signedIn, staleTime: 30_000, refetchInterval: 60_000, refetchOnWindowFocus: "always", queryFn: fetchActivity });
  usePhotoDecisionRefresh(q.data);
  return q;
}

/**
 * A photo decision arriving in Activity re-reads my photo's state, so Profile shows it without waiting for its own
 * refresh. The notice itself is never the state: Profile shows what my_photo() says.
 */
export function usePhotoDecisionRefresh(rows: Notice[] | undefined) {
  const qc = useQueryClient();
  const latest = (rows ?? []).find((r) => (PHOTO_NOTICE_KINDS as readonly string[]).includes(r.kind))?.id ?? null;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (latest && latest !== seen.current) {
      void qc.invalidateQueries({ queryKey: ["my-photo"] });
      seen.current = latest;
    }
  }, [latest, qc]);
}

/**
 * The two Home counts (5 Dec decision; Main's contract on #279/#199), from the server in one call:
 * unread_notice_counts() → { notices, messages }. Bell = every unread notice except chat messages; Messages = games
 * with an unread chat notice that the player can still open (organiser or accepted, not hidden: the server's rule, so a
 * game the player left never keeps the badge). The call also delivers the player's queued notices (0119). Polled every
 * 60 s while shown and on every return; Activity's refreshes (marking read, Realtime, pull) refresh it too (same key
 * prefix). Nothing counted twice; unknown is never a zero (no data → no number).
 */
export type UnreadCounts = { notices: number; messages: number };
/**
 * Main's contract: counts are polled every 30 s while shown (a message in an already-unread conversation writes no
 * notice, so Realtime alone cannot see it; Realtime may also be off). React Query pauses the poll in the background and
 * re-reads on return.
 */
export const COUNTS_POLL_MS = 30_000;
/** After a failed count read, one retry after this delay, then the normal poll (0.8.0 plan §2.1 T4, §2.2 point 7). */
export const COUNTS_RETRY_MS = 5_000;
export const unreadKey = ["activity", "unread"] as const;
export async function fetchUnreadCounts(): Promise<UnreadCounts> {
  const { data, error } = await supabase.rpc("unread_notice_counts");
  if (error) throw error;
  const row = (Array.isArray(data) ? data[0] : data) as Partial<UnreadCounts> | null | undefined;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
  const notices = n(row?.notices), messages = n(row?.messages);
  if (notices === null || messages === null) throw new Error("unread_notice_counts: unexpected answer");   // never a guessed zero
  return { notices, messages };
}
/**
 * The counts' query function: reports each outcome to the Realtime watcher (only a failed → succeeded transition may
 * restart it; a routine success never does) and to the privacy-safe diagnostics (the two numbers, never IDs).
 */
export async function readUnreadCounts(): Promise<UnreadCounts> {
  const gen = cacheGeneration();
  try {
    const c = await fetchUnreadCounts();
    reportCountRead(true);
    readLog.add({ ev: "count-read", ok: true, notices: c.notices, messages: c.messages });
    // in front: the icon badge = Bell + Messages, the server's counts; only if the account is still the one that asked
    if (gen === cacheGeneration()) void setBadgeFromCounts(c.notices + c.messages, trayAccount());
    return c;
  } catch (e) {
    reportCountRead(false);
    readLog.add({ ev: "count-read", ok: false });
    throw e;
  }
}
/**
 * One set of options for every observer of the counts (Home's Bell and Messages, the game, the chat):
 *  - a failed read keeps the last valid counts (React Query keeps `data` on error; never a guessed 0) and is retried
 *    ONCE after 5 s, then the normal 30 s poll: a single retry timer, never stacked;
 *  - the poll, focus and reconnect reads never cancel a read in flight (React Query's own triggers don't).
 */
const countsOptions = {
  queryKey: unreadKey, staleTime: 15_000, refetchInterval: COUNTS_POLL_MS, refetchOnWindowFocus: "always" as const,
  queryFn: readUnreadCounts, retry: 1, retryDelay: COUNTS_RETRY_MS,
};
export function useUnreadCounts({ signedIn }: { signedIn: boolean }) {
  return useQuery({ ...countsOptions, enabled: signedIn });
}
/** The bell's number alone (screens that mark a game's or booking's notices watch it). */
export function useUnreadCount({ signedIn }: { signedIn: boolean }) {
  return useQuery({ ...countsOptions, enabled: signedIn, select: (c: UnreadCounts) => c.notices });
}
/** The Messages number alone (the chat watches it). */
export function useUnreadMessages({ signedIn }: { signedIn: boolean }) {
  return useQuery({ ...countsOptions, enabled: signedIn, select: (c: UnreadCounts) => c.messages });
}

/** Re-read the Activity list (and other `activity` keys) but not the counts, which go through refreshCounts. */
export function refreshActivityList(qc: QueryClient): void {
  const counts = JSON.stringify(unreadKey);
  void qc.invalidateQueries({ queryKey: activityKey, predicate: (q) => q.queryHash !== counts });
}

/**
 * Re-read both counts, FOLDED (plan §2.3 R3): at most one read in flight. A trigger that arrives while a read is running
 * (Realtime, SUBSCRIBED, a return to the app, a reconnection) gives exactly ONE follow-up read when it ends, never a
 * queue and never a second request alongside the first. Both the Bell and Messages come from that one read.
 */
const followUps = new WeakMap<QueryClient, { pending: boolean; unsubscribe: () => void }>();
export function refreshCounts(qc: QueryClient): void {
  const state = qc.getQueryState(unreadKey);
  if (state?.fetchStatus === "fetching") {
    let f = followUps.get(qc);
    if (!f) {
      const entry = { pending: false, unsubscribe: () => {} };
      entry.unsubscribe = qc.getQueryCache().subscribe((e) => {
        if (!entry.pending || e.query.queryHash !== JSON.stringify(unreadKey)) return;
        if (e.query.state.fetchStatus !== "idle") return;
        entry.pending = false;
        void qc.invalidateQueries({ queryKey: unreadKey, exact: true }, { cancelRefetch: false });
      });
      followUps.set(qc, entry);
      f = entry;
    }
    f.pending = true;
    return;
  }
  void qc.invalidateQueries({ queryKey: unreadKey, exact: true }, { cancelRefetch: false });
}

/**
 * A game's or a booking's own unread notices (chat excluded), with their version and requester, for the read rules:
 * the screen marks each only when its content has been on screen (lib/seenMap.ts, lib/seenTracker.ts). Read again
 * whenever the Bell's count changes and on every return to the screen; RLS returns only the player's own rows.
 */
export type ScreenNoticeRow = { id: string; rev: number; kind: string; actor_id: string | null };
export const screenNoticesKey = (scope: "game" | "booking", id: string) => ["activity", "screen", scope, id] as const;
export async function fetchScreenNotices(scope: "game" | "booking", id: string): Promise<ScreenNoticeRow[]> {
  const q = supabase.from("notifications").select("id, rev, kind, actor_id").neq("kind", MESSAGE_KIND).is("read_at", null);
  const { data, error } = scope === "booking" ? await q.eq("booking_id", id) : await q.eq("match_id", id);
  if (error) throw error;
  return ((data ?? []) as Partial<ScreenNoticeRow>[]).filter((r) => typeof r.id === "string" && typeof r.rev === "number" && typeof r.kind === "string")
    .map((r) => ({ id: r.id!, rev: r.rev!, kind: r.kind!, actor_id: r.actor_id ?? null }));
}
/** Read for one account: the account is in the key, and the answer names it (useSeenScreen's `noticesOwner`). */
export function useScreenNotices(scope: "game" | "booking", id: string | undefined, signedIn: boolean, account: string | null) {
  const bellQ = useUnreadCount({ signedIn });
  const bell = bellQ.data;
  return useQuery({
    queryKey: [...screenNoticesKey(scope, id ?? ""), account ?? "", bell ?? -1] as const,
    // the first read waits for the Bell's first answer (or its failure): otherwise the list is read twice on every open,
    // once before the count arrives and once after (perf campaign, 7 Dec). A failed count still reads the list (key -1).
    enabled: signedIn && !!id && !!account && (bellQ.isFetched || bellQ.isError),
    staleTime: 0, refetchOnWindowFocus: "always",
    // keeps the previous list while the Bell's count changes, never across accounts
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[4] === (account ?? "") ? prev : undefined),
    queryFn: async () => ({ owner: account, rows: await fetchScreenNotices(scope, id!) }),
  });
}

/** "99+" above 99, nothing at 0. */
export function badgeText(n: number): string | null {
  return n <= 0 ? null : n > 99 ? "99+" : String(n);
}

export function unreadCount(rows: Notice[] | undefined): number {
  return (rows ?? []).filter((r) => !r.read_at).length;
}

/**
 * Where a tapped notice goes (A17 acceptance, 2 Dec: "New message from …" opened the game, one more tap from the chat).
 * A chat message opens that game's chat; everything else about a game opens the game. The chat screen itself decides who
 * may read it (players in the game only; RLS on the messages), so an old notice never grants access: someone removed,
 * or whose game was deleted, gets "Chat is for the players in this game" and a way to the game. Notices without a game
 * are not links.
 */
export type NoticeTarget =
  | { pathname: "/chat/[id]" | "/game/[id]" | "/booking/[id]" | "/coach-lesson/[id]" | "/lesson-chat/[id]"; params: { id: string }; hint: string }
  | { pathname: "/register-coach" | "/coach-ws/today" | "/my-lessons"; params: Record<string, never>; hint: string }
  | { pathname: "/bookings"; params: Record<string, never>; hint: string }
  | { pathname: "/profile"; params: Record<string, never>; hint: string }
  | { pathname: "/club-applications"; params: Record<string, never>; hint: string }
  | { pathname: "/club-applications/[id]"; params: { id: string; from: "notice" }; hint: string }
  | { pathname: "/desk"; params: { club: string }; hint: string }
  | { pathname: "external"; url: string; params: Record<string, never>; hint: string };

/**
 * 17 Dec (acceptance, Main's 0154; Paul: a stable identifier, not a timestamp): MatchSlot's decision on the reader's club
 * application, kind club_application, carrying the application's id (and the club's once approved). Approved with a
 * club → that club's workspace (club mode selects it only if the server's my_clubs lists it, else shows the list); any
 * other decision → that application, read again from the server (from=notice: an approved one there opens its workspace).
 * Without an id (a row written before the column): the applications list.
 */
export const APPLICATION_NOTICE_KIND = "club_application";
export const APPLICATION_SUBMITTED_NOTICE_KIND = "club_application_submitted";
/** Administrator-only notices and the website page that handles each (0116, 0117, 0119). */
export const ADMIN_WEB_PAGES: Readonly<Record<string, string>> = {
  coach_reported: "/admin/reports",
  photo_reported: "/admin/reports",
  notice_delivery_failed: "/admin/notices",
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Photo decisions (0111) open Profile, where the photo's current state is read from the server (never from the notice). */
export const PHOTO_NOTICE_KINDS = ["photo_approved", "photo_declined"] as const;

const BOOKING_NOTICE_KINDS = new Set(["booking_cancelled", "booking_changed", "booking_confirmed"]);

export function noticeTarget(n: Pick<Notice, "kind" | "match_id"> & { booking_id?: string | null; application_id?: string | null; club_id?: string | null; lesson_id?: string | null; coach_application_id?: string | null }, website: string | null = null): NoticeTarget | null {
  // s12 (0159): coaching. A new coach application, for MatchSlot's administrators: reviewed on the website. A decision on
  // my own: the application screen. Lessons: the coach's notices open the lesson, a participant's open My lessons.
  if (n.kind === "coach_application_submitted") return website ? { pathname: "external", url: `${website}/admin/coach-applications`, params: {}, hint: "Opens the review on the website" } : null;
  if (n.kind === "coach_application") return { pathname: "/register-coach", params: {}, hint: "Opens your coach application" };
  if (n.kind === "lesson_message") return n.lesson_id && UUID_RE.test(n.lesson_id) ? { pathname: "/lesson-chat/[id]", params: { id: n.lesson_id }, hint: "Opens the lesson chat" } : null;
  if (n.kind === "lesson_left" || n.kind === "lesson_booking_unlinked") return n.lesson_id && UUID_RE.test(n.lesson_id)
    ? { pathname: "/coach-lesson/[id]", params: { id: n.lesson_id }, hint: "Opens the lesson" } : { pathname: "/coach-ws/today", params: {}, hint: "Opens your coach workspace" };
  if (n.kind === "lesson_update" || n.kind === "lesson_cancelled") return { pathname: "/my-lessons", params: {}, hint: "Opens your lessons" };
  // lesson requests (isolated development, Main's 0163): the coach's (new, withdrawn) open the workspace's Requests on
  // Today; the player's (accepted, declined, expired) open My lessons → Requests. By kind only: no new column is read,
  // so Activity keeps working on a database without 0163.
  if (n.kind === "lesson_request") return { pathname: "/coach-ws/today", params: {}, hint: "Opens your lesson requests" };
  if (n.kind === "lesson_request_update") return { pathname: "/my-lessons", params: {}, hint: "Opens your lessons" };
  // 17 Dec: a new club application, for MatchSlot's administrators. The review is on the website (signed in there as an
  // administrator; the page refuses anyone else). Without the application's id or the app's own website: not a link.
  if (n.kind === APPLICATION_SUBMITTED_NOTICE_KIND) {
    return website && n.application_id && UUID_RE.test(n.application_id)
      ? { pathname: "external", url: `${website}/admin/applications/${n.application_id}`, params: {}, hint: "Opens the review on the website" }
      : null;
  }
  // 18 Dec: the other notices only MatchSlot's administrators receive (a reported coach or photo, a notice that could not
  // be delivered). Their pages exist only on the website, behind its administrator sign-in.
  const adminPage = ADMIN_WEB_PAGES[n.kind];
  if (adminPage) return website ? { pathname: "external", url: `${website}${adminPage}`, params: {}, hint: "Opens it on the website" } : null;
  if (n.kind === APPLICATION_NOTICE_KIND) {
    if (n.club_id) return { pathname: "/desk", params: { club: n.club_id }, hint: "Opens your club workspace" };
    if (n.application_id) return { pathname: "/club-applications/[id]", params: { id: n.application_id, from: "notice" }, hint: "Opens your application" };
    return { pathname: "/club-applications", params: {}, hint: "Opens your applications" };
  }
  // M12 (0114): a booking cancelled because of a problem on MatchSlot's side. Notices carry no booking id, so it opens
  // the player's bookings, where the cancelled booking and its refund are shown.
  if (n.kind === "booking_cancelled_platform") return { pathname: "/bookings", params: {}, hint: "Opens your bookings" };
  // the player's own booking changed by the club or confirmed by the server (0115, contract §2): Bookings until the
  // notice's booking_id is read (it needs 0115's column); a booking notice of a game has match_id and opens the game
  // 0115: a notice with booking_id opens that booking (the screen re-checks access); without it, Bookings
  // P1 (Paul, 7 Dec; B10 closed): a booking confirmation, change or cancellation opens THAT BOOKING, from the Bell and
  // from a push alike, also when the booking belongs to a game (it carries the game's match_id too). Without the
  // notice's booking_id (before 0115) it opens Bookings, never the game.
  if (BOOKING_NOTICE_KINDS.has(n.kind)) return n.booking_id
    ? { pathname: "/booking/[id]", params: { id: n.booking_id }, hint: "Opens the booking" }
    : { pathname: "/bookings", params: {}, hint: "Opens your bookings" };
  if (n.booking_id && !n.match_id) return { pathname: "/booking/[id]", params: { id: n.booking_id }, hint: "Opens the booking" };
  if ((PHOTO_NOTICE_KINDS as readonly string[]).includes(n.kind)) return { pathname: "/profile", params: {}, hint: "Opens your profile" };
  if (!n.match_id) return null;
  if (n.kind === "match_message") return { pathname: "/chat/[id]", params: { id: n.match_id }, hint: "Opens the chat" };
  return { pathname: "/game/[id]", params: { id: n.match_id }, hint: "Opens the game" };
}

/** The fixed wording for kinds whose text the app owns (0114 writes one of two sentences; both say the fee is due
 *  back, not refunded). Anything else under this kind shows the sentence that is true in both cases. */
export const PLATFORM_CANCEL_TEXTS = [
  "Your booking was cancelled because of a problem on our side. Any MatchSlot fee you paid is due back to you.",
  "A problem on our side affected your booking. The MatchSlot fee you paid is due back to you.",
] as const;
export const PLATFORM_CANCEL_TEXT = PLATFORM_CANCEL_TEXTS[1];
export function noticeText(n: Pick<Notice, "kind" | "body">): string {
  // The database's sentences say "match"; the app and the website say "game" (design standards v1, §8). Only the fixed
  // phrases are reworded, never a name a person typed.
  if (n.kind !== "booking_cancelled_platform") return n.body.replace(/\b(your|this) match\b/g, "$1 game").replace(/^Match cancelled\b/, "Game cancelled");
  return (PLATFORM_CANCEL_TEXTS as readonly string[]).includes(n.body) ? n.body : PLATFORM_CANCEL_TEXT;
}

/**
 * P4 (device test, 5 Dec): the older notices are one long sentence ("The club moved the court booking for your game —
 * check the new time and court"). They are shown as a short headline and the rest underneath. Only the kinds whose text
 * is a fixed sentence from the database are split (never one that can hold a name a person typed), at the first
 * " — ", ". " or ": ". The accessible label still reads the whole sentence.
 */
const SPLIT_KINDS = new Set(["booking_moved", "booking_unlinked", "match_cancelled", "match_full_waiting", "court_resolved", "court_lost", "booking_cancelled_platform"]);
export function noticeParts(n: Pick<Notice, "kind" | "body">): { headline: string; detail: string | null } {
  if (!SPLIT_KINDS.has(n.kind)) return { headline: noticeText(n), detail: null };
  // these fixed sentences also say "The match" / "Your match" / "the match" (the app says "game", standards v1 §8)
  const text = noticeText(n).replace(/\b(The|Your|the) match\b/g, "$1 game");
  // ". " only after a word of four letters or more and before a capital, so "St. George" in a club name never splits
  const re = /( \u2014 |: |\. )/g;   // \u2014: the em dash (no em dash in the app's own text, #223)
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[1] !== ". ") break;
    const word = /(\p{L}+)$/u.exec(text.slice(0, m.index))?.[1] ?? "";
    if (word.length >= 4 && /^\p{Lu}/u.test(text.slice(m.index + 2))) break;
  }
  if (!m) return { headline: text, detail: null };
  const head = text.slice(0, m.index) + (m[1] === ". " ? "." : "");
  const rest = text.slice(m.index + m[1].length).trim();
  if (!rest) return { headline: text, detail: null };
  // a further em dash in the database's sentence reads as a comma (the app shows no em dashes, #223)
  const detail = rest.replace(/ \u2014 /g, ", ");
  return { headline: head, detail: detail.charAt(0).toUpperCase() + detail.slice(1) };
}

/** Kind → icon (§4.7). Unknown kinds get the plain bell. */
export function kindIcon(kind: string): IconName {
  switch (kind) {
    case "join_request": case "player_joined": return "players";
    case "join_accepted": case "photo_approved": return "check";
    case "club_application": case "club_application_submitted": return "court";
    case "coach_reported": case "photo_reported": case "notice_delivery_failed": return "bell";
    case "join_declined": case "player_removed": case "match_cancelled": case "photo_declined": case "booking_cancelled_platform": case "booking_cancelled": return "close";
    case "booking_confirmed": return "check";
    case "booking_changed": return "clock";
    case "player_left": return "back";
    case "match_message": return "chat";
    case "booking_moved": case "match_full_waiting": return "clock";
    case "booking_unlinked": case "court_resolved": return "court";
    default: return "bell";
  }
}

/** "Just now", "5 min ago", "3 h ago", "Yesterday", else "Sat 21 Nov" (Beirut). */
export function relativeTime(iso: string, now: Date = new Date(), tz = "Asia/Beirut"): string {
  const ms = now.getTime() - new Date(iso).getTime();
  if (ms < 60_000) return "Just now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min ago`;
  const day = (d: Date) => formatInTimeZone(d, tz, "yyyy-MM-dd");
  if (day(new Date(iso)) === day(now)) return `${Math.floor(ms / 3_600_000)} h ago`;
  if (day(new Date(iso)) === day(new Date(now.getTime() - 86_400_000))) return "Yesterday";
  return formatInTimeZone(new Date(iso), tz, "EEE d MMM");
}

/** A notice as displayed: its id and the version shown (0121). A newer version (refreshed since) stays unread. */
export type Seen = { id: string; rev: number };
export type MarkResult = { marked: number; stale: string[]; unknown: string[] };

/** Where a mark comes from (0124 read provenance, CONTRACT-080 §4); stored only in the server's closed audit table. */
export type ReadVia = "app-game" | "app-booking" | "app-activity";
/** A database before 0124 has no `p_read_via`: after one such answer this session sends `p_items` only. */
let readViaUnsupported = false;
export function __resetReadVia() { readViaUnsupported = false; }

/** mark_notices_read_v (0121; 0124 adds p_read_via): marks exactly these (id, rev); `stale` = refreshed since shown. */
export async function markNotices(items: Seen[], rpc = (fn: string, args: object) => supabase.rpc(fn, args), readVia?: ReadVia): Promise<MarkResult> {
  let { data, error } = readVia && !readViaUnsupported
    ? await rpc("mark_notices_read_v", { p_items: items, p_read_via: readVia })
    : await rpc("mark_notices_read_v", { p_items: items });
  if (error && readVia && !readViaUnsupported && isMissingFunction(error)) {
    readViaUnsupported = true;                                    // retried once without it, remembered for the session
    ({ data, error } = await rpc("mark_notices_read_v", { p_items: items }));
  }
  if (error) throw error;
  const r = data as Partial<MarkResult> | null;
  const ids = (v: unknown) => (Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null);
  const stale = ids(r?.stale), unknown = ids(r?.unknown);
  if (!r || typeof r.marked !== "number" || !stale || !unknown) throw new Error("mark_notices_read_v: unexpected answer");
  return { marked: r.marked, stale, unknown };
}

/**
 * Marks these displayed notices read on the server, then in the cached list so the badges clear at once. True only when
 * the server answered; false (nothing changed on screen) when it refused or could not be reached, so the caller can try
 * again. A notice refreshed since it was shown (stale) stays unread and the list is read again. The cache is touched only
 * if the account is still the same (cache generation): never another account's.
 */
export async function markRead(qc: QueryClient, items: Seen[], rpc?: Parameters<typeof markNotices>[1],
                               generation: () => number = () => cacheGeneration(), readVia?: ReadVia): Promise<boolean> {
  if (items.length === 0) return true;
  const gen = generation();
  let r: MarkResult;
  try { r = await markNotices(items, rpc, readVia); } catch { return false; }
  if (gen !== generation()) return true;   // done on the server; this phone's cache now belongs to another account
  const now = new Date().toISOString();
  // review 6 Dec: only the exact versions the server marked. A stale one (refreshed since it was shown) or an unknown
  // one stays unread, and a newer version that reached the cache during the call is never marked by this answer.
  const done = new Set(items.filter((i) => !r.stale.includes(i.id) && !r.unknown.includes(i.id)).map((i) => `${i.id}@${i.rev}`));
  qc.setQueryData<Notice[]>(activityKey, (rows) => rows?.map((n) => (!n.read_at && done.has(`${n.id}@${n.rev}`) ? { ...n, read_at: now } : n)));
  // 0.8.0 (§3.5, R1): delivered notifications for exactly these versions leave the tray (a newer delivery stays)
  void clearRead(items.filter((i) => done.has(`${i.id}@${i.rev}`)).map((i) => ({ n: i.id, r: i.rev })));
  if (r.stale.length || r.unknown.length) refreshActivityList(qc);   // show what is there now
  refreshCounts(qc);                                           // both counts are the server's, read again (folded)
  void qc.invalidateQueries({ queryKey: conversationsKey });   // and the inbox's markers
  return true;
}

/**
 * Marking read (5 Dec decisions; ChatGPT's #281 review; Main's contract on #199). The server decides, atomically; the
 * app only says what its screen has shown, and only while that screen is visible:
 *   - chat: mark_conversation_read(p_match, p_upto_seq) with the highest message number on screen (0121: numbers follow
 *     commit order, so every message up to it has been shown). The server moves the player's read cursor forward
 *     (never back; the furthest of several devices wins), waits for a message being written, and answers whether
 *     anything is still unread. Not (or no longer) a member: `no_access`, nothing marked, the inbox is read again.
 *   - game and booking: that destination's own unread notices (except chat) with their versions, then the game or
 *     booking is read again, then mark_notices_read_v with exactly those (id, rev): a notice refreshed in place after
 *     the read has a newer version and stays unread.
 *   - every step: still the same account (cache generation) and the screen still visible.
 * The outcome is exact; a refused or lost mark is "failed" and is tried again (useMarkGameRead).
 */
export type ReadScope = "game" | "chat" | "booking";
export type MarkOptions = {
  /** chat: the highest message number on screen; none → nothing marked */
  uptoSeq?: number | null;
  /** game, booking: read it again now; true only when that read succeeded */
  refresh?: () => Promise<boolean>;
  /** the screen is still focused and the app in front */
  stillVisible?: () => boolean;
  /**
   * chat (Main's contract, review finding 2): rechecked immediately before the read-through is sent, after every
   * await — the end of the thread still in view, the same account and conversation, access not lost
   */
  stillValid?: () => boolean;
};
export { NoAccess } from "./access";
export type MarkDeps = {
  /** game/booking: this destination's own unread notices (chat excluded), with their versions */
  unreadSeen: (id: string, scope: "game" | "booking") => Promise<Seen[]>;
  /** chat: the server's read-through; `unread` = something after it is still unread. Throws NoAccess when not a member */
  markChat: (matchId: string, uptoSeq: number) => Promise<{ readSeq: number; unread: boolean }>;
  /** game/booking: mark exactly these (a refreshed notice no longer matches) */
  markSeen: (rows: Seen[]) => Promise<MarkResult>;
  generation: () => number;
};
export type MarkOutcome = "marked" | "nothing" | "not-shown" | "hidden" | "switched" | "failed" | "no-access";

function afterMark(qc: QueryClient) {
  refreshActivityList(qc); refreshCounts(qc);                   // the list, and the counts (folded)
  void qc.invalidateQueries({ queryKey: conversationsKey });     // the inbox's unread markers
}

export async function markGameRead(qc: QueryClient, id: string, deps: MarkDeps = liveMarkDeps(), scope: ReadScope = "game",
                                   opts: MarkOptions = {}): Promise<MarkOutcome> {
  const gen = deps.generation();
  const visible = opts.stillVisible ?? (() => true);
  if (!visible()) return "hidden";
  if (scope === "chat") {
    const upto = opts.uptoSeq ?? null;
    if (upto === null) return "not-shown";                        // no message loaded: nothing has been shown
    if (!visible() || (opts.stillValid && !opts.stillValid())) return "hidden";   // rechecked right before the call
    if (gen !== deps.generation()) return "switched";
    let r: { readSeq: number; unread: boolean };
    try { r = await deps.markChat(id, upto); } catch (e) {
      if (e instanceof NoAccess) {
        if (gen !== deps.generation()) return "switched";        // another account's answer: nothing to close here
        afterMark(qc);                                            // counts and inbox read again (the inbox drops it)
        return "no-access";                                       // the screen closes the chat (ReadProof.onNoAccess)
      }
      return "failed";
    }
    if (gen !== deps.generation()) return "switched";             // done on the server; this cache is another account's
    afterMark(qc);
    void clearRead([{ c: id, s: r.readSeq }]);                     // chat notifications up to what was read leave the tray
    return r.unread ? "not-shown" : "marked";                     // still unread: a newer message, shown on the next read
  }
  if (!opts.refresh) return "not-shown";                          // the game or booking must be read again first
  let rows: Seen[];
  try { rows = await deps.unreadSeen(id, scope); } catch { return "failed"; }
  if (rows.length === 0) return "nothing";
  if (gen !== deps.generation()) return "switched";
  if (!visible()) return "hidden";
  try { if (!(await opts.refresh())) return "failed"; } catch { return "failed"; }
  if (gen !== deps.generation()) return "switched";
  if (!visible()) return "hidden";
  let r: MarkResult;
  try { r = await deps.markSeen(rows); } catch { return "failed"; }
  if (gen !== deps.generation()) return "switched";
  afterMark(qc);
  return r.marked > 0 ? "marked" : r.stale.length > 0 ? "not-shown" : "nothing";   // stale: refreshed since; shown next
}
function liveMarkDeps(): MarkDeps {
  return {
    unreadSeen: async (id, scope) => {
      const { data, error } = scope === "booking"
        ? await supabase.from("notifications").select("id, rev").eq("booking_id", id).neq("kind", "match_message").is("read_at", null)
        : await supabase.from("notifications").select("id, rev").eq("match_id", id).neq("kind", "match_message").is("read_at", null);
      if (error) throw error;
      return (data ?? []) as Seen[];
    },
    markChat: async (matchId, uptoSeq) => {
      const { data, error } = await supabase.rpc("mark_conversation_read", { p_match: matchId, p_upto_seq: uptoSeq });
      if (error) {
        if (isNoAccess(error)) throw new NoAccess();
        throw error;   // `busy` included: a removal, leave or cancellation is committing → "failed", retried
      }
      const row = (Array.isArray(data) ? data[0] : data) as { read_seq?: unknown; unread?: unknown } | null;
      if (!row || typeof row.read_seq !== "number" || typeof row.unread !== "boolean") throw new Error("mark_conversation_read: unexpected answer");
      return { readSeq: row.read_seq, unread: row.unread };
    },
    markSeen: (rows) => markNotices(rows),
    generation: () => cacheGeneration(),
  };
}

/**
 * Visible = this screen is focused AND the app is in front. `since` is when it last became visible (0 while hidden),
 * so a screen can require a read that finished during this visit (never data cached from an earlier one).
 */
export function useScreenVisible() {
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(AppState.currentState !== "background" && AppState.currentState !== "inactive");
  const [since, setSince] = useState(0);
  const on = focused && active;
  const ref = useRef(on);
  ref.current = on;
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => { const a = st === "active"; ref.current = a && ref.current; setActive(a); });
    return () => sub.remove();
  }, []);
  useEffect(() => { setSince(on ? Date.now() : 0); }, [on]);
  const isOn = useCallback(() => ref.current, []);
  return { on: on && since > 0, since, isOn };
}

/**
 * What the screen proves it has shown: `ok` (its own latest read succeeded and shows this game to this player; the chat
 * also as a member), `at` (when that read finished, this phone's clock, compared only with `since`), and per scope
 * `through` (chat) or `refresh` (game).
 */
export type ReadProof = {
  ok: boolean; at: number; uptoSeq?: number | null; refresh?: () => Promise<boolean>; stillValid?: () => boolean;
  /** chat: the server refused the read-through (no_access): close the chat at once (review 6 Dec, #279 9ef1dd4f) */
  onNoAccess?: () => void;
};

/**
 * On a game or chat screen: mark the game's notices read while the screen is visible, after a read made during this
 * visit, and again whenever this scope's count changes or a newer message is shown (a new message read once seen).
 */
export const MARK_RETRY_MS = [2_000, 8_000, 30_000];
export function useMarkGameRead(matchId: string | undefined, proof: ReadProof, signedIn: boolean, scope: ReadScope = "game") {
  const qc = useQueryClient();
  const visible = useScreenVisible();
  // marked again whenever this scope's count changes while shown (a new notice for what is on screen)
  const bell = useUnreadCount({ signedIn: signedIn && scope !== "chat" }).data;
  const chats = useUnreadMessages({ signedIn: signedIn && scope === "chat" }).data;
  const fresh = proof.ok && visible.on && proof.at >= visible.since;
  const refresh = useRef(proof.refresh);
  refresh.current = proof.refresh;
  const stillValid = useRef(proof.stillValid);
  stillValid.current = proof.stillValid;
  const onNoAccess = useRef(proof.onNoAccess);
  onNoAccess.current = proof.onNoAccess;
  const uptoSeq = scope === "chat" ? proof.uptoSeq ?? null : null;
  // one mark at a time per screen; a trigger during one runs again after it (never dropped); a failed mark is tried
  // again after 2 s, 8 s and 30 s while the screen stays visible (review 5 Dec)
  const running = useRef(false);
  const again = useRef(false);
  const failures = useRef(0);
  const [tick, setTick] = useState(0);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; clearTimeout(timer.current); }; }, []);
  // a new visit (or another game) starts with a clean slate; leaving stops any retry
  useEffect(() => { failures.current = 0; clearTimeout(timer.current); }, [matchId, visible.since]);
  useEffect(() => {
    if (!matchId || !signedIn || !visible.on || !proof.ok) return;
    if (scope === "chat" && !fresh) return;
    if (running.current) { again.current = true; return; }
    running.current = true;
    void markGameRead(qc, matchId, undefined, scope, {
      uptoSeq, stillVisible: visible.isOn, stillValid: () => (stillValid.current ? stillValid.current() : true), refresh: scope !== "chat" ? () => (refresh.current ? refresh.current() : Promise.resolve(false)) : undefined,
    }).then((outcome) => {
      running.current = false;
      if (!mounted.current) return;
      if (outcome === "no-access") { again.current = false; onNoAccess.current?.(); return; }   // never retried
      if (outcome === "failed" && failures.current < MARK_RETRY_MS.length) {
        const wait = MARK_RETRY_MS[failures.current++];
        clearTimeout(timer.current);
        timer.current = setTimeout(() => { if (mounted.current && visible.isOn()) setTick((n) => n + 1); }, wait);
      } else if (outcome !== "failed") failures.current = 0;
      if (again.current) { again.current = false; setTick((n) => n + 1); }
    });
    // `at` itself is not a dependency for the game scope: its own refresh would start it again
  }, [matchId, signedIn, visible.on, visible.isOn, proof.ok, fresh, uptoSeq, scope, bell, chats, qc, tick]);
}

/**
 * The game a notice is about, in one line ("Padel · Today 20:00 · Tripoli Sports Centre"), from the player's own agenda
 * (my_agenda: games they organise, joined or asked to join). Never the message text, which notices do not carry (0102).
 * Null when the notice has no game or the game is not in the agenda (nothing is fetched for it).
 */
export function noticeGameLine(n: Pick<Notice, "match_id">, agenda: { kind: string; id: string; start_at: string; title: string | null; club_name: string; timezone: string }[] | undefined, now: Date = new Date()): string | null {
  if (!n.match_id || !agenda) return null;
  const g = agenda.find((r) => r.kind === "match" && r.id === n.match_id);
  if (!g) return null;
  const when = gameWhen(g.start_at, null, g.timezone, now);
  return [g.title, `${when.day} ${when.time}`, g.club_name].filter(Boolean).join(" · ");
}
