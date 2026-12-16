import { connectivity } from "./connectivityLive";
import { ChunkedSecureStore } from "./secureStorage";
import { recoverFromAuthFailure } from "./authRecovery";
import { supabase } from "./supabase";
import { withLookupFault, withReserveFault } from "./testFaults";
import { CALL_TIMEOUT_MS, RESERVE_ATTEMPTS, RESERVE_WAITS_MS, findByToken, limited, newAttempt, reserve, type Attempt, type Expect, type Lookup, type ReserveResult } from "./reserve";
import { sameQuote, type Quote } from "./quote";
import { unverifiedBookings } from "./unverifiedBookings";
import { reservationKey } from "./accountKeys";

/**
 * The player's one unresolved reservation, kept until the database says what became of it.
 *
 * A reservation whose answer never arrived may or may not exist. Its retry token is the only way to
 * find out (bookings.client_token, readable by its owner), so the attempt is written to the phone's
 * secure storage *before* the request is sent and survives leaving the screen, the app being closed
 * or killed, and signing out. It is stored per account: another account signed in on the same phone
 * neither sees it nor looks it up (the lookup reads the signed-in player's own bookings, so it would
 * wrongly find nothing). It is removed only when the outcome is established:
 *   - the database returned the booking, or the lookup by token found it          → booked;
 *   - the database refused it by name (slot_taken, …)                             → not booked;
 *   - the lookup found no booking, and enough time has passed since the last
 *     request ended that it can no longer be committed (QUIET_MS)                 → not booked.
 * A timeout, a dropped connection or an unreadable answer never establishes anything.
 *
 * While it is unresolved the player can reserve nothing else, and "Check now" only reads — it never
 * sends the reservation again. No new database logic: book_at_desk / hold_slot with the token, and
 * the player's own bookings read by token.
 */

/** What the player asked for, frozen at the moment they tapped Reserve. */
export type Selection = {
  key: string; // court|start|minutes — a different key is a different reservation
  mode: string;
  clubId: string;
  clubName: string;
  timezone: string;
  courtId: string;
  courtName: string;
  date: string;
  start: string;
  minutes: number;
  price: number | null;
  /** P0 price acceptance: the online booking fee shown (fee_online clubs); null where no fee is shown (pay at the club). */
  fee?: number | null;
  /**
   * The authoritative quote the player accepted (booking_quote, 0130): sent unchanged with every send of this attempt
   * and stored with it, so a retry after a lost answer carries the same quote. Without it nothing is sent.
   */
  quote?: Quote | null;
};

/**
 * idle      — nothing unresolved.
 * sending   — the request (and its automatic retries) are in flight.
 * uncertain — no answer: the booking may or may not exist. Checked when online, on return to the
 *             app, every RECHECK_MS, and on "Check now".
 * checking  — reading the database for the attempt's token.
 */
export type Phase = "idle" | "sending" | "uncertain" | "checking";

export const MESSAGES = {
  offline: "You're offline, so nothing was sent. Reserve again when you're back online.",
  uncertain: "We couldn't confirm your booking yet. We'll check as soon as you're back online.",
  checking: "Checking whether your booking went through…",
  settling: "No booking found yet. Making sure. We'll check again in a few seconds.",
  absent: "Your booking didn't go through. Nothing was reserved. You can try again.",
  blocked: "Your earlier booking isn't confirmed yet. Nothing else can be reserved until we know.",
  notSaved: "Your phone couldn't save this reservation safely, so nothing was sent. Try again. If it keeps happening, restart the app.",
  // review 10 Dec: the phone's record of an earlier attempt is there but can't be read, so that attempt can't be checked
  damaged: "Your phone couldn't read its record of an earlier booking attempt, so nothing new can be reserved yet. Check your bookings first: if that attempt went through, it will be listed.",
  damagedWait: "An earlier booking attempt may still be finishing. You can check your bookings in a moment.",
  damagedOffline: "You're offline. Your bookings can only be checked online.",
  damagedFailed: "Couldn't get your bookings from MatchSlot just now. Nothing was unlocked. Try again.",
  signIn: "Your sign-in expired before we could confirm this booking. Sign in again and we'll check it straight away.",
  // P0 (7 Dec): the database refused a new hold because another payment of this player may still take money (0130)
  paymentInProgress: "A payment for another booking is still being checked, so nothing was reserved. Open your bookings and check that payment first, to avoid paying twice.",
} as const;

