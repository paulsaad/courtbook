/**
 * The cancellation cutoff that applies to a booking (0127): the one recorded when it was made, or the club's current
 * one if that is lower. A later change by the club can only help a player who has already booked. Rows without a
 * record (none after 0127's backfill) use the club's value. The same rule as the server's least(recorded, club).
 */
export function effectiveCutoff(recorded: number | null | undefined, club: number): number {
  return typeof recorded === "number" && Number.isFinite(recorded) ? Math.min(recorded, club) : club;
}
