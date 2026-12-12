"use client";
import { createContext, useActionState, useContext, useState, type ReactNode } from "react";
import { closeDrawer, ownerCloseDrawer, openDrawer, ownerEntry, recordPayment, voidPayment, type RecordState } from "./actions";

/** The last confirmation stays visible above the list: a booking that is fully paid leaves the list (and its form
 * with it), so a message kept only inside the form would vanish with the row. */
const Recorded = createContext<(m: string) => void>(() => {});
export function RecordedNotice({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <Recorded.Provider value={setMsg}>
      {msg && <p role="status" className="mb-3 rounded-lg bg-turf/10 px-3 py-2 text-sm text-turf">{msg}</p>}
      {children}
    </Recorded.Provider>
  );
}

/** One payment form per booking. Its request id is made by the server when the form is drawn (stable through
 * hydration): sending the same form twice records once. */
export function RecordPayment({ slug, booking, outstandingCents, ledgerRev, label, request }: { slug: string; booking: string; outstandingCents: number; ledgerRev: number; label: string; request: string }) {
  const tell = useContext(Recorded);
  // told from inside the action, not from an effect: a fully paid row is removed in the same render as its answer
  const [state, action, pending] = useActionState<RecordState, FormData>(async (prev, fd) => {
    const r = await recordPayment(prev, fd);
    if (r?.ok) tell(`${label}: ${r.ok}`);
    return r;
  }, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" aria-label={`Record a payment for ${label}`}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="booking" value={booking} />
      <input type="hidden" name="request" value={request} />
      {/* review 10 Dec: what this screen showed as owed; another screen recording the same money first makes the database refuse this one */}
      <input type="hidden" name="seen" value={outstandingCents} />
      <input type="hidden" name="rev" value={ledgerRev} />
      <label className="sr-only" htmlFor={`amt-${booking}`}>Amount in dollars</label>
      <input id={`amt-${booking}`} name="amount" inputMode="decimal" defaultValue={(outstandingCents / 100).toFixed(2)}
        className="h-10 w-24 rounded-lg border border-grid px-2 text-right tabular-nums" />
      <label className="sr-only" htmlFor={`m-${booking}`}>Method</label>
      <select id={`m-${booking}`} name="method" defaultValue="cash" className="h-10 rounded-lg border border-grid bg-white px-2">
        <option value="cash">Cash</option><option value="card">Card</option>
      </select>
      <button disabled={pending} className="h-10 rounded-lg bg-turf px-3 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Recording…" : "Record"}</button>
      {state?.error && <p role="alert" className={`w-full text-sm ${state.uncertain ? "text-sand-deep" : "text-danger"}`}>{state.error}</p>}
    </form>
  );
}

export function OpenDrawer({ slug, club }: { slug: string; club: string }) {
  const [state, action, pending] = useActionState<RecordState, FormData>(openDrawer, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="slug" value={slug} /><input type="hidden" name="club" value={club} />
      <label className="text-sm">Cash already in the drawer ($)
        <input name="float" inputMode="decimal" defaultValue="0.00" className="ml-2 h-10 w-24 rounded-lg border border-grid px-2 text-right" />
      </label>
      <button disabled={pending} className="h-10 rounded-lg border border-turf px-3 text-sm font-semibold text-turf">Open my drawer</button>
      {state?.ok && <p role="status" className="w-full text-sm text-turf">{state.ok}</p>}
      {state?.error && <p role="alert" className="w-full text-sm text-danger">{state.error}</p>}
    </form>
  );
}

const Answer = ({ state }: { state: RecordState }) => <>
  {state?.ok && <p role="status" className="w-full text-sm text-turf">{state.ok}</p>}
  {state?.error && <p role="alert" className={`w-full text-sm ${state.uncertain ? "text-sand-deep" : "text-danger"}`}>{state.error}</p>}
</>;

/** Close my own drawer: what I counted, and a note when it differs from what the drawer should hold. */
export function CloseDrawer({ slug, session, expectedCents }: { slug: string; session: string; expectedCents: number }) {
  const tell = useContext(Recorded);
  // told from inside the action: once closed, the drawer card shows "open my drawer" instead of this form
  const [state, action, pending] = useActionState<RecordState, FormData>(async (prev, fd) => {
    const r = await closeDrawer(prev, fd);
    if (r?.ok) tell(r.ok);
    return r;
  }, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2" aria-label="Close my drawer">
      <input type="hidden" name="slug" value={slug} /><input type="hidden" name="session" value={session} />
      <label className="text-sm">Cash counted ($)
        <input name="counted" inputMode="decimal" defaultValue={(expectedCents / 100).toFixed(2)} className="ml-2 h-10 w-24 rounded-lg border border-grid px-2 text-right tabular-nums" />
      </label>
      <label className="text-sm">Note (needed if it differs)
        <input name="note" maxLength={200} placeholder="Why it differs (no customer names)" className="ml-2 h-10 w-48 rounded-lg border border-grid px-2" />
      </label>
      <button disabled={pending} className="h-10 rounded-lg border border-turf px-3 text-sm font-semibold text-turf">{pending ? "Closing…" : "Close my drawer"}</button>
      <Answer state={state} />
    </form>
  );
}

