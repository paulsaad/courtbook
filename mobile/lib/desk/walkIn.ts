import { friendlyError } from "../../shared/types";

/**
 * Walk-in booking at the desk, on the phone: the same rules as the website (src/app/staff/[slug]/walkInRequest.ts,
 * 0128). One request id per SUBMISSION: every retry of that submission (a second tap, a retry after a lost answer,
 * the app reopened after it was killed) sends the same id, so the database returns the booking it already made instead
 * of booking twice. Changing any detail makes a new submission. The database re-checks the receptionist's rights on
 * every call and answers a reused id from anyone else with request_conflict.
 *
 * Unresolved submissions are kept per account AND club (deskScope) until their outcome is known, so the app can
 * settle them after a restart; they are removed on the outcome, after 24 hours, and on sign-out (forgetAll).
 */
export type WalkIn = { club: string; court: string; start: string; end: string; name: string; phone: string };
export type Pending = { id: string; key: string; w: WalkIn; at: number };
export type KV = { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void>; del(k: string): Promise<void> };

export const PENDING_TTL_MS = 24 * 3600_000;
const PREFIX = "matchslot.desk.walkins.";

export const keyOf = (w: WalkIn) => JSON.stringify([w.club, w.court, w.start, w.end, w.name.trim().replace(/\s+/g, " "), w.phone.trim()]);

async function read(kv: KV, scope: string): Promise<Pending[]> {
  try {
    const v = JSON.parse((await kv.get(PREFIX + scope)) ?? "[]");
    return Array.isArray(v) ? v.filter((p) => p && typeof p.id === "string" && p.w && typeof p.w.name === "string").map((p) => ({ ...p, key: keyOf(p.w) })) : [];
  } catch { return []; }
}
async function write(kv: KV, scope: string, list: Pending[]) {
  if (list.length === 0) await kv.del(PREFIX + scope);
  else await kv.set(PREFIX + scope, JSON.stringify(list.map(({ id, w, at }) => ({ id, w, at }))));
}

/** Unresolved submissions still within 24 hours (older ones are dropped and returned for a one-time notice). */
export async function pendingWalkIns(kv: KV, scope: string, now = Date.now()): Promise<{ live: Pending[]; expired: Pending[] }> {
  const all = await read(kv, scope);
  const live = all.filter((p) => now - p.at < PENDING_TTL_MS), expired = all.filter((p) => now - p.at >= PENDING_TTL_MS);
  if (expired.length) await write(kv, scope, live);
  return { live, expired };
}

/** The request id for this submission (reusing an unresolved one with the same details), recorded BEFORE sending. */
export async function beginWalkIn(kv: KV, scope: string, w: WalkIn, newId: () => string, now = Date.now()): Promise<Pending> {
  const { live } = await pendingWalkIns(kv, scope, now);
  const key = keyOf(w);
  const same = live.find((p) => p.key === key);
  if (same) return same;
  const p: Pending = { id: newId(), key, w, at: now };
  await write(kv, scope, [...live, p]);
  return p;
}

/** The outcome is known (booked, refused or withdrawn): forget the submission and the guest's details with it. */
export async function settleWalkIn(kv: KV, scope: string, id: string): Promise<void> {
  await write(kv, scope, (await read(kv, scope)).filter((p) => p.id !== id));
}

/** Sign-out or account change: no guest name or phone outlives the receptionist's session on this phone. */
export async function forgetAllWalkIns(kv: KV & { keys?(): Promise<string[]> }): Promise<number> {
  const keys = (await kv.keys?.()) ?? [];
  let n = 0;
  for (const k of keys) if (k.startsWith(PREFIX)) { await kv.del(k); n++; }
  return n;
}

export type Outcome =
  | { kind: "booked"; booking_id: string; replayed: boolean }
  | { kind: "refused"; code: string; text: string }   // the database said no: nothing was booked; safe to change and retry
  | { kind: "withdrawn" }                              // discarded before it landed: nothing was booked
  | { kind: "uncertain"; text: string };               // the answer was lost: it may or may not be booked. NEVER "failed"

/** Codes that mean the database decided and booked nothing (the website's list, 0128 + earlier desk rules). */
const REFUSALS = [
  // staff_book (0071 and later) and the slot rules every booking passes (grid, opening hours, past, window)
  "slot_taken", "bad_duration", "bad_range", "too_long", "name_required", "walk_in_too_old", "club_not_found", "court_not_found",
  "outside_opening_hours", "not_on_grid", "slot_in_past", "beyond_booking_window", "23P01",
  // 0128's request record and the rights check (every call)
  "forbidden", "request_conflict", "request_required", "not_authenticated"];

/** One place that turns staff_book_req's answer (or error) into what the desk says. */
export function classify(result: { data?: unknown; error?: { message?: string; code?: string } | null; networkLost?: boolean }): Outcome {
  if (result.networkLost) return { kind: "uncertain", text: "We couldn't confirm whether this walk-in was saved. Check before booking again." };
  const msg = result.error?.message ?? "";
  if (result.error) {
    if (msg.includes("request_withdrawn")) return { kind: "withdrawn" };
    const code = REFUSALS.find((c) => msg.includes(c));
    if (code) return { kind: "refused", code, text: code === "request_conflict" ? "These details were already sent differently. Check the calendar." : friendlyError(msg) };
    // a server error that is not a decision (timeout, 5xx, unknown): it may still have landed
    return { kind: "uncertain", text: "We couldn't confirm whether this walk-in was saved. Check before booking again." };
  }
  const row = (Array.isArray(result.data) ? result.data[0] : result.data) as { booking_id?: string; replayed?: boolean } | undefined;
  if (row?.booking_id) return { kind: "booked", booking_id: row.booking_id, replayed: !!row.replayed };
  return { kind: "uncertain", text: "The answer was incomplete. Check before booking again." };
}

/** desk_request_outcome: a row means it landed; no row means the database never received it (safe to send again). */
export function outcomeFromCheck(rows: readonly { booking_id: string | null; booking_status: string | null }[] | null): "landed" | "not_received" {
  return rows && rows.length > 0 && rows[0].booking_id ? "landed" : "not_received";
}
