"use client";
import { useActionState } from "react";
import { openDrawer, recordPayment, type RecordState } from "./actions";

/** One payment form per booking. Its request id is made by the server when the form is drawn (stable through
 * hydration): sending the same form twice records once. */
export function RecordPayment({ slug, booking, outstandingCents, label, request }: { slug: string; booking: string; outstandingCents: number; label: string; request: string }) {
  const [state, action, pending] = useActionState<RecordState, FormData>(recordPayment, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2" aria-label={`Record a payment for ${label}`}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="booking" value={booking} />
      <input type="hidden" name="request" value={request} />
      <label className="sr-only" htmlFor={`amt-${booking}`}>Amount in dollars</label>
      <input id={`amt-${booking}`} name="amount" inputMode="decimal" defaultValue={(outstandingCents / 100).toFixed(2)}
        className="h-10 w-24 rounded-lg border border-grid px-2 text-right tabular-nums" />
      <label className="sr-only" htmlFor={`m-${booking}`}>Method</label>
      <select id={`m-${booking}`} name="method" defaultValue="cash" className="h-10 rounded-lg border border-grid bg-white px-2">
        <option value="cash">Cash</option><option value="card">Card</option>
      </select>
      <button disabled={pending} className="h-10 rounded-lg bg-turf px-3 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Recording…" : "Record"}</button>
      {state?.ok && <p role="status" className="w-full text-sm text-turf">{state.ok}</p>}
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
