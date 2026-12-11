"use client";
import { useActionState } from "react";
import { removeGuest, type RemoveState } from "./actions";

/** A walk-in customer's removal request (managers and owners; the database refuses anyone else). */
export function RemoveGuest({ slug, club, customerKey }: { slug: string; club: string; customerKey: string }) {
  const [s, act, pending] = useActionState<RemoveState, FormData>(removeGuest, null);
  if (s?.ok) return <p role="status" className="mt-3 text-sm text-turf">{s.ok}</p>;
  return (
    <details className="mt-4 rounded-xl border border-grid bg-white p-3">
      <summary className="cursor-pointer text-sm font-semibold">Remove this customer&apos;s details (privacy request)</summary>
      <form action={act} className="mt-3 space-y-2" aria-label="Remove this customer's details">
        <input type="hidden" name="slug" value={slug} /><input type="hidden" name="club" value={club} /><input type="hidden" name="key" value={customerKey} />
        <p className="text-xs text-muted">Their name and phone are removed from every booking at this club, with their notes. Amounts and dates stay. Not possible while they have a booking ahead or money is open.</p>
        <label className="block text-sm">Request reference<input name="reference" required maxLength={120} className="mt-1 h-11 w-full rounded-xl border border-grid px-3" /></label>
        <label className="block text-sm">How it was made<input name="reason" required maxLength={500} placeholder="Asked at the desk, identity checked" className="mt-1 h-11 w-full rounded-xl border border-grid px-3" /></label>
        {s?.error && <p role="alert" className="text-sm text-danger">{s.error}</p>}
        <button disabled={pending} className="h-11 rounded-xl border border-danger px-4 text-sm font-semibold text-danger">{pending ? "Removing…" : "Remove their details"}</button>
      </form>
    </details>
  );
}