/**
 * How long after the last request ended the database could still commit it. A request the phone
 * gave up on can still be running at the server: the phone stops waiting after CALL_TIMEOUT_MS, and
 * the server cuts off a signed-in player's statement after SERVER_STATEMENT_TIMEOUT_MS. "No booking"
 * read before QUIET_MS has passed is not believed.
 *
 * Verified 2026-11-14 (pg_roles.rolconfig): live — authenticated statement_timeout=8s, anon 3s,
 * authenticator 8s with lock_timeout=8s; staging printed by the "Staging database" check. If the
 * server's limit is ever raised, QUIET_MS must be raised with it (a test ties the two).
 */
export const SERVER_STATEMENT_TIMEOUT_MS = 8_000;
export const QUIET_MS = 30_000;
/** While unresolved and still unanswered, look again this often (while the app is open). */
export const RECHECK_MS = 30_000;
/** Worst case for one reserve() call, all retries included — used when the app died mid-send. */
export const SEND_WINDOW_MS = RESERVE_ATTEMPTS * CALL_TIMEOUT_MS + RESERVE_WAITS_MS;

const STORAGE_PREFIX = "courtbook.pending-reservation.v1.";
export const storageKey = reservationKey;   // database-qualified (lib/accountKeys.ts)

/** What is written to the phone. Dates as ISO strings. */
export type Stored = {
  v: 1;
  userId: string;
  sel: Selection;
  token: string;
  mode: string;
  courtId: string;
  clubId: string;
  start: string;
  end: string;
  /** "No booking" is believed only from this moment on. */
  quietAfter: number;
};

export type Outcome =
  | { kind: "booked"; userId: string; sel: Selection; bookingId: string; status: string }
  | { kind: "not-booked"; userId: string; sel: Selection; message: string }
  /** P0: the database refused because the price changed; nothing was booked. The player is asked again at `now`. */
  | { kind: "price-changed"; userId: string; sel: Selection; now: Quote };

export type State = {
  userId: string | null; // who is signed in now
  loaded: boolean; // that account's stored attempt has been read
  pending: Stored | null; // the signed-in player's unresolved attempt
  phase: Phase; // of `pending`; idle when there is none
  note: string | null; // what to tell the player about `pending`
  outcome: Outcome | null; // how the last attempt ended, until it has been shown
  notice: { clubId: string; message: string } | null; // e.g. "you're offline, nothing was sent"
  /** This account's stored attempt is present but cannot be read: nothing new is reserved until the player has checked. */
  damaged?: boolean;
  /** Not before this moment may the bookings be read for the check: an earlier request may still commit until then. */
  damagedWaitUntil?: number;
  /** The player's bookings, just read from the server for the check (never a cached list); confirming unlocks. */
  damagedReview?: { readAt: number; rows: ReviewRow[] } | null;
};

/** A booking as the check shows it (my_agenda, read fresh with this account's token). */
export type ReviewRow = { id: string; start_at: string; end_at: string | null; club_name: string; status: string };
export type ReviewResult = "ready" | "wait" | "offline" | "failed" | "reconciled" | "not-damaged" | "signed-out";
/** A review older than this is not accepted as "just checked": the player reads them again. */
export const REVIEW_FRESH_MS = 2 * 60_000;

/** A stored attempt that is present but unreadable (damaged storage, a record that doesn't parse, another account's). */
class DamagedRecord extends Error {}

/** A recovery read that was not made because the stored session is not the attempt's owner. Never an answer. */
export type NotAsked = { kind: "not-asked" };

export type SubmitResult = "sent" | "blocked" | "offline" | "signed-out" | "not-saved";
export type Authorized = { userId: string; token: string };

