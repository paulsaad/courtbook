"use client";

import { friendlyError } from "@/lib/types";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { hhmm } from "@/lib/time";
import { feeOnlyCheckout } from "@/lib/checkoutTerms";

type Props = {
  bookingId: string; paymentId: string; status: string;
  clubName: string; clubSlug: string; timezone: string; courtName: string;
  /** the club's cancellation cutoff, said before paying (review of #199) */
  cutoffHours?: number;
  startAt: string; endAt: string; holdExpiresAt: string | null;
  price: number; fee: number; total: number;
  /** fee_online club (M12.1): only the booking fee is paid here; the court is paid at the club */
  feeOnly?: boolean; simulated?: boolean;
  lastAttempt?: { status: string; outcome: string | null; endReason?: string | null } | null; attemptsLeft?: number;
};

/** Attempt states after which this tap is over. Any other ("starting", "open" — even without a usable payment page —
 *  or one this page does not know) keeps the request key, so the next tap asks about the same attempt. */
const FINISHED = new Set(["succeeded", "failed", "expired"]);

/** What the latest fee attempt came to, in the player's words (null: nothing worth saying).
 *  `ended`: the hold is over (expired, released or closed). Then no attempt can be made on it (start_payment_attempt
 *  refuses hold_expired), so "try again" is never offered; and an attempt still unresolved can no longer confirm this
 *  booking: if its money arrives it is owed back (§2, 7 Dec; simulator S25–S27). Same rule as the app's payView. */
const PROVIDER_FINAL = ["provider_failed", "provider_expired", "abandoned"];
/** 0132: unresolved = the provider has not given its final answer (starting, open, or closed by CourtBook's own timeout:
 *  expired with unknown_timeout, or no reason recorded). Only a provider-final end says "did not go through". */
const unresolved = (a: NonNullable<Props["lastAttempt"]>) =>
  a.status === "starting" || a.status === "open" || ((a.status === "failed" || a.status === "expired") && !PROVIDER_FINAL.includes(a.endReason ?? ""));
/** 9 Dec (Aux W1): no new tap while CourtBook's own timeout closed the last attempt and the provider has not answered:
 *  0132 refuses it (other_payment_unresolved), and the page must not offer it. A starting or open attempt keeps the
 *  button: the same tap resumes that attempt's page. */
export const payBlocked = (a: Props["lastAttempt"] | null | undefined) =>
  !!a && unresolved(a) && a.status !== "starting" && a.status !== "open";

export function attemptNotice(a: Props["lastAttempt"], left: number, ended = false): string | null {
  if (!a) return null;
  const again = ended ? "" : left > 0 ? ` You can try again (${left} ${left === 1 ? "try" : "tries"} left).` : " No tries left for this hold: pick the slot again if it is still free.";
  if (unresolved(a)) {
    if (ended)
      return "We're still checking that payment with the provider. The hold has ended, so it can no longer confirm this booking: if the payment went through, it is recorded as owed to you and MatchSlot refunds it.";
    if (a.status === "starting" || a.status === "open") return "Waiting for the payment provider to confirm. If you paid, this page will update. Reload it in a moment.";
    // 9 Dec (Aux W1): CourtBook's own timeout, hold still live. 0132: no second payment until the provider answers, and a
    // success now still confirms this booking, so never "try again" and never "will be refunded"
    return "We haven't had a final answer from the payment provider about that payment yet. Don't pay again: if it went through, your booking will be confirmed. Reload this page in a moment.";
  }
  // 0109 (M1 review S3): "did not go through" only when the provider itself said so, or it was never sent to it
  if (a.status === "failed" || a.status === "expired") return `That payment did not go through.${again}`;
  if (a.status === "succeeded" && a.outcome && a.outcome !== "confirmed") return `We received a payment we could not use for this booking. It will be refunded in full.${again}`;
  return null;
}

