"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { dayProblem, dayText, hhmm, hoursErrorText, OUTCOME_TEXT, sameWeek, timeOptions, type Interval, type Week, weekFromRows, weekPayload, WEEKDAYS } from "@/lib/club/hours";
import { bookingDate, hhmm as clock, prettyDate } from "@/lib/time";

export type WeekRow = { isodow: number; open_min: number; close_min: number; source: "week" | "club" };
export type Exception = { on_date: string; open_min: number | null; close_min: number | null; note: string | null };
export type Outside = { booking_id: string; court_name: string; start_at: string; end_at: string; status: string; name: string | null; verdict: string };
export type Series = { id: string; court_ids: string[]; isodow: number; start_min: number; end_min: number; from_date: string; until_date: string; reason: string; ended_from: string | null };
type Pending = { what: string; weekly: unknown; dates: unknown; rows: Outside[] };
type SeriesRow = { on_date: string; court_id: string; start_at: string; end_at: string; outcome: string; booking_id: string | null };

const box = "rounded-2xl border border-grid bg-white p-4";
const btn = "inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-semibold disabled:opacity-50";
const sel = "h-10 rounded-lg border border-grid bg-white px-2 text-sm";

export default function HoursEditor({ clubId, timezone, today, slotMinutes, week, exceptions, outside, courts, series }: {
  clubId: string; slug: string; timezone: string; today: string; slotMinutes: number;
  week: WeekRow[]; exceptions: Exception[]; outside: Outside[]; courts: { id: string; name: string }[]; series: Series[];
}) {
  const router = useRouter();
  const hasSchedule = week.some((r) => r.source === "week");
  const initial = useMemo(() => weekFromRows(week), [week]);
  const [draft, setDraft] = useState<Week>(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const times = timeOptions(slotMinutes);
  const courtName = new Map(courts.map((c) => [c.id, c.name]));
  const problems = WEEKDAYS.map(({ iso }) => dayProblem(draft[iso] ?? [])).filter(Boolean);

  // every change: a dry run first; bookings it would leave outside the hours are listed and must be confirmed
  async function apply(what: string, weekly: unknown, dates: unknown, ack?: number) {
    setBusy(true); setMessage(null);
    const supabase = createClient();
    if (ack === undefined) {
      const { data, error } = await supabase.rpc("club_set_hours", { p_club: clubId, p_weekly: weekly, p_dates: dates, p_dry_run: true, p_ack_bookings: 0 });
      if (error) { setBusy(false); setMessage({ ok: false, text: hoursErrorText(error.message) }); return; }
      const rows = (data ?? []) as Outside[];
      if (rows.length > 0) { setBusy(false); setPending({ what, weekly, dates, rows }); return; }
      ack = 0;
    }
    const { error } = await supabase.rpc("club_set_hours", { p_club: clubId, p_weekly: weekly, p_dates: dates, p_dry_run: false, p_ack_bookings: ack });
    setBusy(false);
    if (error) {
      setPending(null);
      setMessage({ ok: false, text: hoursErrorText(error.message) });
      return;
    }
    setPending(null);
    setMessage({ ok: true, text: `${what}: saved.${ack ? ` ${ack} booking${ack === 1 ? " is" : "s are"} kept outside the new hours (listed below).` : ""}` });
    router.refresh();
  }

  const setDay = (iso: number, iv: Interval[]) => setDraft((w) => ({ ...w, [iso]: iv }));

  return (
    <div className="space-y-5">
      {message && <p role="status" className={`rounded-xl px-4 py-3 text-sm ${message.ok ? "bg-turf-soft text-turf" : "bg-cedar-soft text-[#A51C20]"}`}>{message.text}</p>}

      {pending && (
        <section role="alertdialog" aria-label="Bookings outside the new hours" className="rounded-2xl border-2 border-sand bg-sand-soft p-4">
          <h2 className="font-semibold">{pending.rows.length} booking{pending.rows.length === 1 ? "" : "s"} would fall outside the new hours</h2>
          <p className="mt-1 text-sm">They will <strong>stay booked</strong>, exactly as they are, and can still be paid or cancelled. Nothing is cancelled for you: call the players if they need to move.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button disabled={busy} onClick={() => apply(pending.what, pending.weekly, pending.dates, pending.rows.length)} className={`${btn} bg-turf text-white`}>
              Save and keep these {pending.rows.length} booking{pending.rows.length === 1 ? "" : "s"}
            </button>
            <button disabled={busy} onClick={() => setPending(null)} className={`${btn} border border-grid`}>Don&apos;t change anything</button>
          </div>
          <ul className="mt-2 divide-y divide-grid text-sm">
            {pending.rows.map((r) => (
              <li key={r.booking_id} className="py-1.5 tabular-nums">{prettyDate(bookingDate(r.start_at, timezone))} · {clock(r.start_at, timezone)}–{clock(r.end_at, timezone)} · {r.court_name} · {r.name ?? "Player"}</li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="week-h" className={box}>
        <h2 id="week-h" className="font-semibold">Every week</h2>
        <p className="mt-1 text-sm text-muted">
          {hasSchedule ? "Your own weekly hours. A day can have a break (two periods); a day with no period is closed."
                       : "Today every day has the same hours. Change a day below to set different hours or a midday break."}
        </p>
        <div className="mt-3 divide-y divide-grid">
          {WEEKDAYS.map(({ iso, label }) => {
            const iv = draft[iso] ?? [];
            const problem = dayProblem(iv);
            return (
              <div key={iso} className="flex flex-wrap items-center gap-2 py-2" role="group" aria-label={label}>
                <span className="w-28 text-sm font-medium">{label}</span>
                {iv.length === 0 && <span className="text-sm text-muted">Closed</span>}
                {iv.map((x, i) => (
                  <span key={i} className="flex items-center gap-1">
                    <label className="sr-only" htmlFor={`o-${iso}-${i}`}>{label} period {i + 1} opens</label>
                    <select id={`o-${iso}-${i}`} className={sel} value={x.open} onChange={(e) => setDay(iso, iv.map((y, j) => (j === i ? { ...y, open: +e.target.value } : y)))}>
                      {times.filter((t) => t < 1440).map((t) => <option key={t} value={t}>{hhmm(t)}</option>)}
                    </select>
                    <span aria-hidden>–</span>
                    <label className="sr-only" htmlFor={`c-${iso}-${i}`}>{label} period {i + 1} closes</label>
                    <select id={`c-${iso}-${i}`} className={sel} value={x.close} onChange={(e) => setDay(iso, iv.map((y, j) => (j === i ? { ...y, close: +e.target.value } : y)))}>
                      {times.filter((t) => t > 0).map((t) => <option key={t} value={t}>{hhmm(t)}</option>)}
                    </select>
                    <button type="button" onClick={() => setDay(iso, iv.filter((_, j) => j !== i))} className="min-h-11 px-2 text-sm text-muted underline" aria-label={`Remove ${label} period ${i + 1}`}>Remove</button>
                  </span>
                ))}
                {iv.length < 3 && (
                  <button type="button" onClick={() => setDay(iso, [...iv, iv.length ? { open: Math.min(iv[iv.length - 1].close + 60, 1380), close: 1440 } : { open: 480, close: 1320 }])}
                    className="min-h-11 px-2 text-sm font-semibold text-turf underline">{iv.length ? "Add a period" : "Open this day"}</button>
                )}
                {iso === 1 && (
                  <button type="button" onClick={() => setDraft((w) => ({ ...w, 2: w[1], 3: w[1], 4: w[1], 5: w[1] }))} className="min-h-11 px-2 text-sm text-turf underline">Copy Monday to Tuesday–Friday</button>
                )}
                {problem && <span className="w-full text-sm text-cedar">{label}: {problem}</span>}
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={busy || problems.length > 0 || (hasSchedule && sameWeek(draft, initial))}
            onClick={() => apply("Weekly hours", weekPayload(draft), null)} className={`${btn} bg-turf text-white`}>Save weekly hours</button>
          {!sameWeek(draft, initial) && <button disabled={busy} onClick={() => setDraft(initial)} className={`${btn} border border-grid`}>Undo changes</button>}
          {hasSchedule && (
            <button disabled={busy} onClick={() => apply("One opening time for every day", [], null)} className={`${btn} border border-grid`}>
              Go back to one opening time for every day
            </button>
          )}
        </div>
      </section>

      <SpecialDays today={today} times={times} exceptions={exceptions} busy={busy}
        onSave={(d) => apply(d.closed ? `Closed on ${prettyDate(d.date)}` : `Special hours on ${prettyDate(d.date)}`, null, [d.closed
          ? { date: d.date, closed: true, note: d.note }
          : { date: d.date, intervals: d.intervals.map((x) => ({ open: hhmm(x.open), close: hhmm(x.close) })), note: d.note }])}
        onRemove={(date) => apply(`Back to normal hours on ${prettyDate(date)}`, null, [{ date, clear: true }])} />

      <section aria-labelledby="out-h" className={box}>
        <h2 id="out-h" className="font-semibold">Bookings outside the opening hours</h2>
        {outside.length === 0
          ? <p className="mt-1 text-sm text-muted">None. Every upcoming booking is inside the hours.</p>
          : <>
              <p className="mt-1 text-sm">These were kept when the hours changed. Call the players if they need to move.</p>
              <ul className="mt-2 divide-y divide-grid text-sm">
                {outside.map((r) => <li key={r.booking_id} className="py-1.5 tabular-nums">{prettyDate(bookingDate(r.start_at, timezone))} · {clock(r.start_at, timezone)}–{clock(r.end_at, timezone)} · {r.court_name} · {r.name ?? "Player"}</li>)}
              </ul>
            </>}
      </section>

      <RecurringBlocks clubId={clubId} timezone={timezone} today={today} times={times} courts={courts} courtName={courtName} series={series} onDone={() => router.refresh()} />
    </div>
  );
}

function SpecialDays({ today, times, exceptions, busy, onSave, onRemove }: {
  today: string; times: number[]; exceptions: Exception[]; busy: boolean;
  onSave: (d: { date: string; closed: boolean; intervals: Interval[]; note: string }) => void; onRemove: (date: string) => void;
}) {
  const [date, setDate] = useState("");
  const [closed, setClosed] = useState(true);
  const [iv, setIv] = useState<Interval>({ open: 600, close: 1080 });
  const [note, setNote] = useState("");
  const byDate = new Map<string, Exception[]>();
  for (const e of exceptions) byDate.set(e.on_date, [...(byDate.get(e.on_date) ?? []), e]);
  return (
    <section aria-labelledby="special-h" className={box}>
      <h2 id="special-h" className="font-semibold">Holidays and special days</h2>
      <p className="mt-1 text-sm text-muted">A date here replaces that day&apos;s weekly hours: closed all day (a holiday) or its own hours.</p>
      {byDate.size > 0 && (
        <ul className="mt-2 divide-y divide-grid text-sm">
          {[...byDate.entries()].map(([d, rows]) => (
            <li key={d} className="flex flex-wrap items-center gap-2 py-1.5">
              <span className="w-40 font-medium">{prettyDate(d)}</span>
              <span>{rows[0].open_min == null ? "Closed" : dayText(rows.map((r) => ({ open: r.open_min!, close: r.close_min! })))}</span>
              {rows[0].note && <span className="text-muted">· {rows[0].note}</span>}
              <button disabled={busy} onClick={() => onRemove(d)} className="ml-auto min-h-11 text-sm text-muted underline">Back to normal hours</button>
            </li>
          ))}
        </ul>
      )}
      <form className="mt-3 flex flex-wrap items-end gap-2" aria-label="Add a special day" onSubmit={(e) => { e.preventDefault(); if (date) onSave({ date, closed, intervals: [iv], note }); }}>
        <label className="text-sm"><span className="block text-xs text-muted">Date</span><input type="date" required min={today} value={date} onChange={(e) => setDate(e.target.value)} className={sel} /></label>
        <label className="text-sm"><span className="block text-xs text-muted">That day</span>
          <select className={sel} value={closed ? "closed" : "hours"} onChange={(e) => setClosed(e.target.value === "closed")}>
            <option value="closed">Closed all day</option><option value="hours">Open, special hours</option>
          </select></label>
        {!closed && <>
          <label className="text-sm"><span className="block text-xs text-muted">Opens</span><select className={sel} value={iv.open} onChange={(e) => setIv({ ...iv, open: +e.target.value })}>{times.filter((t) => t < 1440).map((t) => <option key={t} value={t}>{hhmm(t)}</option>)}</select></label>
          <label className="text-sm"><span className="block text-xs text-muted">Closes</span><select className={sel} value={iv.close} onChange={(e) => setIv({ ...iv, close: +e.target.value })}>{times.filter((t) => t > 0).map((t) => <option key={t} value={t}>{hhmm(t)}</option>)}</select></label>
        </>}
        <label className="text-sm"><span className="block text-xs text-muted">Note (optional)</span><input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Christmas (no customer names)" className={`${sel} w-44`} /></label>
        <button disabled={busy || !date || (!closed && iv.open >= iv.close)} className={`${btn} bg-turf text-white`}>Save this day</button>
      </form>
    </section>
  );
}

function RecurringBlocks({ clubId, timezone, today, times, courts, courtName, series, onDone }: {
  clubId: string; timezone: string; today: string; times: number[]; courts: { id: string; name: string }[]; courtName: Map<string, string>;
  series: Series[]; onDone: () => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [iso, setIso] = useState(1);
  const [start, setStart] = useState(1140); const [end, setEnd] = useState(1200);
  const [from, setFrom] = useState(today); const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [check, setCheck] = useState<SeriesRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [stopFrom, setStopFrom] = useState<Record<string, string>>({});
  const args = { p_club: clubId, p_courts: picked, p_isodow: iso, p_start: hhmm(start), p_end: hhmm(end), p_from: from, p_until: until, p_reason: reason };
  const ready = picked.length > 0 && until && from && until >= from && start < end && reason.trim().length > 0;
  const inWay = (check ?? []).filter((r) => !["ok", "past"].includes(r.outcome));
  const toCreate = (check ?? []).filter((r) => r.outcome === "ok").length;

  async function run(dry: boolean) {
    setBusy(true); setMsg(null);
    // every argument written out (not spread), so the stage-compatibility check can resolve this call against each schema
    const { data, error } = await createClient().rpc("staff_block_series", {
      p_club: args.p_club, p_courts: args.p_courts, p_isodow: args.p_isodow, p_start: args.p_start, p_end: args.p_end,
      p_from: args.p_from, p_until: args.p_until, p_reason: args.p_reason, p_dry_run: dry,
    });
    setBusy(false);
    if (error) { setMsg({ ok: false, text: hoursErrorText(error.message) }); if (!dry) setCheck(null); return; }
    if (dry) { setCheck((data ?? []) as SeriesRow[]); return; }
    setCheck(null); setMsg({ ok: true, text: `${(data as SeriesRow[]).filter((r) => r.outcome === "created").length} blocks created.` }); onDone();
  }
  async function stop(id: string) {
    const d = stopFrom[id] || today;
    setBusy(true); setMsg(null);
    const { data, error } = await createClient().rpc("staff_end_block_series", { p_series: id, p_from: d });
    setBusy(false);
    if (error) { setMsg({ ok: false, text: hoursErrorText(error.message) }); return; }
    setMsg({ ok: true, text: `${data} block${data === 1 ? "" : "s"} removed from ${prettyDate(d)} on.` }); onDone();
  }
  const reset = () => setCheck(null);

  return (
    <section aria-labelledby="rb-h" className={box}>
      <h2 id="rb-h" className="font-semibold">Recurring blocks</h2>
      <p className="mt-1 text-sm text-muted">The same courts blocked every week (academy, league night), up to 26 weeks. Checked first: if a booking or the club&apos;s hours are in the way, nothing is created.</p>
      {msg && <p role="status" className={`mt-2 rounded-xl px-3 py-2 text-sm ${msg.ok ? "bg-turf-soft text-turf" : "bg-cedar-soft text-[#A51C20]"}`}>{msg.text}</p>}
      {series.length > 0 && (
        <ul className="mt-2 divide-y divide-grid text-sm">
          {series.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 py-1.5">
              <span className="font-medium">{s.reason}</span>
              <span>{WEEKDAYS.find((w) => w.iso === s.isodow)?.label}s {hhmm(s.start_min)}–{hhmm(s.end_min)} · {s.court_ids.map((c) => courtName.get(c) ?? "court").join(", ")}</span>
              <span className="text-muted">{prettyDate(s.from_date)} to {prettyDate(s.ended_from && s.ended_from < s.until_date ? s.ended_from : s.until_date)}{s.ended_from ? " (stopped)" : ""}</span>
              <label className="ml-auto text-xs"><span className="sr-only">Stop {s.reason} from</span><input type="date" min={today} value={stopFrom[s.id] ?? today} onChange={(e) => setStopFrom({ ...stopFrom, [s.id]: e.target.value })} className={sel} /></label>
              <button disabled={busy} onClick={() => stop(s.id)} className="min-h-11 text-sm text-cedar underline">Stop from this date</button>
            </li>
          ))}
        </ul>
      )}
      <form className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" aria-label="New recurring block" onSubmit={(e) => { e.preventDefault(); void run(true); }}>
        <fieldset className="sm:col-span-2 lg:col-span-4"><legend className="text-xs text-muted">Courts</legend>
          <div className="flex flex-wrap gap-3">{courts.map((c) => (
            <label key={c.id} className="flex min-h-11 items-center gap-1 text-sm"><input type="checkbox" checked={picked.includes(c.id)}
              onChange={(e) => { reset(); setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id)); }} />{c.name}</label>))}</div>
        </fieldset>
        <label className="text-sm"><span className="block text-xs text-muted">Every</span><select className={sel} value={iso} onChange={(e) => { reset(); setIso(+e.target.value); }}>{WEEKDAYS.map((w) => <option key={w.iso} value={w.iso}>{w.label}</option>)}</select></label>
        <label className="text-sm"><span className="block text-xs text-muted">From</span><select className={sel} value={start} onChange={(e) => { reset(); setStart(+e.target.value); }}>{times.filter((t) => t < 1440).map((t) => <option key={t} value={t}>{hhmm(t)}</option>)}</select></label>
        <label className="text-sm"><span className="block text-xs text-muted">To</span><select className={sel} value={end} onChange={(e) => { reset(); setEnd(+e.target.value); }}>{times.filter((t) => t > 0).map((t) => <option key={t} value={t}>{hhmm(t)}</option>)}</select></label>
        <label className="text-sm"><span className="block text-xs text-muted">Reason</span><input value={reason} maxLength={80} onChange={(e) => { reset(); setReason(e.target.value); }} placeholder="e.g. Academy" className={`${sel} w-full`} /></label>
        <label className="text-sm"><span className="block text-xs text-muted">First week</span><input type="date" min={today} value={from} onChange={(e) => { reset(); setFrom(e.target.value); }} className={sel} /></label>
        <label className="text-sm"><span className="block text-xs text-muted">Last week</span><input type="date" min={from || today} value={until} onChange={(e) => { reset(); setUntil(e.target.value); }} className={sel} /></label>
        <div className="flex items-end"><button disabled={busy || !ready} className={`${btn} border border-turf text-turf`}>Check</button></div>
      </form>
      {check && (
        <div className="mt-3 rounded-xl bg-paper p-3 text-sm" aria-live="polite">
          {inWay.length === 0
            ? <>
                <p>{toCreate} block{toCreate === 1 ? "" : "s"} will be created{check.some((r) => r.outcome === "past") ? " (dates already over are skipped)" : ""}.</p>
                <button disabled={busy || toCreate === 0} onClick={() => run(false)} className={`${btn} mt-2 bg-turf text-white`}>Create {toCreate} block{toCreate === 1 ? "" : "s"}</button>
              </>
            : <>
                <p className="font-semibold text-cedar">{inWay.length} date{inWay.length === 1 ? " is" : "s are"} in the way, so nothing can be created yet:</p>
                <ul className="mt-1 list-disc pl-5">
                  {inWay.slice(0, 20).map((r, i) => <li key={i}>{prettyDate(r.on_date)} · {courtName.get(r.court_id) ?? "court"} · {clock(r.start_at, timezone)}: {OUTCOME_TEXT[r.outcome] ?? r.outcome}</li>)}
                </ul>
                {inWay.length > 20 && <p className="mt-1 text-muted">and {inWay.length - 20} more</p>}
                <p className="mt-1">Move or cancel those bookings, or choose other dates, then check again.</p>
              </>}
        </div>
      )}
    </section>
  );
}
