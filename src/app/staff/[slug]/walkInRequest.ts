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
 *
 * §4 (7 Dec): stored per club AND per staff account (`scope` = "<club>.<staff id>"), so a front-desk browser shared by
 * several receptionists never shows one account's unconfirmed walk-ins (a guest's name and phone) to another; opening
 * the calendar removes every other account's entries for that club from this browser (purgeForeign). The guest's name
 * and phone are kept only because "Book it now" must re-send exactly what was asked (the database compares a digest);
 * they are removed as soon as the outcome is known, after 24 hours, or when another account opens the calendar here.
 * The request is stored once (no second copy of the details).
 */
export type StoredPending = { id: string; key: string; w: WalkIn; at: number };
type Kept = { id: string; w: WalkIn; at: number };
export type Store = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem" | "key" | "length">>;
export const PENDING_TTL_MS = 24 * 3600_000;
const PREFIX = "matchslot.desk.walkins.";
const slotKey = (scope: string) => `${PREFIX}${scope}`;
/** The storage scope of one staff account at one club. */
export const deskScope = (club: string, staff: string) => `${club}.${staff}`;
const memory = new Map<string, string>();   // storage refused (private mode): this page only, still one id per submission
const read = (store: Store | null, club: string): StoredPending[] => {
  let raw: string | null = null;
  try { raw = store ? store.getItem(slotKey(club)) : memory.get(slotKey(club)) ?? null; } catch { raw = memory.get(slotKey(club)) ?? null; }
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string" && x.w && typeof x.w.name === "string").map((x: Kept) => ({ id: x.id, w: x.w, at: x.at, key: keyOf(x.w) })) : [];
  } catch { return []; }
};
const write = (store: Store | null, club: string, list: StoredPending[]) => {
  const v = JSON.stringify(list.map(({ id, w, at }) => ({ id, w, at })));   // the key is derived from w: not stored twice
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
export function beginSubmission(store: Store | null, w: WalkIn, newId: () => string = () => crypto.randomUUID(), now = Date.now(), scope = w.club): StoredPending {
  const key = keyOf(w);
  const { live } = readPending(store, scope, now);
  const same = live.find((p) => p.key === key);
  if (same) return same;
  const p: StoredPending = { id: newId(), key, w, at: now };
  write(store, scope, [...live, p]);
  return p;
}

/** WS10 (8 Dec): signing out removes every unconfirmed walk-in this browser holds (every club, every account), so a
 *  guest's name and phone never outlive the receptionist's session on a shared computer (before, they stayed up to 24
 *  hours, until another account opened that club's calendar). The trade-off, stated: an uncertain walk-in can then no
 *  longer be re-sent with its request id from this browser; the calendar (or the database's request record, 7 days)
 *  still shows whether it was saved. Returns how many lists were removed. */
export function forgetAllDeskWalkIns(store: Store | null): number {
  let n = 0;
  for (const k of [...memory.keys()]) if (k.startsWith(PREFIX)) { memory.delete(k); n++; }
  try {
    if (store && typeof store.length === "number" && store.key && store.removeItem) {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k && k.startsWith(PREFIX)) keys.push(k); }
      for (const k of keys) { store.removeItem(k); n++; }
    }
  } catch { /* storage refused: nothing stored there to remove */ }
  return n;
}
/** For sign-out forms: forgetAllDeskWalkIns on this browser's storage; never throws, never blocks the sign-out. */
export function forgetDeskWalkInsOnSignOut(): void {
  try { forgetAllDeskWalkIns(typeof window === "undefined" ? null : window.localStorage); } catch { /* sign-out goes on */ }
}

/** WS23 (9 Dec): on every page, for whoever is signed in now (null: nobody). Removes every unconfirmed walk-in list in
 *  this browser that is not this account's: every club, every other account, and the pre-§4 unscoped lists. Signing in
 *  as someone else, or a session that expired and was never signed out, therefore never leaves one receptionist's guest
 *  names and phones readable in the next person's browser storage, whichever page they open first. Returns how many
 *  lists were removed. */
export function purgeNotOwnedBy(store: Store | null, staff: string | null): number {
  const ownedBy = (k: string) => {
    if (!staff) return false;
    const scope = k.slice(PREFIX.length);
    const dot = scope.lastIndexOf(".");
    return dot > 0 && scope.slice(dot + 1) === staff;
  };
  let n = 0;
  for (const k of [...memory.keys()]) if (k.startsWith(PREFIX) && !ownedBy(k)) { memory.delete(k); n++; }
  try {
    if (store && typeof store.length === "number" && store.key && store.removeItem) {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k && k.startsWith(PREFIX) && !ownedBy(k)) keys.push(k); }
      for (const k of keys) { store.removeItem(k); n++; }
    }
  } catch { /* storage refused: nothing stored there to remove */ }
  return n;
}
/** For the app shell: purgeNotOwnedBy on this browser's storage; never throws, never blocks a page. */
export function purgeDeskWalkInsNotOwnedBy(staff: string | null): void {
  try { purgeNotOwnedBy(typeof window === "undefined" ? null : window.localStorage, staff); } catch { /* the page goes on */ }
}

/** Removes from this browser every unconfirmed walk-in of this club that belongs to another staff account (and the
 *  pre-§4 unscoped list). Returns how many lists were removed. */
export function purgeForeign(store: Store | null, club: string, staff: string): number {
  const mine = slotKey(deskScope(club, staff)), legacy = slotKey(club), others: string[] = [];
  for (const k of [...memory.keys()]) if ((k === legacy || k.startsWith(`${legacy}.`)) && k !== mine) { memory.delete(k); others.push(k); }
  try {
    if (store && typeof store.length === "number" && store.key && store.removeItem) {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k) keys.push(k); }
      for (const k of keys) if ((k === legacy || k.startsWith(`${legacy}.`)) && k !== mine) { store.removeItem(k); if (!others.includes(k)) others.push(k); }
    }
  } catch { /* storage refused: nothing stored there to remove */ }
  return others.length;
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
export const DISCARD_SAVED = "Not discarded: that walk-in was saved. It is in the calendar (it may have been moved or cancelled since).";
export const DISCARD_UNKNOWN = "Couldn't check that walk-in, so it was not discarded. Try again when you're back online.";
export const SAVED_AFTER_DROP = "Saved. The connection dropped, but this booking is in the calendar.";