export type Deps = {
  storage: { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void>; removeItem(k: string): Promise<void>;
    /** Strict read (secureStorage getItemChecked): throws on a damaged value instead of returning null. */
    getItemChecked?(k: string): Promise<string | null> };
  /** Sends the attempt with this account's own token on every call (retries included): never another session's. */
  reserve: (a: Attempt, auth: Authorized) => Promise<ReserveResult>;
  /** The stored session right now: whose it is and its access token, read together. */
  session: () => Promise<Authorized | null>;
  /**
   * Reads `owner`'s own booking for the token, as `owner`: with owner's token and filtered to owner's bookings
   * (review of #197, round 4). When the stored session is not owner's, nothing is read: { kind: "not-asked" }.
   */
  lookup: (token: string, owner: string, expect?: Expect) => Promise<Lookup | NotAsked>;
  newAttempt: (a: Omit<Attempt, "token">) => Attempt;
  isOnline: () => boolean;
  now: () => number;
  /** The session was rejected: sign out on this phone and open sign-in. The attempt stays stored. */
  onAuthLost: () => void;
  /** Review 10 Dec: this account's bookings read fresh from the server with ITS token (throws on any failure). */
  readMyBookings?: (auth: Authorized) => Promise<ReviewRow[]>;
  /** WS2: record a recovered booking that could not be verified (per account, kept across restarts). */
  markUnverified?: (userId: string, bookingId: string, expect: Expect) => Promise<void>;
};

const toAttempt = (p: Stored): Attempt => ({ token: p.token, mode: p.mode, clubId: p.clubId, courtId: p.courtId, start: new Date(p.start), end: new Date(p.end), quote: p.sel.quote ?? null });

function parse(raw: string | null): Stored | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Stored;
    const ok = p && p.v === 1 && typeof p.userId === "string" && typeof p.token === "string" && p.token.length > 0 &&
      typeof p.courtId === "string" && typeof p.start === "string" && typeof p.end === "string" && typeof p.quietAfter === "number" &&
      p.sel && typeof p.sel.key === "string";
    return ok ? p : null;
  } catch {
    return null;
  }
}

/**
 * One ownership invariant (review of #197, round 3):
 *
 *   Every asynchronous operation is started for an Op = { generation, userId } — the account epoch it belongs to.
 *   setUser() begins a new generation. After any await, an operation may change shared state (state, busy, retry,
 *   timer, notices) or act on the session (onAuthLost) ONLY while it is live: same generation, same account.
 *   Persistent storage is always addressed by the operation's own account, and only through owner-checked writes:
 *   an operation writes or removes the stored attempt only if the stored token is still its own token. Storage access
 *   for one account is serialised, so a read-check-write cannot interleave with another.
 *
 * Consequences: an earlier epoch's operation can never clear, overwrite or unlock the current epoch's state, never
 * remove or replace another attempt's stored record, and never sign anyone out. Unresolved attempts stay stored for
 * their owner (with the later quiet time when known) and are looked up when that account is signed in again.
 */
type Op = { generation: number; userId: string };

export class PendingReservations {
  private state: State = { userId: null, loaded: false, pending: null, phase: "idle", note: null, outcome: null, notice: null };
  private listeners = new Set<() => void>();
  /** The generation whose operation holds the one in-flight slot (send or lookup); null when none. */
  private busyGen: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private loading: Promise<void> = Promise.resolve();
  /** After a reliable "not booked", the token is kept (in memory) for "try again" with the same selection. */
  private retry: { key: string; attempt: Attempt } | null = null;
  /** Incremented on every account change. */
  private generation = 0;
  /** Serialises storage access per account (owner-checked writes are read-check-write). */
  private queues = new Map<string, Promise<unknown>>();

  constructor(private deps: Deps) {}

  getState = (): State => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private set(patch: Partial<State>) { this.state = { ...this.state, ...patch }; this.listeners.forEach((l) => l()); }

  private op(userId: string): Op { return { generation: this.generation, userId }; }
  private live(o: Op) { return o.generation === this.generation && this.state.userId === o.userId; }
  private get busy() { return this.busyGen === this.generation; }
  private hold(o: Op) { this.busyGen = o.generation; }
  /** Releases the slot only if this operation's epoch holds it. */
  private release(o: Op) { if (this.busyGen === o.generation) this.busyGen = null; }

  /** The signed-in player's unresolved attempt, or null. */
  mine(): Stored | null {
    const { pending, userId } = this.state;
    return pending && userId && pending.userId === userId ? pending : null;
  }

