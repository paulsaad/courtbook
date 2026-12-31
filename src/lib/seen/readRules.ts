/**
 * Read rules (0.8.0 plan §2.2 and §2.4; CONTRACT.md "Read rules"): a notice is marked read only when the content it is
 * about has been on screen (half visible, about 1 s, page visible and focused, same account). Never because a page was
 * opened. This module holds the pure parts: which content shows which notice, and the exact versions to mark.
 */

/** The game page's zones (7 Dec review, §7): each is the element that SHOWS the notice's content, rendered as a zone only
 *  while it shows it. `request:<requester id>` is one row in "Want to join". */
export type GameZone = "status:accepted" | "status:declined" | "status:waiting" | "players" | "cancelled" | "court" | `request:${string}`;

/**
 * Notice kind -> the content that must have been seen (recipient in brackets):
 *  - join_accepted (requester): "you're in" on the header's organiser line, only while the player is in;
 *  - join_declined, player_removed (requester / removed player; both are stored as declined): "You're not in this
 *    game." in the actions, only while declined;
 *  - match_full_waiting (the WAITING requester, not the organiser): "This game is full. You're on the waiting list"
 *    in the actions, only while still pending;
 *  - player_joined, player_left (organiser): the players section;
 *  - match_cancelled: the header's status pill, only when the game is cancelled;
 *  - booking_moved, booking_unlinked, court_resolved, court_lost: the header's time and court block (it always shows
 *    the current time and court; court_lost is in the category list but no function sends it today).
 * A kind not in this map is NEVER marked read by the game page.
 */
export const GAME_KIND_ZONE: Readonly<Record<string, "status:accepted" | "status:declined" | "status:waiting" | "players" | "cancelled" | "court" | "request">> = Object.freeze({
  join_request: "request",
  join_accepted: "status:accepted",
  join_declined: "status:declined",
  player_removed: "status:declined",
  match_full_waiting: "status:waiting",
  player_joined: "players",
  player_left: "players",
  match_cancelled: "cancelled",
  booking_moved: "court",
  booking_unlinked: "court",
  court_resolved: "court",
  court_lost: "court",
});

export type SeenItem = { id: string; rev: number };
export type GameNotice = SeenItem & { kind: string; actor_id: string | null };

/** The zone whose content a game notice is about, or null (never marked by the game page). A join request without its
 *  requester is never marked by the game page: there is no row that shows it. */
export function gameZoneOf(n: Pick<GameNotice, "kind" | "actor_id">): GameZone | null {
  const z = GAME_KIND_ZONE[n.kind];
  if (!z) return null;
  if (z === "request") return n.actor_id ? `request:${n.actor_id}` : null;
  return z;
}

/** The exact (id, rev) key. A notice refreshed in place is a different key: an older version never clears a newer one. */
export const keyOf = (i: SeenItem) => `${i.id}@${i.rev}`;

export const isSeenItem = (x: unknown): x is SeenItem =>
  !!x && typeof (x as SeenItem).id === "string" && Number.isInteger((x as SeenItem).rev);

export const SEEN_MS = 1000;
export const VISIBLE_RATIO = 0.5;
export const RETRY_MS = [2000, 8000, 30000] as const;
export type ReadVia = "web-game" | "web-bell";

/** The game page's unread notices grouped by the zone that shows them; kinds without a zone are left out (never marked
 *  here). Malformed rows are dropped. */
export function gameNoticeZones(rows: unknown): Record<string, SeenItem[]> {
  const out: Record<string, SeenItem[]> = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!isSeenItem(r) || typeof (r as GameNotice).kind !== "string") continue;
    const a = (r as GameNotice).actor_id;
    const z = gameZoneOf({ kind: (r as GameNotice).kind, actor_id: typeof a === "string" ? a : null });
    if (!z) continue;
    (out[z] ??= []).push({ id: r.id, rev: r.rev });
  }
  return out;
}
