"use client";
/**
 * WS6 (14 Dec): staff notes (0145) and shortening (0148) in the website's booking sheet, as the app has them.
 * The server decides permission (any member of the booking's club, rank ≥ 1), price (quote_move) and refusals.
 */
import { useEffect, useRef, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { hhmm } from "@/lib/time";
import { NOTE_MAX, noteErrorText, shortenChoices, shortenErrorText, type DeskNote } from "@/lib/desk/reception090";

const btn2 = "rounded-xl border border-line-strong py-3 text-base text-turf disabled:opacity-50";
const btn1 = "rounded-xl bg-action py-3 text-base font-medium text-white disabled:opacity-50";

export function BookingNotes({ bookingId, tz }: { bookingId: string; tz: string }) {
  const [list, setList] = useState<DeskNote[] | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const req = useRef(crypto.randomUUID());   // one id per note being written: a resend after a lost answer replays it
  async function read() {
    const { data, error } = await createClient().rpc("booking_notes_list", { p_booking: bookingId });
    if (error || !Array.isArray(data)) { setReadFailed(true); return; }
    setReadFailed(false);
    setList((data as DeskNote[]).map((x) => ({ ...x, note_id: Number(x.note_id) })));
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void read(); }, [bookingId]);   // eslint-disable-line react-hooks/exhaustive-deps
  async function add() {
    setBusy(true); setMsg(null);
    const { error } = await createClient().rpc("add_booking_note", { p_booking: bookingId, p_body: text.trim(), p_request: req.current });
    setBusy(false);
    if (error) { setMsg(noteErrorText(error.message)); await read(); return; }
    setText(""); req.current = crypto.randomUUID(); await read();
  }
  async function withdraw(id: number) {
    if (!window.confirm("Withdraw this note? Its text is erased; who wrote it and when stay visible.")) return;
    setBusy(true); setMsg(null);
    const { error } = await createClient().rpc("withdraw_booking_note", { p_note: id });
    setBusy(false);
    if (error) setMsg(noteErrorText(error.message));
    await read();
  }
  const when = (iso: string) => `${formatInTimeZone(new Date(iso), tz, "d MMM")} ${hhmm(iso, tz)}`;
  const len = text.trim().length;
  return (
    <section aria-labelledby={`notes-${bookingId}`} data-testid="booking-notes" className="flex min-w-0 flex-col gap-2 rounded-xl border border-grid p-3">
      <h3 id={`notes-${bookingId}`} className="text-sm font-semibold">Staff notes <span className="font-normal text-muted">(the player never sees them)</span></h3>
      {list === null && !readFailed && <p className="text-sm text-muted" role="status">Reading notes…</p>}
      {readFailed && <p className="text-sm text-muted" role="status">Couldn&apos;t read the notes.</p>}
      {list?.length === 0 && <p className="text-sm text-muted">No notes.</p>}
      {list && list.length > 0 && (
        <ul className="flex flex-col gap-2">
          {list.map((x) => (
            <li key={x.note_id} className="rounded-lg bg-surface-2 p-2 text-sm">
              <p className="text-xs text-subtle">{x.created_by_name ?? "Staff"}{x.mine ? " (you)" : ""} · {when(x.created_at)}</p>
              {x.body !== null
                ? <p className="whitespace-pre-wrap break-words">{x.body}</p>
                : <p className="text-muted">{x.purged ? "Text erased (kept 400 days after the booking)" : `Withdrawn${x.withdrawn_by_name ? ` by ${x.withdrawn_by_name}` : ""}${x.withdrawn_at ? `, ${when(x.withdrawn_at)}` : ""}`}</p>}
              {x.can_withdraw && x.body !== null && (
                <button type="button" disabled={busy} onClick={() => void withdraw(x.note_id)} className="mt-1 min-h-11 text-sm text-danger underline">Withdraw this note</button>
              )}
            </li>
          ))}
        </ul>
      )}
      <label className="text-sm" htmlFor={`note-new-${bookingId}`}>New staff note</label>
      <textarea id={`note-new-${bookingId}`} value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }} rows={2} maxLength={NOTE_MAX + 50}
        placeholder="For the staff only" className="w-full min-w-0 rounded-xl border border-line-strong p-2 text-base" />
      <p className={`text-xs ${len > NOTE_MAX ? "text-danger" : "text-subtle"}`}>{len} / {NOTE_MAX} · a note can&apos;t be edited; add a new one to correct it</p>
      {msg && <p role="alert" className="text-sm font-semibold">{msg}</p>}
      <button type="button" disabled={busy || len === 0 || len > NOTE_MAX} onClick={() => void add()} className={btn2}>{busy ? "Saving…" : "Add note"}</button>
    </section>
  );
}

