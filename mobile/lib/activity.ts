import { gameWhen } from "./gameFormat";
import { useEffect, useRef } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { formatInTimeZone } from "date-fns-tz";
import { supabase } from "./supabase";
import { cacheGeneration } from "./cacheGeneration";
import type { IconName } from "../components/Icon";

/**
 * Activity (docs/m3/04-ux-spec.md §4.7, 05-architecture.md §5.7): the player's own notices, newest
 * 50, read under their session (RLS: own rows only) — the same list the website shows. Notices are
 * marked read with mark_notifications_read (own unread rows only; the 0069 grant allows nothing but
 * read_at). Deleting notices is not in the app yet.
 */
export type Notice = { id: string; kind: string; match_id: string | null; booking_id?: string | null; body: string; created_at: string; read_at: string | null };

export const activityKey = ["activity"] as const;
export const ACTIVITY_LIMIT = 50;

/** Chat messages are counted and listed in Messages (5 Dec decision), never in the bell or the Activity list. */
export const MESSAGE_KIND = "match_message";

export async function fetchActivity(): Promise<Notice[]> {
  const { data, error } = await supabase.from("notifications")
    .select("id, kind, match_id, booking_id, body, created_at, read_at")   // booking_id: 0115 (#258)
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
 * The red count on the Home bell (5 Dec decision: the only unread indicator in the app's navigation). Every unread notice
 * of the signed-in player, not only the newest 50 the list loads (Main's contract, docs/notifications/CONTRACT.md §1).
 * A count-only request on the existing table (RLS: own rows), chat messages excluded (Messages counts those),
 * which needs no migration. Small: no rows are sent. It lives under the Activity key, so every refresh of Activity
 * (marking read, Realtime, pull) refreshes it too. Polled every 60 s only while the bell is on screen.
 */
export const unreadKey = ["activity", "unread"] as const;
export async function fetchUnreadCount(): Promise<number> {
  // the bell: every unread notice EXCEPT chat messages (those are the Messages icon's), so nothing is counted twice.
  // 0115's unread_notice_count counts ALL kinds, so it is not used for the bell (Main asked for a kind-aware count).
  const { count, error } = await supabase.from("notifications").select("id", { count: "exact", head: true })
    .is("read_at", null).neq("kind", "match_message");
  if (error) throw error;
  return count ?? 0;
}

/**
 * The Messages icon's count (5 Dec decision): unread CONVERSATIONS, not messages. The server keeps at most one unread
 * chat notice per game (contract §2: "at most one unread per game"), read under the player's own session (RLS). Only
 * games whose chat the player can open count (organiser or accepted, from my_agenda; hidden games are not in it), so a
 * game the player left can never leave the badge stuck. Read state is the server's: the same on every device.
 */
export const unreadChatsKey = ["activity", "chats"] as const;
export async function fetchUnreadChatGames(): Promise<string[]> {
  const { data, error } = await supabase.from("notifications").select("match_id").eq("kind", "match_message").is("read_at", null);
  if (error) throw error;
  return [...new Set(((data ?? []) as { match_id: string | null }[]).map((r) => r.match_id).filter((m): m is string => !!m))];
}
export function useUnreadChatGames({ signedIn }: { signedIn: boolean }) {
  return useQuery({ queryKey: unreadChatsKey, enabled: signedIn, staleTime: 30_000, refetchInterval: 60_000, refetchOnWindowFocus: "always", queryFn: fetchUnreadChatGames });
}
/** Games whose conversation this player can open: organiser or accepted (the chat's own rule, 0072). */
export function chatGames(agenda: { kind: string; id: string; role: string | null }[] | undefined): Set<string> {
  return new Set((agenda ?? []).filter((r) => r.kind === "match" && (r.role === "organizer" || r.role === "accepted")).map((r) => r.id));
}
export function unreadConversations(unread: string[] | undefined, agenda: Parameters<typeof chatGames>[0]): number {
  if (!unread || !agenda) return 0;
  const open = chatGames(agenda);
  return unread.filter((m) => open.has(m)).length;
}
export function useUnreadCount({ signedIn }: { signedIn: boolean }) {
  return useQuery({ queryKey: unreadKey, enabled: signedIn, staleTime: 30_000, refetchInterval: 60_000, refetchOnWindowFocus: "always", queryFn: fetchUnreadCount });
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
  | { pathname: "/chat/[id]" | "/game/[id]" | "/booking/[id]"; params: { id: string }; hint: string }
  | { pathname: "/bookings"; params: Record<string, never>; hint: string }
  | { pathname: "/profile"; params: Record<string, never>; hint: string };

/** Photo decisions (0111) open Profile, where the photo's current state is read from the server (never from the notice). */
export const PHOTO_NOTICE_KINDS = ["photo_approved", "photo_declined"] as const;

const BOOKING_NOTICE_KINDS = new Set(["booking_cancelled", "booking_changed", "booking_confirmed"]);

export function noticeTarget(n: Pick<Notice, "kind" | "match_id"> & { booking_id?: string | null }): NoticeTarget | null {
  // M12 (0114): a booking cancelled because of a problem on MatchSlot's side. Notices carry no booking id, so it opens
  // the player's bookings, where the cancelled booking and its refund are shown.
  if (n.kind === "booking_cancelled_platform") return { pathname: "/bookings", params: {}, hint: "Opens your bookings" };
  // the player's own booking changed by the club or confirmed by the server (0115, contract §2): Bookings until the
  // notice's booking_id is read (it needs 0115's column); a booking notice of a game has match_id and opens the game
  // 0115: a notice with booking_id opens that booking (the screen re-checks access); without it, Bookings
  if (n.booking_id && !n.match_id) return { pathname: "/booking/[id]", params: { id: n.booking_id }, hint: "Opens the booking" };
  if (BOOKING_NOTICE_KINDS.has(n.kind) && !n.match_id) return { pathname: "/bookings", params: {}, hint: "Opens your bookings" };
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

/**
 * Marks these notices read on the server, then in the cached list so the badges clear at once.
 * Best effort: a failure changes nothing on screen and the next visit tries again.
 */
export async function markRead(qc: QueryClient, ids: string[], rpc = (fn: string, args: object) => supabase.rpc(fn, args)) {
  if (ids.length === 0) return;
  const { error } = await rpc("mark_notifications_read", { p_ids: ids });
  if (error) return;
  const now = new Date().toISOString();
  qc.setQueryData<Notice[]>(activityKey, (rows) => rows?.map((r) => (ids.includes(r.id) && !r.read_at ? { ...r, read_at: now } : r)));
  void qc.invalidateQueries({ queryKey: unreadKey });        // the bell's count is the server's, read again
  void qc.invalidateQueries({ queryKey: unreadChatsKey });   // and the Messages count
}

/**
 * Opening a game or its chat marks ALL that game's unread notices read on the server, including ones this phone has not
 * loaded (contract §3, the method to use until mark_notices_read_for ships with 0115): this game's unread ids, read
 * under the player's own session, then mark_notifications_read. Other devices see it on their next refresh.
 * Only if the account is still the same afterwards (cache generation): an old answer never touches another account.
 */
export type ReadScope = "game" | "chat";
export async function markGameRead(qc: QueryClient, matchId: string, deps: {
  unreadIds: (matchId: string, scope: ReadScope) => Promise<string[]>;
  rpc?: (fn: string, args: object) => PromiseLike<{ error: unknown }>;   // tests only; the app uses markRead's own
  generation: () => number;
} = liveMarkDeps(), scope: ReadScope = "game") {
  const gen = deps.generation();
  // 0115's mark_notices_read_for(p_match) marks ALL of a game's notices (chat included), so it is not used here: the
  // chat and the game screen each mark their own kinds (Main asked for a kind-aware variant).
  let ids: string[];
  try { ids = await deps.unreadIds(matchId, scope); } catch { return; }       // best effort: the next visit tries again
  if (ids.length === 0 || gen !== deps.generation()) return;
  await (deps.rpc ? markRead(qc, ids, deps.rpc as never) : markRead(qc, ids));
}
function liveMarkDeps() {
  return {
    // the chat marks its messages; the game screen marks everything else about the game (5 Dec: two separate counts)
    unreadIds: async (matchId: string, scope: ReadScope) => {
      const { data, error } = scope === "chat"
        ? await supabase.from("notifications").select("id").eq("match_id", matchId).eq("kind", "match_message").is("read_at", null)
        : await supabase.from("notifications").select("id").eq("match_id", matchId).neq("kind", "match_message").is("read_at", null);
      if (error) throw error;
      return ((data ?? []) as { id: string }[]).map((r) => r.id);
    },
    generation: () => cacheGeneration(),
  };
}

/** Opening a booking marks its notices read (0115 mark_notices_read_for p_booking). Generation-guarded, best effort. */
export async function markBookingRead(qc: QueryClient, bookingId: string,
  markFor: (a: { p_booking: string }) => Promise<{ error: unknown }> = async (a) => await supabase.rpc("mark_notices_read_for", { p_booking: a.p_booking }),
  generation: () => number = () => cacheGeneration()) {
  const gen = generation();
  const r = await markFor({ p_booking: bookingId }).catch((e: unknown) => ({ error: e }));
  if (r && !r.error && gen === generation()) void qc.invalidateQueries({ queryKey: activityKey });
}

/**
 * On a game or chat screen: mark the game's notices read when it opens, and again whenever the bell's count changes
 * while the player is looking at it (a new message notice arriving for this game is read at once).
 */
export function useMarkGameRead(matchId: string | undefined, ready: boolean, signedIn: boolean, scope: ReadScope = "game") {
  const qc = useQueryClient();
  // marked again whenever this scope's count changes while the screen is open (a new message read at once in the chat)
  const bell = useUnreadCount({ signedIn: signedIn && scope === "game" }).data;
  const chats = useUnreadChatGames({ signedIn: signedIn && scope === "chat" }).data?.join(",");
  useEffect(() => {
    if (!matchId || !ready || !signedIn) return;
    void markGameRead(qc, matchId, undefined, scope);
  }, [matchId, ready, signedIn, scope, bell, chats, qc]);
}

/** Unread ids among `rows` (optionally only one game's), each marked once per screen visit. */
export function useMarkRead(rows: Notice[] | undefined, matchId?: string) {
  const qc = useQueryClient();
  const sent = useRef(new Set<string>());
  const ids = (rows ?? []).filter((r) => !r.read_at && (matchId == null || r.match_id === matchId) && !sent.current.has(r.id)).map((r) => r.id);
  const key = ids.join(",");
  useEffect(() => {
    if (!key) return;
    const list = key.split(",");
    list.forEach((id) => sent.current.add(id));
    void markRead(qc, list);
  }, [key, qc]);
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