  /**
   * Who is signed in. Switching account begins a new generation: the previous account's attempt is set aside (it
   * stays stored) and this account's, left by an earlier run of the app, is read.
   */
  setUser(userId: string | null): Promise<void> {
    if (userId === this.state.userId) return this.loading;
    this.generation++;
    this.clearTimer();
    this.busyGen = null;
    this.retry = null;
    this.set({ userId, loaded: false, pending: null, phase: "idle", note: null, outcome: null, notice: null, damaged: false, damagedWaitUntil: undefined, damagedReview: null });
    if (!userId) return (this.loading = Promise.resolve());
    const o = this.op(userId);
    this.loading = (async () => {
      let p: Stored | null = null;
      let damaged = false;
      try {
        // review 10 Dec: an unreadable record is NOT removed and NOT treated as "nothing pending": the attempt it held may
        // have committed, and with its token unreadable it can't be looked up. Nothing new is reserved until the player
        // has checked their bookings (acknowledgeDamaged). A read that throws is retried at the tap (saveFirst).
        p = await this.exclusive(userId, () => this.readStored(userId));
      } catch (e) {
        p = null;
        damaged = e instanceof DamagedRecord;
      }
      if (!this.live(o)) return; // signed out or switched while reading (A→B→A included: a newer read owns the state)
      this.set({ loaded: true, damaged, ...(damaged ? this.damagedStart() : {}), ...(p ? { pending: p, phase: "uncertain" as Phase, note: MESSAGES.uncertain } : {}) });
      this.recheckIfWaiting();
    })();
    return this.loading;
  }

  /** Called on reconnect, on return to the app and by the timer. Only when nothing is in flight. */
  recheckIfWaiting() {
    if (this.mine() && this.state.phase === "uncertain" && this.deps.isOnline()) void this.check();
    else if (this.state.damaged && this.state.userId) void this.reconcileIfReadable(this.state.userId);
  }

