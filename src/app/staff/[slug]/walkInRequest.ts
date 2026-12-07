/**
 * 0128 (campaign §4): one request id per walk-in SUBMISSION. Every retry of that submission (a double click, a retry after
 * a lost answer) sends the same id, so the database returns the booking it already made instead of booking again or
 * answering "slot taken". Changing any detail makes a new submission (a new id). The id identifies the operation only:
 * the database re-checks the receptionist's rights on every call and answers a reused id from anyone else with
 * request_conflict.
 */
export type WalkIn = { club: string; court: string; start: string; end: string; name: string; phone: string };
export type Pending = { key: string; id: string } | null;

const keyOf = (w: WalkIn) => JSON.stringify([w.club, w.court, w.start, w.end, w.name.trim().replace(/\s+/g, " "), w.phone.trim()]);

/**
 * Unresolved submissions survive a refresh, a closed tab and a closed browser: each is written to this browser's
 * storage BEFORE its request is sent, and removed only once its outcome is known (saved, or refused by the database).
 * A reload shows them ("may not have been saved") with Check / Book it now / Discard; every tab of the browser shares
 * them, so a second tab re-submitting the same details reuses the same request id. Kept 24 hours here (the database
 * keeps request ids 7 days); an older one is dropped with a notice to check the calendar.
 */
export type StoredPending = { id: string; key: string; w: WalkIn; at: number };
export type Store = Pick<Storage, "getItem" | "setItem">;
export const PENDING_TTL_MS = 24 * 3600_000;
const slotKey = (club: string) => `matchslot.desk.walkins.${club}`;
const memory = new Map<string, string>();   // storage refused (private mode): this page only, still one id per submission
const read = (store: Store | null, club: string): StoredPending[] => {
  let raw: string | null = null;
  try { raw = store ? store.getItem(slotKey(club)) : memory.get(slotKey(club)) ?? null; } catch { raw = memory.get(slotKey(club)) ?? null; }
  try { const v = JSON.parse(raw ?? "[]"); return Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string" && typeof x.key === "string" && x.w) : []; } catch { return []; }
};
const write = (store: Store | null, club: string, list: StoredPending[]) => {
  const v = JSON.stringify(list);
  memory.set(slotKey(club), v);
  try { store?.setItem(slotKey(club), v); } catch { /* memory copy kept */ }
};
/** Live unresolved submissions, and those older than the limit (dropped here, reported once by the caller). */
export function readPending(store: Store | null, club: string, now = Date.now()): { live: StoredPending[]; expired: StoredPending[] } {
  const all = read(store, club);
  const live = all.filter((p) => now - p.at < PENDING_TTL_MS), expired = all.filter((p) => now - p.at >= PENDING_TTL_MS);
  if (expired.length) write(store, club, live);
  return { live, expired };
}
/** The request id for this submission (reusing an unresolved one with the same details), recorded before sending. */
export function beginSubmission(store: Store | null, w: WalkIn, newId: () => string = () => crypto.randomUUID(), now = Date.now()): StoredPending {
  const key = keyOf(w);
  const { live } = readPending(store, w.club, now);
  const same = live.find((p) => p.key === key);
  if (same) return same;
  const p: StoredPending = { id: newId(), key, w, at: now };
  write(store, w.club, [...live, p]);
  return p;
}
/** The outcome is known (saved, or refused by the database): the submission is no longer pending. */
export function resolveSubmission(store: Store | null, club: string, id: string): void {
  write(store, club, read(store, club).filter((p) => p.id !== id));
}

/** The request id for this submission: the pending one if the details are unchanged, otherwise a new one. */
export function requestFor(pending: Pending, w: WalkIn, newId: () => string = () => crypto.randomUUID()): { key: string; id: string } {
  const key = keyOf(w);
  return pending && pending.key === key ? pending : { key, id: newId() };
}

type Res = { data: unknown; error: { message: string; code?: string } | null };
/**
 * The three calls, written at the call site with literal function names and argument objects (the website ↔ database
 * stage-compatibility check reads them from the source): staff_book_req (with p_request), staff_book, desk_request_outcome.
 */
export type DeskCalls = { bookReq: () => PromiseLike<Res>; bookOld: () => PromiseLike<Res>; outcome: () => PromiseLike<Res> };
export type Booked = Res & { replayed?: boolean; legacy?: boolean };

/**
 * Book through staff_book_req; where the database predates 0128 (the function does not exist: PostgREST PGRST202),
 * fall back to the old staff_book, so the website may be deployed before or after the migration.
 */
/**
 * The old call is used ONLY when this deployment is explicitly configured for it (NEXT_PUBLIC_DESK_LEGACY_BOOKING=1, for
 * a website deployed before its database has 0128). Otherwise a missing staff_book_req is an error (desk_update_required),
 * never a silent switch to booking without duplicate protection on a database that should have it.
 */
export const legacyBookingAllowed = () => process.env.NEXT_PUBLIC_DESK_LEGACY_BOOKING === "1";
export async function bookWalkIn(c: Pick<DeskCalls, "bookReq" | "bookOld">, allowLegacy = legacyBookingAllowed()): Promise<Booked> {
  const r = await c.bookReq();
  if (r.error?.code === "PGRST202") {
    if (!allowLegacy) return { data: null, error: { message: "desk_update_required", code: "PGRST202" } };
    return { ...(await c.bookOld()), legacy: true };
  }
  const row = Array.isArray(r.data) ? (r.data[0] as { replayed?: boolean } | undefined) : undefined;
  return { ...r, replayed: row?.replayed === true };
}

/** After a lost answer: did THIS submission land? true / false / null (could not check). Never another desk's booking. */
export async function requestLanded(outcome: DeskCalls["outcome"]): Promise<boolean | null> {
  let r: Res;
  try { r = await outcome(); } catch { return null; }
  if (r.error?.code === "PGRST202") return null;          // before 0128: unknown
  if (r.error || !Array.isArray(r.data)) return null;
  return r.data.length > 0;
}

export const DESK_UPDATE_REQUIRED = "This desk cannot book safely right now (MatchSlot's database needs an update). Nothing was booked. Please tell MatchSlot.";
export const PENDING_EXPIRED = "A walk-in entered more than a day ago was never confirmed. Check the calendar for it before booking it again.";
export const REQUEST_CONFLICT = "This booking request was already used with different details. Check the calendar, then enter the booking again.";
export const ALREADY_SAVED = "Already saved: an earlier try of this booking went through. Nothing was booked twice.";
export const SAVED_AFTER_DROP = "Saved. The connection dropped, but this booking is in the calendar.";
