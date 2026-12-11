import type { Read } from "./source";
import type { CashSession } from "./types";

/**
 * The cash drawer after an answer the app could not read (offline, timeout, a server error that is not a decision).
 * The app never says "nothing changed" then: it re-reads the caller's drawer (my_cash_session) and says what the
 * server shows now. Opening is safe to retry (a second open is refused session_already_open); closing reports the
 * difference only when the server answered it — after a lost answer the difference is on the server's record.
 */
const DECIDED = ["session_already_open", "bad_amount", "note_required", "session_closed", "not_found", "forbidden", "not_authenticated"];

/** A refusal the database returned: it decided, so nothing changed by this call. */
export function isDecided(message: string): boolean {
  return DECIDED.some((c) => message.includes(c));
}

export function drawerAfterUncertain(what: "open" | "close", now: Read<CashSession | null> | undefined, sessionId?: string): { ok: boolean; text: string } {
  if (!now || now.kind !== "ok") return { ok: false, text: "The answer was lost and the drawer could not be re-read. Pull down to check your drawer before trying again." };
  const open = now.value;
  if (what === "open") {
    return open ? { ok: true, text: "The answer was lost, but the server shows your drawer open now." }
      : { ok: false, text: "The answer was lost; the server shows no open drawer. You can try opening it again." };
  }
  if (!open || open.session_id !== sessionId) return { ok: true, text: "The answer was lost, but the server shows this drawer closed. Its count and difference are on the server's record (see Reports or ask the owner)." };
  return { ok: false, text: "The answer was lost; the server shows your drawer still open. You can try closing it again." };
}