  /**
   * Reserves `sel` for `forUser`, the account that chose it on screen. The store never infers the owner from whoever
   * is signed in after a wait: if another account (or none) is current once this account's stored attempt has been
   * read, nothing is saved or sent.
   */
  async submit(sel: Selection, forUser: string): Promise<SubmitResult> {
    // Any account change while this account's stored attempt is being read (even away and back) drops the tap.
    const generation = this.generation;
    await this.loading;
    if (generation !== this.generation || this.state.userId !== forUser || !this.state.loaded) return "signed-out";
    const o = this.op(forUser);
    if (this.busy || this.mine()) return "blocked"; // one unresolved reservation at a time
    if (this.state.damaged) { this.set({ notice: { clubId: sel.clubId, message: MESSAGES.damaged } }); return "blocked"; }
    if (!this.deps.isOnline()) {
      this.set({ notice: { clubId: sel.clubId, message: MESSAGES.offline } });
      return "offline";
    }
    const start = new Date(sel.start);
    // the same token again only with the same accepted quote (a retry of what may have committed); otherwise a new attempt
    const attempt = this.retry && this.retry.key === sel.key && this.retry.attempt.quote && sel.quote && sameQuote(this.retry.attempt.quote, sel.quote)
      ? this.retry.attempt
      // P0: the quote the player accepted travels with the attempt and is checked inside the reservation transaction
      : this.deps.newAttempt({ mode: sel.mode, clubId: sel.clubId, courtId: sel.courtId, start, end: new Date(start.getTime() + sel.minutes * 60_000), quote: sel.quote ?? null });
    const pending: Stored = {
      v: 1, userId: o.userId, sel, token: attempt.token, mode: attempt.mode, clubId: attempt.clubId, courtId: attempt.courtId,
      start: attempt.start.toISOString(), end: attempt.end.toISOString(),
      quietAfter: this.deps.now() + SEND_WINDOW_MS + QUIET_MS, // if the app dies mid-send
    };
    this.hold(o);
    this.set({ pending, phase: "sending", note: null, outcome: null, notice: null });
    // Written before anything is sent: whatever happens next, the token can be looked up. Never over another
    // unresolved attempt of this account (that one is shown instead); if the write fails, nothing is sent.
    const saved = await this.saveFirst(pending);
    if (saved !== "saved") {
      this.release(o);
      if (!this.live(o)) return "signed-out";
      if (saved.kind === "damaged") {
        this.set({ pending: null, phase: "idle", damaged: true, ...(this.state.damaged ? {} : this.damagedStart()), notice: { clubId: sel.clubId, message: MESSAGES.damaged } });
        return "blocked";
      }
      if (saved.kind === "other") {
        this.set({ pending: saved.stored, phase: "uncertain", note: MESSAGES.uncertain });
        this.recheckIfWaiting();
        return "blocked";
      }
      this.set({ pending: null, phase: "idle", notice: { clubId: sel.clubId, message: MESSAGES.notSaved } });
      return "not-saved";
    }
    // Sent with the token of the account that chose it, read from a session that must still be that account's.
    // Otherwise nothing is sent and the stored attempt, never sent, is withdrawn (only if it is still this one).
    const auth = this.live(o) ? await this.deps.session().catch(() => null) : null;
    if (!this.live(o) || !auth || auth.userId !== o.userId) {
      this.release(o);
      await this.removeIfMine(o.userId, pending.token);
      if (this.live(o)) this.set({ pending: null, phase: "idle", note: null });
      return "signed-out";
    }
    const r = await this.deps.reserve(attempt, auth);
    this.release(o);
    if (r.kind === "reserved") {
      await this.settle(o, pending, { kind: "booked", userId: o.userId, sel, bookingId: r.value.bookingId, status: r.value.confirmed ? "confirmed" : "pending" });
      return "sent";
    }
    if (r.kind === "ended") {
      // a replayed token whose booking has since ended: open it; it shows its real state (never "booked")
      await this.settle(o, pending, { kind: "booked", userId: o.userId, sel, bookingId: r.bookingId, status: "ended" });
      return "sent";
    }
    if (r.kind === "price_changed") {
      if (this.live(o)) this.retry = null; // nothing was written; accepting the new price is a new attempt
      await this.settle(o, pending, { kind: "price-changed", userId: o.userId, sel, now: r.quote });
      return "sent";
    }
    if (r.kind === "refused") {
      if (this.live(o)) this.retry = null; // the database said no; a new tap is a new attempt
      await this.settle(o, pending, { kind: "not-booked", userId: o.userId, sel, message: r.failure.reason === "other_payment_unresolved" ? MESSAGES.paymentInProgress : r.failure.message });
      return "sent";
    }
    // No answer: the booking may exist. The stored record keeps the later quiet time (if it is still this attempt's);
    // if the write fails, the stored copy keeps the earlier, later quiet time: safe.
    const waiting = { ...pending, quietAfter: this.deps.now() + QUIET_MS };
    await this.saveIfMine(waiting);
    if (!this.live(o)) return "sent"; // its owner sees it again, from storage, when signed in
    if (r.failure.kind === "auth") {
      // A retry was refused for the session, after an earlier call may have committed: unresolved until the player
      // signs in again. Only the account that owns this attempt is signed out, and only while it is current.
      this.set({ pending: waiting, phase: "uncertain", note: MESSAGES.signIn });
      this.deps.onAuthLost();
      return "sent";
    }
    this.set({ pending: waiting, phase: "uncertain", note: MESSAGES.uncertain });
    this.recheckIfWaiting();
    return "sent";
  }

