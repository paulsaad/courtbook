import type { AttendanceRow, LedgerEntry } from "./source";
import { timeIn } from "./format";

/** WS5/WS6 (pilot campaign): words for a booking's money entries and arrival record (draft 0152). No arithmetic. */
export type VoidState = { kind: "idle" } | { kind: "sending" } | { kind: "checking" } | { kind: "done" } | { kind: "uncertain" } | { kind: "refused"; text: string };

const KIND: Record<string, string> = { payment: "Payment", void: "Void", refund: "Refund", waiver: "Waived", adjustment: "Adjustment", price_change: "Price change" };
const METHOD: Record<string, string> = { cash: "cash", card: "card", online: "online", whish: "Whish", omt: "OMT" };

export function entryWords(e: LedgerEntry, all: LedgerEntry[], tz: string): { title: string; detail: string } {
  const kind = KIND[e.kind] ?? e.kind;
  const method = e.method ? METHOD[e.method] ?? e.method : null;
  const who = e.actor_is_me ? "you" : e.actor_name ?? "another staff member";
  const reversed = e.reversed_by_entry !== null ? all.find((x) => x.entry_id === e.reversed_by_entry) : null;
  const parts = [`recorded by ${who}`];
  if (e.kind === "void" && e.reverses_entry !== null) parts.push(`voids entry #${e.reverses_entry}`);
  if (e.reversed_by_entry !== null) parts.push(reversed ? `voided at ${timeIn(reversed.recorded_at, tz)} (entry #${e.reversed_by_entry})` : `voided (entry #${e.reversed_by_entry})`);
  if (e.session_id) parts.push(e.session_open ? "drawer open" : "drawer closed");
  return { title: `${kind}${method ? ` · ${method}` : ""} #${e.entry_id}${e.reversed_by_entry !== null ? " · voided" : ""}`, detail: parts.join(" · ") };
}

export function attendanceLine(a: AttendanceRow, tz: string): string {
  const who = a.actor_is_me ? "you" : a.actor_name ?? "staff";
  const late = a.late_minutes && a.late_minutes > 0 ? ` (${a.late_minutes} min after the start)` : "";
  if (a.kind === "arrived") return `${a.current ? "" : "Earlier: "}Arrived ${timeIn(a.at, tz)}${late} · registered by ${who}`;
  if (a.kind === "no_show") return `${a.current ? "" : "Earlier: "}No-show ${timeIn(a.at, tz)} · marked by ${who}`;
  if (a.kind === "late_arrival") return `Late arrival registered ${timeIn(a.at, tz)}${late} by ${who}`;
  if (a.kind === "arrival_after_no_show") return `Arrival after a no-show registered ${timeIn(a.at, tz)}${late} by ${who}`;
  return `${a.kind} ${timeIn(a.at, tz)} · ${who}`;
}

const VOID_TEXT: Record<string, string> = {
  reason_required: "Write why you are voiding it.",
  not_your_entry: "Only the person who recorded a payment can void it. Ask the owner.",
  already_voided: "This payment was already voided (perhaps on another phone). The list now shows it.",
  too_late_ask_owner: "A payment can only be voided within 24 hours. Ask the owner.",
  session_closed_ask_owner: "Its cash drawer is closed, so it can't be voided here. Ask the owner.",
  refunded_ask_owner: "Money was refunded against this booking, so voiding is for the owner.",
  request_conflict: "That request was already used for something else. Close this screen and try again.",
  not_found: "This payment isn't visible to you any more.",
  forbidden: "You no longer have desk access at this club.",
  not_authenticated: "You're signed out. Sign in again.",
};
export function voidErrorText(code: string | undefined): string {
  if (code) for (const k of Object.keys(VOID_TEXT)) if (code.includes(k)) return VOID_TEXT[k];
  return "The server refused the void. Nothing was changed.";
}

/**
 * Final review (11 Dec, privacy D3): money records are append-only, so a void reason or a drawer note can never be
 * removed later. Staff are told so where they type one; names and phone numbers belong on the booking, which can be
 * anonymised, never in a permanent reason.
 */
export const PERMANENT_TEXT = "Kept permanently in the club\u2019s money records: please don\u2019t write names or phone numbers.";
