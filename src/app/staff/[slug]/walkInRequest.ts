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
export async function bookWalkIn(c: Pick<DeskCalls, "bookReq" | "bookOld">): Promise<Booked> {
  const r = await c.bookReq();
  if (r.error?.code === "PGRST202") return { ...(await c.bookOld()), legacy: true };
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

export const REQUEST_CONFLICT = "This booking request was already used with different details. Check the calendar, then enter the booking again.";
export const ALREADY_SAVED = "Already saved: an earlier try of this booking went through. Nothing was booked twice.";
export const SAVED_AFTER_DROP = "Saved. The connection dropped, but this booking is in the calendar.";