  /** Read the database for the attempt's token. Never sends the reservation again. */
  async check(): Promise<void> {
    const p = this.mine();
    if (!p || this.busy) return;
    const o = this.op(p.userId);
    this.hold(o);
    this.clearTimer();
    this.set({ phase: "checking", note: MESSAGES.checking });
    // The read goes out only as the attempt's owner (review of #197, round 4): "not booked" can only ever come from
    // the owner's own bookings, read with the owner's own token.
    const expect: Expect = { clubId: p.clubId, courtId: p.sel.courtId, start: p.start, end: p.end, quote: p.sel.quote ?? null };
    const r = await this.deps.lookup(p.token, o.userId, expect);
    this.release(o);
    // Another epoch, or another attempt by now: this answer is not applied (the record stays for its owner).
    if (!this.live(o) || this.mine()?.token !== p.token) return;
    if (r.kind === "not-asked") {
      // another session is stored (or none): nothing was read; still unknown, looked at again later
      this.set({ phase: "uncertain", note: MESSAGES.uncertain });
      return this.schedule(o, RECHECK_MS);
    }
    if (r.kind === "found") {
      // WS2 (8 Dec): a booking found but not verified is recorded for this account BEFORE the attempt record goes, so
      // every way back to payment (Bookings, a deep link, payment-return, a restart) still knows (lib/unverifiedBookings).
      if (r.status === "unverified" && this.deps.markUnverified) {
        try { await this.deps.markUnverified(p.userId, r.bookingId, expect); } catch { /* the screen's own flag still holds; the payment screen re-checks the fee */ }
      }
      return this.settle(o, p, { kind: "booked", userId: p.userId, sel: p.sel, bookingId: r.bookingId, status: r.status });
    }
    const now = this.deps.now();
    if (r.kind === "absent" && now >= p.quietAfter) {
      this.retry = { key: p.sel.key, attempt: toAttempt(p) };
      return this.settle(o, p, { kind: "not-booked", userId: p.userId, sel: p.sel, message: MESSAGES.absent });
    }
    if (r.kind === "unreachable" && r.auth) {
      this.set({ phase: "uncertain", note: MESSAGES.signIn });
      this.deps.onAuthLost();
      return;
    }
    // Not found too soon to believe, or no answer at all: still unknown.
    const early = r.kind === "absent";
    this.set({ phase: "uncertain", note: early ? MESSAGES.settling : MESSAGES.uncertain });
    this.schedule(o, early ? Math.max(1_000, p.quietAfter - now) : RECHECK_MS);
  }

  /** The outcome has been shown (or the player moved on). */
  acknowledge() { if (this.state.outcome) this.set({ outcome: null }); }
  /** Clear a message about this club's last attempt, once the player changes their selection. */
  dismiss(clubId: string) {
    const { outcome, notice } = this.state;
    const patch: Partial<State> = {};
    if ((outcome?.kind === "not-booked" || outcome?.kind === "price-changed") && outcome.sel.clubId === clubId) patch.outcome = null;
    if (notice?.clubId === clubId) patch.notice = null;
    if (Object.keys(patch).length) this.set(patch);
  }

  /**
   * The attempt's outcome is established. Its stored record goes (only if it is still this attempt's); the screen
   * changes only while the operation is live. An outcome reached in another epoch is not shown to anyone: the
   * owner finds the booking in Bookings, or nothing, which is true.
   */
  private async settle(o: Op, p: Stored, outcome: Outcome) {
    if (this.live(o)) {
      this.clearTimer();
      this.set({ pending: null, phase: "idle", note: null, outcome });
    }
    await this.removeIfMine(o.userId, p.token);
  }

