/**
 * The cancellation cutoff that applies to a booking (0127): the more favourable (lower) of the one recorded when it was
 * made and the club's current one, at the moment it is read. A raise above the recorded value never applies; a
 * reduction applies while it is in force, and is not kept if the club raises the cutoff again (never above the
 * recorded value). Rows without a record (none after 0127's backfill) use the club's value. The same rule as the
 * server's least(recorded, club).
 */
export function effectiveCutoff(recorded: number | null | undefined, club: number): number {
  return typeof recorded === "number" && Number.isFinite(recorded) ? Math.min(recorded, club) : club;
}
