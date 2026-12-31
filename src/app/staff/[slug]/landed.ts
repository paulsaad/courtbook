/**
 * R1 (Session B's release validation, Paul 26 Nov: staff must not be left uncertain whether it succeeded).
 * After a desk action fails — no answer (lost connection) or a refusal that may come from the desk's own earlier try
 * whose answer was lost — the calendar reads whether the action's RESULT is now in the database:
 *   true  = a matching result is there. It may be this request's, an earlier try's, or ANOTHER staff member's doing
 *           the same thing (Paul's review of #98): there is no request id to tell them apart, so the desk is shown what
 *           the calendar now holds and is never told that this request succeeded;
 *   false = no matching result yet. After a refusal, the refusal stands. After no answer, it is NOT proof that the
 *           request will never be saved (it may still commit): the desk is told it could not be confirmed;
 *   null  = could not check (still no connection).
 * Each check is one small read under the staff's own row-level security; nothing is written.
 */
type Res = { data: unknown; error: unknown };
type Q = { eq: (c: string, v: unknown) => Q; maybeSingle: () => PromiseLike<Res> };
/**
 * M1 (0125): bookings are read through the desk functions, never the table, so these checks keep working once the
 * table policy is narrowed to the owner (0126). Blocks keep their own staff read policy and are read directly.
 */
export type Reader = {
  from: (t: "blocks") => { select: (c: string) => Q };
  rpc: (fn: "desk_booking" | "desk_walk_in_landed" | "desk_request_outcome", args: Record<string, unknown>) => PromiseLike<Res>;
};

const one = async (q: Q): Promise<boolean | null> => {
  const { data, error } = await q.maybeSingle();
  return error ? null : data != null;
};

type DeskRow = { id: string; court_id: string | null; start_at: string; end_at: string; status: string };
/** The booking as the desk may see it now: the row, null (none visible), or undefined (could not check). */
const deskBooking = async (db: Reader, bookingId: string): Promise<DeskRow | null | undefined> => {
  let res: Res;
  try { res = await db.rpc("desk_booking", { p_booking: bookingId }); } catch { return undefined; }
  if (res.error || !Array.isArray(res.data)) return undefined;
  return (res.data[0] as DeskRow | undefined) ?? null;
};
const sameInstant = (a: string, b: string) => new Date(a).getTime() === new Date(b).getTime();

export const landed = {
  /** staff_book: the walk-in this desk entered, on that court at that start */
  walkIn: async (db: Reader, courtId: string, startIso: string, endIso: string, name: string): Promise<boolean | null> => {
    let res: Res;
    try { res = await db.rpc("desk_walk_in_landed", { p_court: courtId, p_start: startIso, p_end: endIso, p_guest_name: name.trim() }); }
    catch { return null; }
    return res.error || typeof res.data !== "boolean" ? null : res.data;
  },
  /** staff_block: a block on that court with exactly that interval */
  block: (db: Reader, courtId: string, startIso: string, endIso: string) =>
    one(db.from("blocks").select("id").eq("court_id", courtId).eq("start_at", startIso).eq("end_at", endIso)),
  /** move_booking_priced: the booking now on the target court and time */
  moved: async (db: Reader, bookingId: string, courtId: string, startIso: string, endIso: string): Promise<boolean | null> => {
    const b = await deskBooking(db, bookingId);
    if (b === undefined) return null;
    return !!b && b.court_id === courtId && sameInstant(b.start_at, startIso) && sameInstant(b.end_at, endIso) && b.status === "confirmed";
  },
  /** club_cancel_booking / mark_no_show: the booking has that status now */
  status: async (db: Reader, bookingId: string, status: "cancelled" | "no_show"): Promise<boolean | null> => {
    const b = await deskBooking(db, bookingId);
    if (b === undefined) return null;
    return !!b && b.status === status;
  },
  /** removing a block: it is gone */
  blockGone: async (db: Reader, blockId: string) => {
    const r = await one(db.from("blocks").select("id").eq("id", blockId));
    return r === null ? null : !r;
  },
};

/** No answer, and no matching result found yet: uncertain, never "not saved" (Paul's review of #98, correction B). */
export const DESK_UNCONFIRMED = "Couldn't confirm whether this was saved. Check the calendar before trying again.";
/** No answer, and the calendar could not be checked either. */
export const DESK_UNREACHABLE = "Couldn't reach MatchSlot. Your action may have been saved. Check the calendar when the connection returns before trying again.";
/** A matching result is in the calendar, but it cannot be attributed to this request (correction A): say what is there. */
export const deskStateShown = (what: string) => `Couldn't confirm this request, but the calendar now shows ${what}. Check it before doing anything else.`;
