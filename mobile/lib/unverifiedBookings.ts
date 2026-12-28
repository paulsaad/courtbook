import type { Expect } from "./reserve";
import { unverifiedRecordKey } from "./accountKeys";

/**
 * Bookings that recovery found but could not verify (WS2, 8 Dec).
 *
 * A reservation whose answer was lost is recovered by its token. When the booking found differs from what the player
 * accepted (club, court, times, payment model, court price or fee), or cannot be read, it is opened on the booking
 * screen as "unverified" and never sent to payment. That flag used to live only in the screen's address
 * (`?unverified=1`): leaving the screen, opening the booking from Bookings, a deep link to /pay/<id>, the payment-return
 * link or a restart all lost it. It is now recorded here, per account, BEFORE the attempt record is removed, and read
 * by every screen that can start a payment. The payment screen re-reads the booking and checks it again against what
 * was accepted: a booking that now matches (a read that only failed) is cleared; one that still differs never gets Pay.
 *
 * Limits (stated, not hidden): the record is on this phone. Another phone, or this one after its storage was cleared,
 * has no record; there the server's own price acceptance (0130: a reservation is recorded only at the accepted quote,
 * inside the same transaction) and the payment screen's fee check (lib/payGate.ts) are what stand.
 */
export type Mark = { v: 1; bookingId: string; expect: Expect; at: number };
type Stored = { v: 1; marks: Mark[] };
type Storage = { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void>; removeItem(k: string): Promise<void>;
  /** Strict read (secureStorage getItemChecked): throws on a damaged value instead of returning null. */
  getItemChecked?(k: string): Promise<string | null> };

/** The record is present but can't be read (review 10 Dec): never "no mark" — the payment screen stays closed on it. */
export class UnreadableMarks extends Error {}
/** a value that was read and can't be used — never a storage error (secureStorage's DamagedValue, matched by name so this
 *  module stays free of the native store) */
const isDamage = (e: unknown) => e instanceof UnreadableMarks || (e instanceof Error && e.name === "DamagedValue");

const PREFIX = "courtbook.unverified-bookings.v1.";
export const unverifiedKey = unverifiedRecordKey;   // database-qualified (lib/accountKeys.ts)
/** A hold lasts minutes; a booking that is still unverified after two weeks is long past its start. */
export const MARK_TTL_MS = 14 * 24 * 3_600_000;
export const MAX_MARKS = 20;

const validMark = (m: Mark) => !!m && m.v === 1 && typeof m.bookingId === "string" && typeof m.at === "number" &&
  !!m.expect && typeof m.expect.clubId === "string" && typeof m.expect.start === "string" && typeof m.expect.end === "string";

/** Marks still in force. Nothing stored → []; stored but not readable (bad JSON, wrong shape, one bad mark) → throws. */
function parse(raw: string | null, now: number): Mark[] {
  if (raw === null) return [];
  let s: Stored;
  try { s = JSON.parse(raw) as Stored; } catch { throw new UnreadableMarks("does not parse"); }
  if (!s || s.v !== 1 || !Array.isArray(s.marks) || !s.marks.every(validMark)) throw new UnreadableMarks("unexpected shape");
  return s.marks.filter((m) => now - m.at < MARK_TTL_MS);
}

export class UnverifiedBookings {
  /** one queue per account: a read-change-write never interleaves with another for the same account */
  private queues = new Map<string, Promise<unknown>>();
  constructor(private storage: Storage, private now: () => number = Date.now) {}

  private read(userId: string): Promise<string | null> {
    const st = this.storage;
    return st.getItemChecked ? st.getItemChecked(unverifiedKey(userId)) : st.getItem(unverifiedKey(userId));
  }

