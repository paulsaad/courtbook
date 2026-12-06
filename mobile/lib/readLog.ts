/**
 * Privacy-safe diagnostics for the Bell and Messages counts (0.8.0 plan §2.2 points 8–11), shown in test builds under
 * Profile → Test tools → Connection log, for a screenshot when a count looks wrong.
 *
 * Allowed: times, fixed event names, yes/no values, the two counts, a fixed scope name, how many were marked, fixed
 * outcome codes. Never: IDs (notice, game, booking, user), names, message text, e-mails, phone numbers, tokens, keys or
 * URLs. Every field below is a number, a boolean or one of a fixed set of words, so nothing else CAN be logged: `add`
 * drops any entry that does not fit (tested).
 *
 * In memory only (the last LOG_SIZE entries); never sent anywhere.
 */
export const READ_LOG_SIZE = 40;

export const READ_EVENTS = ["realtime", "realtime-retry", "realtime-gave-up", "realtime-restart", "count-read", "mark-read", "shown"] as const;
export const REALTIME_STATUSES = ["joining", "SUBSCRIBED", "CHANNEL_ERROR", "TIMED_OUT", "CLOSED"] as const;
export const SCOPES = ["game", "booking", "chat", "activity"] as const;
export const OUTCOMES = ["ok", "failed", "stale", "skipped"] as const;
export const RESTART_REASONS = ["foreground", "online", "sign-in", "count-recovered"] as const;

export type ReadEvent = {
  at: number;
  ev: (typeof READ_EVENTS)[number];
  status?: (typeof REALTIME_STATUSES)[number];
  attempt?: number;
  delayS?: number;
  reason?: (typeof RESTART_REASONS)[number];
  ok?: boolean;
  notices?: number;
  messages?: number;
  scope?: (typeof SCOPES)[number];
  marked?: number;
  outcome?: (typeof OUTCOMES)[number];
};

const ENUMS: Partial<Record<keyof ReadEvent, readonly string[]>> = {
  ev: READ_EVENTS, status: REALTIME_STATUSES, scope: SCOPES, outcome: OUTCOMES, reason: RESTART_REASONS,
};
const NUMBERS = new Set<keyof ReadEvent>(["at", "attempt", "delayS", "notices", "messages", "marked"]);
const BOOLEANS = new Set<keyof ReadEvent>(["ok"]);

/** True only if every field is an allowed name with an allowed kind of value. */
export function allowedEntry(e: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(e)) {
    const key = k as keyof ReadEvent;
    if (v === undefined) continue;
    if (ENUMS[key]) { if (typeof v !== "string" || !ENUMS[key]!.includes(v)) return false; continue; }
    if (NUMBERS.has(key)) { if (typeof v !== "number" || !Number.isFinite(v)) return false; continue; }
    if (BOOLEANS.has(key)) { if (typeof v !== "boolean") return false; continue; }
    return false;
  }
  return typeof e.ev === "string" && typeof e.at === "number";
}

const entries: ReadEvent[] = [];
export const readLog = {
  add(e: Omit<ReadEvent, "at">, at = Date.now()): void {
    const entry = { at, ...e } as ReadEvent;
    if (!allowedEntry(entry as unknown as Record<string, unknown>)) return;
    entries.push(entry);
    if (entries.length > READ_LOG_SIZE) entries.splice(0, entries.length - READ_LOG_SIZE);
  },
  entries(): readonly ReadEvent[] { return entries; },
  clear(): void { entries.length = 0; },
};

/** One line per entry, for the Connection log. */
export function describeReadEvent(e: ReadEvent, now: number): string {
  const ago = `${Math.max(0, Math.round((now - e.at) / 1000))} s ago`;
  switch (e.ev) {
    case "realtime": return `${ago}: live updates ${e.status}`;
    case "realtime-retry": return `${ago}: live updates retry ${e.attempt} in ${e.delayS} s`;
    case "realtime-gave-up": return `${ago}: live updates stopped retrying (counts still refresh every 30 s)`;
    case "realtime-restart": return `${ago}: live updates restarted (${e.reason})`;
    case "count-read": return e.ok ? `${ago}: counts read: bell ${e.notices}, messages ${e.messages}` : `${ago}: counts read failed (last counts kept)`;
    case "mark-read": return `${ago}: marked read in ${e.scope}: ${e.marked ?? 0} (${e.outcome})`;
    case "shown": return `${ago}: ${e.scope} content shown`;
  }
}
