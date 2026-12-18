/** CONTRACT-080 §3: the three switches, as one object (rev 2) or a one-row list. Pure (no app imports), so the local
 *  database harness runs it against the real answers (mobile/e2e/db). */
/** s12 (0160): a fourth, `lessons`, when the server has it; absent on earlier stages (the switch is then not shown). */
export type PushPrefs = { messages: boolean; games: boolean; bookings: boolean; lessons?: boolean };
export function parsePrefs(data: unknown): PushPrefs {
  const r = (Array.isArray(data) ? data[0] : data) as Partial<PushPrefs> | null;
  if (!r || typeof r.messages !== "boolean" || typeof r.games !== "boolean" || typeof r.bookings !== "boolean") throw new Error("push_preferences: unexpected answer");
  if (r.lessons !== undefined && r.lessons !== null && typeof r.lessons !== "boolean") throw new Error("push_preferences: unexpected answer");
  return typeof r.lessons === "boolean" ? { messages: r.messages, games: r.games, bookings: r.bookings, lessons: r.lessons } : { messages: r.messages, games: r.games, bookings: r.bookings };
}