  private serial<T>(userId: string, f: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(userId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(f);
    this.queues.set(userId, next);
    return next;
  }

  private async write(userId: string, marks: Mark[]) {
    if (marks.length === 0) await this.storage.removeItem(unverifiedKey(userId));
    else await this.storage.setItem(unverifiedKey(userId), JSON.stringify({ v: 1, marks } satisfies Stored));
  }

  /** Record that `bookingId` (this account's) was recovered but not verified against `expect`. Throws if not stored. */
  mark(userId: string, bookingId: string, expect: Expect): Promise<void> {
    return this.serial(userId, async () => {
      const now = this.now();
      // an unreadable record is never written over (its marks would be lost): this throws, as a failed write does
      const marks = parse(await this.read(userId), now).filter((m) => m.bookingId !== bookingId);
      marks.push({ v: 1, bookingId, expect, at: now });
      await this.write(userId, marks.slice(-MAX_MARKS));
    });
  }

  /**
   * The mark for this account's booking, or null. A storage that cannot be read is NOT "no mark": it throws, and the
   * payment screen then offers no payment until it can read (fail closed).
   */
  get(userId: string, bookingId: string): Promise<Mark | null> {
    return this.serial(userId, async () => parse(await this.read(userId), this.now()).find((m) => m.bookingId === bookingId) ?? null);
  }

  /** The booking was read again and matches what was accepted (or it ended): the mark goes. */
  clear(userId: string, bookingId: string): Promise<void> {
    return this.serial(userId, async () => {
      const raw = await this.read(userId);
      const marks = parse(raw, this.now());
      const left = marks.filter((m) => m.bookingId !== bookingId);
      if (left.length !== marks.length || (raw && left.length === 0)) await this.write(userId, left);
    });
  }

  /**
   * Paul, 28 Dec (lib/paymentRecovery.ts): a record that can't be read is removed ONLY here, inside this account's queue
   * (no mark is written while it runs): if it is still unreadable and `check` — the second, fresh, authoritative
   * reconciliation the player confirmed — says yes. A readable record is never touched ("not-damaged"). A storage
   * error while checking that it is unreadable counts as unreadable; one while removing propagates (nothing claimed).
   */
  resetDamaged(userId: string, check: () => Promise<boolean>): Promise<"reset" | "not-damaged" | "refused" | "failed"> {
    return this.serial(userId, async () => {
      // Main P1-2 (28 Dec): only a value that was READ and is damaged counts; a storage error ("keychain busy") is not
      // damage — it says nothing about the record, so nothing is removed
      const first = await this.condition(userId);
      if (first !== "damaged") return first;
      if (!(await check())) return "refused";
      // read again directly before removing (the check took time): still damaged, or nothing is removed
      const again = await this.condition(userId);
      if (again !== "damaged") return again;
      await this.storage.removeItem(unverifiedKey(userId));
      return "reset";
    });
  }

  /** "damaged": read, and its value can't be used (UnreadableMarks, or the strict store's DamagedValue);
   *  "not-damaged": read and readable; "failed": the storage itself failed (unknown). */
  private async condition(userId: string): Promise<"damaged" | "not-damaged" | "failed"> {
    let raw: string | null;
    try { raw = await this.read(userId); } catch (e) { return isDamage(e) ? "damaged" : "failed"; }
    try { parse(raw, this.now()); return "not-damaged"; } catch (e) { return isDamage(e) ? "damaged" : "failed"; }
  }

  /** Account deletion: this account's marks go with it. */
  forgetAccount(userId: string): Promise<void> {
    return this.serial(userId, () => this.storage.removeItem(unverifiedKey(userId)));
  }
}

let store: UnverifiedBookings | null = null;
/** The app's one store (secure storage, loaded lazily so tests can run without native modules). */
export function unverifiedBookings(): UnverifiedBookings {
  if (!store) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ChunkedSecureStore } = require("./secureStorage") as typeof import("./secureStorage");
    store = new UnverifiedBookings(ChunkedSecureStore);
  }
  return store;
}
export function __useUnverifiedForTests(s: UnverifiedBookings | null) { store = s; }