/** Void one of my own payments (24 h, drawer open): the reason is kept with the entry. */
export function VoidEntry({ slug, entry, request, label }: { slug: string; entry: number; request: string; label: string }) {
  const tell = useContext(Recorded);
  // told from inside the action: the voided payment can no longer be voided, so this form leaves the list with its answer
  const [state, action, pending] = useActionState<RecordState, FormData>(async (prev, fd) => {
    const r = await voidPayment(prev, fd);
    if (r?.ok) tell(r.ok);
    return r;
  }, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" aria-label={`Void ${label}`}>
      <input type="hidden" name="slug" value={slug} /><input type="hidden" name="entry" value={entry} /><input type="hidden" name="request" value={request} />
      <label className="sr-only" htmlFor={`vr-${entry}`}>Why void it</label>
      <input id={`vr-${entry}`} name="reason" required maxLength={200} placeholder="Why (e.g. wrong amount; no customer names)" className="h-10 w-56 rounded-lg border border-grid px-2" />
      <button disabled={pending} className="h-10 rounded-lg border border-danger px-3 text-sm font-semibold text-danger">{pending ? "Voiding…" : "Void this payment"}</button>
      <Answer state={state} />
    </form>
  );
}

/** Owner only: money handed back, a waiver or an adjustment for one booking, each with its reason. */
export function OwnerEntry({ slug, booking, request, refundDueCents, outstandingCents }: { slug: string; booking: string; request: string; refundDueCents: number; outstandingCents: number }) {
  const [state, action, pending] = useActionState<RecordState, FormData>(ownerEntry, null);
  const [kind, setKind] = useState(refundDueCents > 0 ? "refund" : "waiver");
  return (
    <form action={action} className="flex flex-wrap items-end gap-2" aria-label="Owner correction">
      <input type="hidden" name="slug" value={slug} /><input type="hidden" name="booking" value={booking} /><input type="hidden" name="request" value={request} />
      <label className="text-sm">What
        <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className="ml-2 h-10 rounded-lg border border-grid bg-white px-2">
          <option value="refund">Money handed back</option><option value="waiver">Waive what is owed</option><option value="adjustment">Adjustment</option>
        </select>
      </label>
      <label className="text-sm">Amount ($)
        <input name="amount" inputMode="decimal" defaultValue={((kind === "refund" ? refundDueCents : kind === "waiver" ? outstandingCents : 0) / 100).toFixed(2)}
          key={kind} className="ml-2 h-10 w-24 rounded-lg border border-grid px-2 text-right tabular-nums" />
      </label>
      {kind === "refund" && <label className="text-sm">How
        <select name="method" defaultValue="cash" className="ml-2 h-10 rounded-lg border border-grid bg-white px-2"><option value="cash">Cash</option><option value="card">Card</option></select>
      </label>}
      <label className="text-sm">Reason
        <input name="reason" required maxLength={200} list="ledger-reasons" placeholder="e.g. customer request (no names)" className="ml-2 h-10 w-56 rounded-lg border border-grid px-2" />
        <datalist id="ledger-reasons">{["charged twice", "wrong amount", "wrong method", "wrong booking", "customer request", "goodwill", "price correction", "refund at the club", "no-show fee", "other"].map((r) => <option key={r} value={r} />)}</datalist>
      </label>
      <button disabled={pending} className="h-10 rounded-lg bg-turf px-3 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Recording…" : "Record"}</button>
      <Answer state={state} />
    </form>
  );
}

const CLOSE_REASONS: [string, string][] = [["access_revoked", "Their access was removed"], ["cashier_unavailable", "The cashier is unavailable"],
  ["left_open_at_end_of_day", "Left open at the end of the day"], ["other", "Other (explain below)"]];
/** Paul's D1: the owner's emergency closure of a drawer someone else left open. */
export function OwnerCloseDrawer({ slug, session, expectedCents, request, cashier }: { slug: string; session: string; expectedCents: number; request: string; cashier: string }) {
  const [state, action, pending] = useActionState<RecordState, FormData>(ownerCloseDrawer, null);
  if (state?.ok) return <p role="status" className="text-sm text-turf">{state.ok}</p>;
  return (
    <form action={action} className="flex flex-wrap items-end gap-2" aria-label={`Close ${cashier}'s drawer`}>
      <input type="hidden" name="slug" value={slug} /><input type="hidden" name="session" value={session} /><input type="hidden" name="request" value={request} />
      <label className="text-sm">Cash counted ($)
        <input name="counted" inputMode="decimal" defaultValue={(expectedCents / 100).toFixed(2)} className="ml-2 h-10 w-24 rounded-lg border border-grid px-2 text-right tabular-nums" />
      </label>
      <label className="text-sm">Why<select name="reason" required defaultValue="" className="ml-2 h-10 rounded-lg border border-grid bg-white px-2">
        <option value="" disabled>Choose</option>{CLOSE_REASONS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
      <label className="text-sm">Explanation (needed if the count differs)
        <input name="note" maxLength={200} placeholder="How much and why; no customer names" className="ml-2 h-10 w-56 rounded-lg border border-grid px-2" />
      </label>
      <button disabled={pending} className="h-10 rounded-lg border border-danger px-3 text-sm font-semibold text-danger">{pending ? "Closing…" : "Close this drawer"}</button>
      <Answer state={state} />
    </form>
  );
}
