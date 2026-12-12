"use client";
import { useActionState, useEffect } from "react";
import { removeGuest, type RemoveState } from "./actions";

export type RemovableVisit = { booking_id: string; label: string };
const REASONS: [string, string][] = [["asked_at_desk", "Asked at the desk"], ["asked_by_phone", "Asked by phone"], ["asked_by_email", "Asked by e-mail"],
  ["asked_through_matchslot", "Asked through MatchSlot"], ["legal_request", "A legal request"]];
// Paul's P4 (12 Dec): reasonable identity verification, recorded as how it was done (never a document number)
const IDENTITY: [string, string][] = [["seen_in_person", "Seen in person (we recognise them, or they showed ID)"], ["called_back_on_booking_phone", "Called back on the phone number of these bookings"],
  ["reply_from_known_email", "A reply from an e-mail address we already know is theirs"], ["verified_legal_request", "A verified legal request"]];

/** A walk-in customer's removal request (managers and owners; the database refuses anyone else). The bookings are
 *  ticked one by one: a shared name or phone never decides who someone is. */
export function RemoveGuest({ slug, club, visits, onDone }: { slug: string; club: string; visits: RemovableVisit[]; onDone?: () => void }) {
  const [s, act, pending] = useActionState<RemoveState, FormData>(removeGuest, null);
  useEffect(() => { if (s?.ok) onDone?.(); }, [s, onDone]);   // the page re-reads this customer's bookings (nothing is cached elsewhere)
  if (s?.ok) return <p role="status" className="mt-3 text-sm text-turf">{s.ok}</p>;
  return (
    <details className="mt-4 rounded-xl border border-grid bg-white p-3">
      <summary className="cursor-pointer text-sm font-semibold">Remove this customer&apos;s details (privacy request)</summary>
      <form action={act} className="mt-3 space-y-2" aria-label="Remove this customer's details">
        <input type="hidden" name="slug" value={slug} /><input type="hidden" name="club" value={club} />
        <p className="text-xs text-muted">Tick only the bookings that belong to the person asking: two different people can have the same name or share a phone. Their name and phone are removed from the ticked bookings, with their notes. Amounts and dates stay. Not possible for a booking still ahead or with money open. Do not write the person&apos;s name anywhere in MatchSlot.</p>
        <fieldset className="space-y-1"><legend className="text-sm font-medium">Their bookings</legend>
          {visits.map((v) => (
            <label key={v.booking_id} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="booking" value={v.booking_id} className="h-5 w-5" />{v.label}</label>
          ))}
        </fieldset>
        <label className="block text-sm">How it was asked<select name="reason" required className="mt-1 h-11 w-full rounded-xl border border-grid px-3">{REASONS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label className="block text-sm">How you checked who is asking<select name="identity" required defaultValue="" className="mt-1 h-11 w-full rounded-xl border border-grid px-3"><option value="" disabled>Choose</option>{IDENTITY.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <p className="text-xs text-muted">Don&apos;t write or keep an ID number: only how you checked is recorded.</p>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" className="h-5 w-5" />I checked who is asking and these bookings are theirs</label>
        {s?.error && <p role="alert" className="text-sm text-danger">{s.error}</p>}
        <button disabled={pending} className="h-11 rounded-xl border border-danger px-4 text-sm font-semibold text-danger">{pending ? "Removing…" : "Remove their details"}</button>
      </form>
    </details>
  );
}
