/**
 * Read rules (0.8.0 plan §2.2 and §2.4; CONTRACT.md "Read rules"): a notice is marked read only when the content it is
 * about has been on screen (half visible, about 1 s, page visible and focused, same account). Never because a page was
 * opened. This module holds the pure parts: which content shows which notice, and the exact versions to mark.
 */

/** The game page's zones. `request:<requester id>` is one row in "Want to join". */
export type GameZone = "status" | "players" | "cancelled" | "court" | `request:${string}`;

/** The §2.2 per-kind map for the game page. A kind not in this map is NEVER marked read by the game page: it is read
 *  only when its own row is seen on the Bell page, until a mapping (with a test) is added here. */
export const GAME_KIND_ZONE: Readonly<Record<string, "status" | "players" | "cancelled" | "court" | "request">> = Object.freeze({
  join_request: "request",
  join_accepted: "status",
  join_declined: "status",
  player_removed: "status",
  player_joined: "players",
  player_left: "players",
  match_full_waiting: "players",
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
