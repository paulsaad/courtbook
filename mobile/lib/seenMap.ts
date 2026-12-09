/**
 * Which content shows each notice (0.8.0 plan §2.2 point 2). A notice is marked read only when ITS content was on screen.
 *
 * Game page:
 *   join_request                                   → that requester's row in "Requests" (matched by actor_id)
 *   join_accepted, join_declined, player_removed   → the status card at the top (the player's own status)
 *   player_joined, player_left, match_full_waiting → the players section
 *   match_cancelled                                → the "Cancelled" banner (or the cancelled status card)
 *   booking_moved, booking_unlinked, court_resolved, court_lost → the court and time (the status card)
 * Booking page: the booking kinds → the booking summary.
 * Activity: every kind → its own row (the only place an unmapped kind is ever marked).
 *
 * A kind not listed is NEVER marked by the game or booking page. A new kind must be added here, with a test, before it
 * is marked anywhere but Activity.
 */
export const GAME_REGIONS: Readonly<Record<string, "status" | "players" | "cancelled" | "court">> = {
  join_accepted: "status", join_declined: "status", player_removed: "status",
  player_joined: "players", player_left: "players", match_full_waiting: "players",
  match_cancelled: "cancelled",
  booking_moved: "court", booking_unlinked: "court", court_resolved: "court", court_lost: "court",
};
export const BOOKING_KINDS = new Set(["booking_confirmed", "booking_changed", "booking_cancelled", "booking_cancelled_platform"]);

export const requestRegion = (profileId: string) => `request:${profileId}`;
export const rowRegion = (noticeId: string) => `row:${noticeId}`;

export function gameRegion(n: { kind: string; actor_id?: string | null }): string | null {
  if (n.kind === "join_request") return n.actor_id ? requestRegion(n.actor_id) : null;   // no requester: never here
  return GAME_REGIONS[n.kind] ?? null;
}
export function bookingRegion(n: { kind: string }): string | null {
  return BOOKING_KINDS.has(n.kind) ? "summary" : null;
}
