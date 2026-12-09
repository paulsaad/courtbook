/** CONTRACT-080 §3: the three switches, as one object (rev 2) or a one-row list. Pure (no app imports), so the local
 *  database harness runs it against the real answers (mobile/e2e/db). */
export type PushPrefs = { messages: boolean; games: boolean; bookings: boolean };
export function parsePrefs(data: unknown): PushPrefs {
  const r = (Array.isArray(data) ? data[0] : data) as Partial<PushPrefs> | null;
  if (!r || typeof r.messages !== "boolean" || typeof r.games !== "boolean" || typeof r.bookings !== "boolean") throw new Error("push_preferences: unexpected answer");
  return { messages: r.messages, games: r.games, bookings: r.bookings };
}