export function ShortenPanel({ booking, grid, minMinutes, tz, busy, onShorten, onClose }: {
  booking: { id: string; court_id: string | null; start_at: string; end_at: string };
  grid: number; minMinutes: number; tz: string; busy: boolean;
  onShorten: (start: string, end: string, expectedPrice: number, requestId: string) => void; onClose: () => void;
}) {
  const [now] = useState(() => Date.now());
  const choices = shortenChoices(booking, grid, minMinutes, now);
  const [pick, setPick] = useState<number | null>(null);
  const [quote, setQuote] = useState<{ current: number; next: number } | "loading" | "failed" | null>(null);
  const req = useRef(crypto.randomUUID());   // one id for this shortening: a resend after a lost answer replays it
  if (!choices.length) return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">This booking can&apos;t be made shorter (already the minimum length, or ending).</p>
      <button type="button" onClick={onClose} className="py-2 text-sm text-muted">Back</button>
    </div>
  );
  const c = pick === null ? null : choices[pick];
  async function choose(i: number) {
    setPick(i); setQuote("loading");
    const ch = choices[i];
    const { data, error } = await createClient().rpc("quote_move", { p_booking: booking.id, p_court: booking.court_id, p_start: ch.start, p_end: ch.end });
    const d = data as { current: number | string; new: number | string; kind: string } | null;
    setQuote(error || !d ? "failed" : { current: Number(d.current), next: Number(d.new) });
  }
  const t = (iso: string) => hhmm(iso, tz);
  const ready = quote && typeof quote === "object";
  return (
    <div className="flex flex-col gap-3" data-testid="shorten-panel">
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold">New time (inside the booking)</legend>
        <div role="radiogroup" className="flex flex-wrap gap-2">
          {choices.map((ch, i) => (
            <button key={`${ch.start}-${ch.end}`} type="button" role="radio" aria-checked={pick === i} onClick={() => void choose(i)}
              className={`chip whitespace-nowrap ${pick === i ? "chip-on" : ""}`}>{t(ch.start)}–{t(ch.end)}</button>
          ))}
        </div>
      </fieldset>
      {c && (
        <div className="text-sm">
          <p>Court time released: {[c.releasedBefore, c.releasedAfter].filter(Boolean).map((r) => `${t(r![0])}–${t(r![1])}`).join(" and ")}</p>
          {quote === "loading" && <p className="text-muted" role="status">Asking the server for the price…</p>}
          {quote === "failed" && <p role="alert">Couldn&apos;t get the price. Choose the time again.</p>}
          {ready && <p>Price (from the club&apos;s prices): {quote.next === quote.current ? `stays $${quote.current.toFixed(2)}` : `$${quote.current.toFixed(2)} → $${quote.next.toFixed(2)}`}</p>}
          <p className="mt-1 text-xs text-subtle">Money already collected is never refunded automatically. If more was collected than the new price, the change is refused.</p>
        </div>
      )}
      <button type="button" disabled={busy || !c || !ready} onClick={() => c && ready && onShorten(c.start, c.end, quote.next, req.current)} className={btn1}>
        {busy ? "Saving…" : "Shorten the booking"}
      </button>
      <button type="button" disabled={busy} onClick={onClose} className="py-2 text-sm text-muted">Back</button>
    </div>
  );
}
export { shortenErrorText };