export default function PayPanel(p: Props) {
  const router = useRouter();
  // one key per tap: a retry of the same tap (lost answer) reuses it and gets the same attempt, never a second charge
  const [requestKey, setRequestKey] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!p.holdExpiresAt) return;
    const end = new Date(p.holdExpiresAt).getTime();
    const tick = () => setLeft(Math.max(0, Math.floor((end - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [p.holdExpiresAt]);

  const expired = p.status !== "pending" || left === 0;

  async function payFee() {
    setBusy(true); setError(null);
    const key = requestKey ?? crypto.randomUUID();
    setRequestKey(key);
    let res: Response;
    try {
      res = await fetch("/api/pay/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ paymentId: p.paymentId, requestKey: key }) });
    } catch {
      setBusy(false); setError("No connection, so we couldn't tell whether the payment started. When you're back online, tap Pay again: it checks this same payment first."); return;
    }
    const json = (await res.json().catch(() => ({}))) as { outcome?: string; error?: string; redirect?: string; state?: string; final?: boolean };
    if (json.redirect) { window.location.href = json.redirect; return; }
    if (json.outcome === "confirmed" || json.outcome === "already_recorded") { router.replace(`/bookings/${p.bookingId}?new=1`); return; }
    // The key is forgotten only once this tap's outcome is known: a finished attempt (outcome / state) or a refusal the
    // server marks final. "In progress", "uncertain" or an unreadable answer keep it, so the next tap asks about the
    // SAME attempt instead of starting another (review of PR #34).
    if (json.outcome || FINISHED.has(json.state ?? "") || json.final === true) setRequestKey(null);
    setBusy(false);
    if (!res.ok) { setError(friendlyError(json.error ?? "Payment failed.")); router.refresh(); return; }
    router.refresh();                                      // shows what happened to this attempt (attemptNotice)
  }

  async function pay() {
    if (p.feeOnly) return payFee();
    setBusy(true); setError(null);
    const res = await fetch("/api/pay/simulate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ paymentId: p.paymentId }) });
    const json = (await res.json()) as { outcome?: string; error?: string; redirect?: string };
    if (!res.ok) { setBusy(false); setError(friendlyError(json.error ?? "Payment failed.")); return; }
    if (json.redirect) { window.location.href = json.redirect; return; }
    if (json.outcome === "confirmed" || json.outcome === "already_paid") { router.replace(`/bookings/${p.bookingId}?new=1`); return; }
    setBusy(false);
    setError("The slot was released before the payment completed. You will be refunded.");
  }

  async function giveUp() {
    setBusy(true);
    const { data } = await createClient().rpc("release_hold", { p_booking: p.bookingId });
    // 0109 (M2): the payment confirmed the booking first: the court is booked, never answered as released
    if (data === "already_confirmed") { router.replace(`/bookings/${p.bookingId}?new=1`); return; }
    router.replace(`/club/${p.clubSlug}`);
  }

  const day = formatInTimeZone(new Date(p.startAt), p.timezone, "EEEE d MMMM");

  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5">
      <Link href={`/club/${p.clubSlug}`} className="text-sm text-muted">‹ {p.clubName}</Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Confirm and pay</h1>
        <p className="mt-1 text-muted">{p.courtName} · {day}, {hhmm(p.startAt, p.timezone)}–{hhmm(p.endAt, p.timezone)}</p>
      </div>

      {p.feeOnly ? (
        // review of #199: before paying, the court price at the club, the fee online, the total, and the conditions
        // (src/lib/checkoutTerms.ts, the same words as the app)
        (() => { const t = feeOnlyCheckout({ price: p.price, fee: p.fee, cutoffHours: p.cutoffHours ?? 0, clubName: p.clubName }); return (
        <div className="rounded-2xl border border-grid bg-white p-4 text-sm" data-testid="checkout-terms">
          {t.lines.map((l) => <div key={l.label} className="flex justify-between py-1"><span>{l.label}</span><span>{l.amount}</span></div>)}
          <div className="mt-2 flex justify-between border-t border-grid pt-3 text-base font-semibold"><span>{t.total.label}</span><span>{t.total.amount}</span></div>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted">{t.conditions.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>); })()
      ) : (
      <div className="rounded-2xl border border-grid bg-white p-4 text-sm">
        <div className="flex justify-between py-1"><span>Court</span><span>${p.price.toFixed(2)}</span></div>
        <div className="flex justify-between py-1"><span>Booking fee</span><span>${p.fee.toFixed(2)}</span></div>
        <div className="mt-2 flex justify-between border-t border-grid pt-3 text-base font-semibold"><span>Total</span><span>${p.total.toFixed(2)}</span></div>
      </div>
      )}
      {p.feeOnly && !error && attemptNotice(p.lastAttempt ?? null, p.attemptsLeft ?? 0, expired) && (
        <p className="rounded-lg bg-paper px-3 py-2 text-sm">{attemptNotice(p.lastAttempt ?? null, p.attemptsLeft ?? 0, expired)}</p>
      )}

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-danger">{error}</p>}

      {expired ? (
        <>
          <p className="rounded-xl bg-paper p-4 text-sm">This hold has expired. Pick the slot again if it is still free.</p>
          <Link href={`/club/${p.clubSlug}`} className="rounded-xl bg-action py-3.5 text-center font-medium text-white">Back to courts</Link>
        </>
      ) : (
        <>
          <button disabled={busy || (p.feeOnly && ((p.attemptsLeft ?? 0) <= 0 || payBlocked(p.lastAttempt)))} onClick={pay} className="rounded-xl bg-action py-3.5 text-base font-medium text-white disabled:opacity-50">
            {busy ? "Paying…" : p.feeOnly ? `Pay the $${p.fee.toFixed(2)} booking fee` : `Pay $${p.total.toFixed(2)}`}
          </button>
          <p className="text-center text-xs text-muted">
            {p.feeOnly && !p.simulated ? "" : "Test mode: no money is taken. "}Slot held for {left !== null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "…"}.
          </p>
          <button disabled={busy} onClick={giveUp} className="rounded-xl border border-grid bg-white py-3 text-base">Cancel and release the slot</button>
        </>
      )}
    </main>
  );
}