  /** Runs `fn` with this account's storage to itself (read-check-write is never interleaved). */
  private exclusive<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(userId) ?? Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const tail = run.catch(() => {});
    this.queues.set(userId, tail);
    void tail.then(() => { if (this.queues.get(userId) === tail) this.queues.delete(userId); });
    return run;
  }

  /** This account's stored attempt; null only when nothing is stored. Present but unreadable → DamagedRecord. */
  private async readStored(userId: string): Promise<Stored | null> {
    let raw: string | null;
    try { const st = this.deps.storage; raw = await (st.getItemChecked ? st.getItemChecked(storageKey(userId)) : st.getItem(storageKey(userId))); }
    catch (e) { if ((e as Error)?.name === "DamagedValue") throw new DamagedRecord("torn"); throw e; }
    if (raw === null) return null;
    const p = parse(raw);
    if (!p || p.userId !== userId) throw new DamagedRecord("unreadable");
    return p;
  }

  /** First seen damaged (this run of the app): the earliest moment the bookings may be read for the check. */
  private damagedStart(): Pick<State, "damagedWaitUntil" | "damagedReview"> {
    return { damagedWaitUntil: this.deps.now() + SEND_WINDOW_MS + QUIET_MS, damagedReview: null };
  }

  /** If the damaged record reads again (a transient keystore problem), it becomes the unresolved attempt and is checked. */
  private reconcileIfReadable(userId: string): Promise<boolean> {
    const o = this.op(userId);
    return this.exclusive(userId, async () => {
      let p: Stored | null = null;
      try { p = await this.readStored(userId); } catch { return false; }
      if (!this.live(o) || !this.state.damaged) return false;
      if (p) { this.set({ damaged: false, damagedReview: null, damagedWaitUntil: undefined, notice: null, pending: p, phase: "uncertain", note: MESSAGES.uncertain }); this.recheckIfWaiting(); return true; }
      return false;
    });
  }

  /**
   * Review 10 Dec: before anything is unlocked the player's bookings are read FRESH from the server, with this account's
   * own token, after a wait long enough for the damaged attempt to have committed if it was going to; a failed, offline
   * or other-account read unlocks nothing. The rows read are shown; only then may the player confirm (acknowledgeDamaged).
   */
  async reviewDamaged(forUser: string): Promise<ReviewResult> {
    if (this.state.userId !== forUser) return "signed-out";
    if (!this.state.damaged) return "not-damaged";
    const o = this.op(forUser);
    if (await this.reconcileIfReadable(forUser)) return "reconciled";
    if (!this.live(o)) return "signed-out";
    if (this.deps.now() < (this.state.damagedWaitUntil ?? Infinity)) { this.set({ damagedReview: null }); return "wait"; }
    if (!this.deps.isOnline()) { this.set({ damagedReview: null }); return "offline"; }
    const auth = await this.deps.session().catch(() => null);
    if (!this.live(o)) return "signed-out";
    if (!auth || auth.userId !== forUser || !this.deps.readMyBookings) { this.set({ damagedReview: null }); return "failed"; }
    let rows: ReviewRow[];
    try { rows = await this.deps.readMyBookings(auth); } catch { if (this.live(o)) this.set({ damagedReview: null }); return "failed"; }
    if (!this.live(o) || !this.state.damaged) return "signed-out";
    this.set({ damagedReview: { readAt: this.deps.now(), rows } });
    return "ready";
  }

  /**
   * The player has reviewed the bookings just read: the unreadable record goes and reserving works again. Only with a
   * review made after the wait, at most REVIEW_FRESH_MS ago, by this account in this generation; if the record reads
   * again meanwhile, it is shown and checked instead.
   */
  acknowledgeDamaged(forUser: string): Promise<boolean> {
    const r = this.state.damagedReview;
    if (this.state.userId !== forUser || !this.state.damaged || !r) return Promise.resolve(false);
    if (r.readAt < (this.state.damagedWaitUntil ?? Infinity) || this.deps.now() - r.readAt > REVIEW_FRESH_MS) { this.set({ damagedReview: null }); return Promise.resolve(false); }
    const o = this.op(forUser);
    // checked again inside the queue (review of #405): the confirmation may have waited for storage while the account
    // switched, the damage was resolved, or the review expired. Same account, same generation, still damaged, the SAME
    // review, still fresh — or nothing is cleared.
    const stillValid = () => this.live(o) && !!this.state.damaged && this.state.damagedReview === r && this.deps.now() - r.readAt <= REVIEW_FRESH_MS;
    return this.exclusive(forUser, async () => {
      if (!stillValid()) { if (this.live(o) && this.state.damagedReview === r) this.set({ damagedReview: null }); return false; }
      let p: Stored | null = null;
      try { p = await this.readStored(forUser); } catch (e) { if (!(e instanceof DamagedRecord)) return false; }
      if (p) { if (this.live(o)) { this.set({ damaged: false, damagedReview: null, pending: p, phase: "uncertain", note: MESSAGES.uncertain }); this.recheckIfWaiting(); } return false; }
      if (!stillValid()) { if (this.live(o) && this.state.damagedReview === r) this.set({ damagedReview: null }); return false; }   // immediately before clearing
      await this.deps.storage.removeItem(storageKey(forUser)).catch(() => undefined);
      // cleared only if it now reads as nothing stored; otherwise it stays blocking (and says so)
      let gone = false;
      try { gone = (await this.readStored(forUser)) === null; } catch { gone = false; }
      if (this.live(o)) this.set(gone ? { damaged: false, damagedReview: null, damagedWaitUntil: undefined, notice: null } : { damaged: true, damagedReview: null });
      return gone;
    });
  }

  private saveFirst(p: Stored): Promise<"saved" | { kind: "failed" } | { kind: "damaged" } | { kind: "other"; stored: Stored }> {
    return this.exclusive(p.userId, async () => {
      try {
        const cur = await this.readStored(p.userId);
        if (cur && cur.token !== p.token) return { kind: "other" as const, stored: cur };
        await this.deps.storage.setItem(storageKey(p.userId), JSON.stringify(p));
        return "saved" as const;
      } catch (e) {
        return e instanceof DamagedRecord ? { kind: "damaged" as const } : { kind: "failed" as const };   // never written over
      }
    });
  }

  /** Updates the stored record only if it is still this attempt's. */
  private saveIfMine(p: Stored): Promise<boolean> {
    return this.exclusive(p.userId, async () => {
      try {
        const cur = await this.readStored(p.userId);
        if (!cur || cur.token !== p.token) return false;
        await this.deps.storage.setItem(storageKey(p.userId), JSON.stringify(p));
        return true;
      } catch {
        return false;
      }
    });
  }

  /** Removes the stored record only if it is still the attempt with this token. */
  private removeIfMine(userId: string, token: string): Promise<void> {
    return this.exclusive(userId, async () => {
      try {
        const cur = await this.readStored(userId);
        if (cur && cur.token === token) await this.deps.storage.removeItem(storageKey(userId));
      } catch {
        // stays stored: looked up again later, which is safe
      }
    });
  }

  private schedule(o: Op, ms: number) {
    this.clearTimer();
    this.timer = setTimeout(() => { this.timer = null; if (this.live(o)) this.recheckIfWaiting(); }, ms);
  }
  /** Stop any scheduled look-up (tests, and a store being replaced). */
  dispose() { this.clearTimer(); this.listeners.clear(); }
  private clearTimer() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
}

/**
 * The real recovery read: the stored session must be `owner`'s, and the read is made with its token (findByToken also
 * filters by player_id). Otherwise nothing is read.
 */
export function ownerBoundLookup(
  session: () => Promise<Authorized | null>,
  find: (token: string, auth: Authorized, expect?: Expect) => Promise<Lookup>,
): (token: string, owner: string, expect?: Expect) => Promise<Lookup | NotAsked> {
  return async (token, owner, expect) => {
    const auth = await session().catch(() => null);
    if (!auth || auth.userId !== owner || !auth.token) return { kind: "not-asked" };
    return find(token, auth, expect);
  };
}

async function realSession(): Promise<Authorized | null> {
  const s = (await supabase.auth.getSession()).data.session;
  return s?.user?.id && s.access_token ? { userId: s.user.id, token: s.access_token } : null;
}

export const realDeps: Deps = {
  storage: ChunkedSecureStore,
  // Test builds can drop connections on purpose (Profile → Test tools); production passes straight through.
  reserve: (a, auth) => withReserveFault((x) => reserve(x, { auth }), a),
  session: realSession,
  lookup: (token, owner, expect) => ownerBoundLookup(realSession, (t, auth, e) => withLookupFault((x) => findByToken(x, auth, e), t))(token, owner, expect),
  newAttempt,
  isOnline: () => connectivity.reachableNow(), // strict: never waits for the display's foreground grace
  now: () => Date.now(),
  onAuthLost: () => { void recoverFromAuthFailure(); },
  markUnverified: (userId, bookingId, expect) => unverifiedBookings().mark(userId, bookingId, expect),
  // the player's own bookings, fresh from the server with THIS account's token (no cache); any failure throws
  readMyBookings: async (auth) => {
    const { data, error } = await limited(supabase.rpc("my_agenda").setHeader("Authorization", `Bearer ${auth.token}`));
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("my_agenda: unexpected answer");
    return (data as { kind: string; id: string; start_at: string; end_at: string | null; club_name: string; status: string }[])
      .filter((r) => r.kind === "booking").map((r) => ({ id: r.id, start_at: r.start_at, end_at: r.end_at, club_name: r.club_name, status: r.status }));
  },
};

let store = new PendingReservations(realDeps);
/** The app's one store. */
export const reservations = () => store;
/** Tests only: start from a fresh store with the given dependencies. */
export function __useStoreForTests(s: PendingReservations) { store.dispose(); store = s; }
