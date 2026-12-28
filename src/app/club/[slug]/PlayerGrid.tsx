"use client";

import { SportIcon } from "@/components/SportIcon";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { clubLocalToUtc, dayBounds, hhmm, shiftDate, slotTimes, todayIn, toMin } from "@/lib/time";
import { explainBookingError } from "@/lib/report";
import { type Club, type Court } from "@/lib/types";
import { readPrefs } from "@/lib/prefs";
import { BOOKING_OFFLINE, loadQuote, newToken, priceChangedText, reserveQuoted, type BookingQuote } from "@/lib/reserve";
import { selectionKey, tokenFor } from "@/lib/selection";
import { useDialog } from "@/components/useDialog";
import { bookingDurations } from "@/lib/durations";
import { defaultLength, sportsInOrder, sportLabel } from "@/lib/labels";
import { panelText } from "@/lib/courtPrice";
import { UNREADABLE, detailsPath, missingBeforeBooking } from "@/lib/playerDetails";

export type Occ = { id?: string | null; court_id: string; start_at: string; end_at: string; status?: string; mine?: boolean; kind: "booking" | "block" };
type ClubX = Club & { booking_window_days: number; service_fee_usd: number; location_url: string | null; hold_minutes: number };
type Hold = { booking_id: string; court_name: string; start_at: string; end_at: string; hold_expires_at: string } | null;
type Preselect = { date: string; time: string; courtId: string; minutes: number | null } | null;

const chip = (on: boolean) => `chip ${on ? "chip-on" : ""}`;   // A+: the one chip style (selected: emerald tint)

export default function PlayerGrid({ signedIn, club, courts: allCourts, occ: initialOcc, occError, date: initialDate, hold, preselect, sportNames, onlineOff = false }: {
  signedIn: boolean; club: ClubX; courts: Court[]; occ: Occ[]; occError: boolean; date: string; hold: Hold; preselect: Preselect; sportNames: Record<string, string>;
  /** WS5: online payment is off for this club (page.tsx: a real club while no real provider is configured) */
  onlineOff?: boolean;
}) {
  const router = useRouter();
  const times = slotTimes(club.open_time, club.close_time, club.slot_minutes);
  const ROW_PX = club.slot_minutes <= 30 ? 34 : 52;
  const labelEvery = club.slot_minutes <= 30 ? 2 : 1;
  const today = todayIn(club.timezone);
  const [nowMs] = useState(() => Date.now());
  const days = Array.from({ length: club.booking_window_days + 1 }, (_, i) => shiftDate(today, i));

  const [date, setDate] = useState(initialDate);
  // occupancy: the server gives the first day's; other days are fetched on the client (no page reload).
  // Unknown availability (loading or failed) never shows as free: slots are not selectable until it is known.
  const [fetched, setFetched] = useState<{ date: string; occ: Occ[] | null } | null>(null);
  const [tick, setTick] = useState(0);
  const occ: Occ[] | null = date === initialDate ? (fetched?.date === initialDate ? fetched.occ : occError ? null : initialOcc) : fetched?.date === date ? fetched.occ : null;
  const known = occ !== null;
  const loading = !known && !(fetched?.date === date && fetched.occ === null);
  const failed = !known && !loading;
  // only this club's sports, alphabetically by display name (F16), "Other" last
  const sports = sportsInOrder([...new Set(allCourts.map((c) => c.sport))].map((code) => ({ code, name_en: sportNames[code] }))).map((s) => s.code);
  const [sport, setSport] = useState<string | null>(null);
  const courts = sport && sports.includes(sport) ? allCourts.filter((c) => c.sport === sport) : allCourts;

  const [pick, setPick] = useState<{ courtId: string; time: string } | null>(preselect && preselect.date === initialDate ? { courtId: preselect.courtId, time: preselect.time } : null);
  // Every length the club allows (whole grid steps from its minimum to its maximum; the app uses the same rule).
  const lengths = bookingDurations({ slotMinutes: club.slot_minutes, minMinutes: club.min_booking_minutes, maxMinutes: club.max_booking_minutes });
  const [slots, setSlots] = useState(() => {
    const want = preselect?.minutes ?? 0;
    // the preselected length if the club allows it, otherwise the nearest allowed one not above it (else the shortest)
    const pickLen = lengths.filter((m) => m <= want).pop() ?? lengths[0] ?? club.slot_minutes;
    return Math.round(pickLen / club.slot_minutes);
  });
  // a new pick starts at 1 h where the club allows it (Paul, 26 Nov; the app does the same), else at the shortest
  const startSlots = Math.round(defaultLength(lengths, club.slot_minutes) / club.slot_minutes);
  const [notice, setNotice] = useState<string | null>(null);
  const namesRef = useRef<HTMLDivElement>(null);
  // quote (0130, booking_quote): loading → ok(the authoritative quote) | error(message); Reserve needs ok and sends it back
  const [quote, setQuote] = useState<{ state: "loading" } | { state: "ok"; quote: BookingQuote } | { state: "error"; message: string }>({ state: "loading" });
  // a price that changed at Reserve (nothing was booked): shown with the new quote until the player accepts or picks again
  const [priceChange, setPriceChange] = useState<{ key: string; text: string } | null>(null);
  const [quoteTick, setQuoteTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dialogRef = useDialog<HTMLDivElement>(!!pick, () => setPick(null), { canClose: !busy, modal: false });
  const stripRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef<{ key: string; token: string } | null>(null);   // one token per selection, reused if that selection is retried
  const inFlight = useRef(false);

  // remembered sport from Home, if this club has it
  useEffect(() => {
    const t = setTimeout(() => { const p = readPrefs().sport; if (p && sports.length > 1 && sports.includes(p)) setSport(p); }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (date === initialDate && !occError && tick === 0) return;
    let alive = true;
    (async () => {
      const { dayStart, dayEnd } = dayBounds(date, club.timezone);
      const sb = createClient();
      const { data, error } = signedIn
        ? await sb.from("occupancy").select("id, court_id, start_at, end_at, status, mine, kind").eq("club_id", club.id).lt("start_at", dayEnd).gt("end_at", dayStart)
        : await sb.from("public_occupancy").select("court_id, start_at, end_at, kind").eq("club_id", club.id).lt("start_at", dayEnd).gt("end_at", dayStart);
      if (alive) setFetched({ date, occ: error ? null : ((data ?? []) as Occ[]) });
    })();
    return () => { alive = false; };
  }, [date, initialDate, occError, tick, club.id, club.timezone, signedIn]);

  useEffect(() => {
    // Centre the chosen date inside the strip only. scrollIntoView also scrolled the page, so the club name arrived
    // under the sticky site header (page 8, 14 Dec).
    const strip = stripRef.current; const el = strip?.querySelector<HTMLElement>("[data-on=true]");
    if (!strip || !el) return;
    const s = strip.getBoundingClientRect(), e = el.getBoundingClientRect();
    strip.scrollLeft += e.left + e.width / 2 - (s.left + s.width / 2);
  }, [date]);

  function slotStartMs(t: string) { return clubLocalToUtc(date, t, club.timezone).getTime(); }
  function isTaken(courtId: string, t: string) {
    const s = slotStartMs(t), e = s + club.slot_minutes * 60000;
    return (occ ?? []).some((o) => o.court_id === courtId && new Date(o.start_at).getTime() < e && new Date(o.end_at).getTime() > s);
  }
  /** WS22 (14 Dec): a slot is called "Booked" only when every overlap is a booking; a staff block (closure, maintenance,
   *  event, …) has no reason the public may see, so it is "Unavailable". No identity and no new field: `kind` is already
   *  in public_occupancy and occupancy. */
  function takenWord(courtId: string, t: string): "Booked" | "Unavailable" {
    const s = slotStartMs(t), e = s + club.slot_minutes * 60000;
    const over = (occ ?? []).filter((o) => o.court_id === courtId && new Date(o.start_at).getTime() < e && new Date(o.end_at).getTime() > s);
    return over.length > 0 && over.every((o) => o.kind === "booking") ? "Booked" : "Unavailable";
  }
  function isPast(t: string) { return slotStartMs(t) <= nowMs; }
  function myHoldAt(courtId: string, t: string) {
    const s = slotStartMs(t), e = s + club.slot_minutes * 60000;
    return (occ ?? []).find((o) => o.mine && o.status === "pending" && o.court_id === courtId && new Date(o.start_at).getTime() < e && new Date(o.end_at).getTime() > s) ?? null;
  }
  function freeRun(courtId: string, t: string) {
    const i = times.indexOf(t);
    let n = 0;
    while (i + n < times.length && !isTaken(courtId, times[i + n]) && (n + 1) * club.slot_minutes <= club.max_booking_minutes) n++;
    return n;
  }
  // shortest allowed length, in grid steps (no allowed length at all: nothing can be reserved)
  const minSlots = lengths.length ? lengths[0] / club.slot_minutes : Number.POSITIVE_INFINITY;
  const maxSlotsHere = pick ? freeRun(pick.courtId, pick.time) : 0;

  // a preselected slot (from Home, or carried through sign-in / profile setup) is re-checked once availability is known
  useEffect(() => {
    if (!preselect || !known || date !== preselect.date) return;
    const run = freeRun(preselect.courtId, preselect.time);
    const ok = !isTaken(preselect.courtId, preselect.time) && !isPast(preselect.time) && run >= minSlots;
    const t = setTimeout(() => {
      if (!ok) { setPick(null); setNotice("That slot was taken in the meantime. Pick another one."); return; }
      setSlots((n) => Math.min(n, run));
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, date]);

  useEffect(() => {
    if (!pick) return;
    let cancelled = false;
    const start = clubLocalToUtc(date, pick.time, club.timezone);
    const end = new Date(start.getTime() + slots * club.slot_minutes * 60000);
    loadQuote({ clubId: club.id, courtId: pick.courtId, start, end }).then((r) => {
      if (cancelled) return;
      setQuote(r.ok ? { state: "ok", quote: r.quote } : { state: "error", message: r.message });
    });
    return () => { cancelled = true; };
  }, [pick, slots, date, club.id, club.timezone, club.slot_minutes, quoteTick]);

  // The selection as of the latest render, so a details check that finishes later can see whether the player changed it.
  const selKey = pick ? selectionKey(pick.courtId, clubLocalToUtc(date, pick.time, club.timezone), slots * club.slot_minutes) : "";
  const latestKey = useRef(selKey);
  const changed = priceChange?.key === selKey ? priceChange.text : null;   // only for the selection it was about
  useLayoutEffect(() => { latestKey.current = selKey; }, [selKey]);   // after each commit, before anything else can run

  async function reserve() {
    // one Reserve at a time: a second tap can land before `busy` disables the button
    if (inFlight.current) return;
    if (!pick || !known || quote.state !== "ok" || slots < minSlots || slots > maxSlotsHere) return;
    // Frozen at the tap: only this exact court, start and length may be booked, whatever happens meanwhile.
    const sel = { courtId: pick.courtId, start: clubLocalToUtc(date, pick.time, club.timezone), minutes: slots * club.slot_minutes };
    const key = selectionKey(sel.courtId, sel.start, sel.minutes);
    const here = `/club/${club.slug}?at=${sel.start.toISOString()}&court=${sel.courtId}&dur=${sel.minutes}`;
    if (!signedIn) {
      // sign in, then come back with this slot selected
      router.push(`/login?next=${encodeURIComponent(here)}`);
      return;
    }
    inFlight.current = true;
    let leaving = false;
    setBusy(true); setError(null);
    try {
      // a first booking needs the player's name and contact phone (asked once); back here with this slot selected
      const missing = await missingBeforeBooking(createClient());
      // The player picked another time, court or length while the details were read: book nothing. The new
      // selection is on screen with its own Reserve (the app does the same, #70).
      if (latestKey.current !== key) return;
      if (missing === "unreadable") { setError(UNREADABLE); return; }
      if (missing === "signed_out") { leaving = true; router.push(`/login?next=${encodeURIComponent(here)}`); return; }
      if (missing.length) { leaving = true; router.push(detailsPath(here)); return; }
      const token = tokenFor(tokenRef, key, newToken);   // a retry of this selection must not take a second court
      const accepted = quote.quote;   // the quote on screen at the tap: the only price this tap may book at
      const r = await reserveQuoted({ clubId: club.id, courtId: sel.courtId, start: sel.start,
        end: new Date(sel.start.getTime() + sel.minutes * 60000), token, quote: accepted });
      // 0130: the price is not the one shown. Nothing was recorded: show the new quote; a new tap accepts it.
      if (!r.ok && "priceChanged" in r) {
        if (latestKey.current === key) { setQuote({ state: "ok", quote: r.priceChanged }); setPriceChange({ key, text: priceChangedText(accepted, r.priceChanged) }); }
        return;
      }
      // #75: offline, say so and stay; a refresh would fail too and replace the page (and the selection) with the
      // browser's offline page. Retrying this same selection reuses its token, so it is safe.
      if (!r.ok) { setError(explainBookingError(r.message, r.code, r.offline ? BOOKING_OFFLINE : undefined)); if (!r.offline) router.refresh(); return; }
      leaving = true;
      router.push(r.value.href);
    } finally {
      // leaving the page keeps Reserve off; otherwise it is free again for the selection on screen
      if (!leaving) { inFlight.current = false; setBusy(false); }
    }
  }

  const changeDate = (d: string) => { setDate(d); setPick(null); setError(null); setNotice(null); };
  const endLabel = (t: string, n: number) => { const m = toMin(t) + n * club.slot_minutes; return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
  // the app's words too (mobile/lib/courts.ts durationLabel): "30 min", "1 h", "1 h 30"; in Arabic the page translator
  // writes them as the app does, in words (ساعة، ساعة ونصف، ساعتان: lib/i18n/durations.ts, 28 Dec)
  const fmtDur = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60}`);
  const dayOf = (d: string) => clubLocalToUtc(d, "12:00", club.timezone);
  // what the panel says comes from the club's payment mode (W1: a desk club has no fee, no hold, nothing paid in the app)
  const shown = quote.state === "ok" ? quote.quote : null;
  const panel = panelText({ mode: shown?.payment_mode ?? club.payment_mode ?? null, courtUsd: shown ? shown.court_price : null, serviceFeeUsd: shown ? shown.platform_fee : club.service_fee_usd,
    holdMinutes: club.hold_minutes, cutoffHours: club.cancel_cutoff_hours, signedIn, busy, onlineOff });

  const courtHead = (c: Court, extra = "") => (
    <div key={c.id} className={`px-1 text-center ${extra}`}><div className="text-[14px] font-semibold leading-tight">{c.name}</div><div className="text-[12px] text-muted">{sportLabel(c.sport, sportNames[c.sport])}</div></div>
  );

  return (
    <>
      {/* date strip */}
      <div ref={stripRef} className="mt-4 flex gap-2 overflow-x-auto px-4 pb-2 pt-1 lg:px-0">
        {days.map((d) => {
          const on = d === date;
          return (
            <button key={d} data-on={on} aria-pressed={on} onClick={() => changeDate(d)} className="relative flex w-[48px] shrink-0 flex-col items-center gap-1 text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-turf">
              <span className="uppercase tracking-[0.04em] text-subtle">{d === today ? "Today" : formatInTimeZone(dayOf(d), club.timezone, "EEE")}</span>
              <span className={`flex h-[44px] w-[44px] items-center justify-center rounded-[12px] text-[17px] font-semibold ${on ? "bg-turf text-white shadow-[0_2px_8px_rgba(6,61,48,.25)]" : "text-ink"}`}>{formatInTimeZone(dayOf(d), club.timezone, "d")}</span>
              <span aria-hidden="true" className={`h-1 w-1 rounded-full ${d === today ? "bg-cedar" : "bg-transparent"}`} />
              <span className="sr-only">{formatInTimeZone(dayOf(d), club.timezone, "MMMM")}</span>
            </button>
          );
        })}
      </div>

      {sports.length > 1 && (
        <div className="mt-2 flex gap-2 overflow-x-auto px-4 lg:px-0">
          <button onClick={() => { setSport(null); setPick(null); }} className={chip(!sport)}>All</button>
          {sports.map((sp) => <button key={sp} onClick={() => { setSport(sp); setPick(null); }} className={chip(sport === sp)}><SportIcon sport={sp} size={16} />{sportLabel(sp, sportNames[sp])}</button>)}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 lg:px-0">
        <p className="text-[13px] text-muted">Book {fmtDur(club.min_booking_minutes)} to {fmtDur(club.max_booking_minutes)} · tap an available time{courts.length > 2 && <span className="lg:hidden"> · swipe sideways for all {courts.length} courts</span>}{loading ? " · loading…" : ""}</p>
        {/* the legend says in words what each colour means */}
        <p className="flex items-center gap-3 text-[12px] text-muted" aria-hidden="true">
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-[4px] border border-[#cfe3d8] bg-[#f3f8f5]" />Available</span>
          <span className="flex items-center gap-1.5"><span className="hatch h-3 w-3 rounded-[4px] bg-slate-soft" />Booked or unavailable</span>
          <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-[4px] bg-turf" />Your choice</span>
        </p>
      </div>
      {failed && <p className="mx-4 mt-2 flex items-center justify-between rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger lg:mx-0">Could not load availability. <button onClick={() => setTick((n) => n + 1)} className="font-medium underline">Retry</button></p>}
      {notice && <p className="mx-4 mt-2 rounded-xl bg-sand-soft px-3.5 py-2.5 text-sm lg:mx-0">{notice}</p>}

      {hold && (
        <Link href={`/pay/${hold.booking_id}`} className="mx-4 mt-2 flex items-center justify-between rounded-xl bg-turf px-4 py-3 text-sm text-white">
          <span>Slot on hold: {hold.court_name}, {hhmm(hold.start_at, club.timezone)}–{hhmm(hold.end_at, club.timezone)}</span>
          <span className="font-medium">Continue to payment ›</span>
        </Link>
      )}

      {/* phones (W3): court names stay in view while the page scrolls; they follow the grid's sideways scroll */}
      <div ref={namesRef} aria-hidden="true" data-testid="court-names" className="sticky top-0 z-[9] overflow-hidden bg-paper ps-0 pe-2 pt-2 lg:hidden">
        <div className="flex min-w-max">
          <div className="sticky start-0 z-10 w-[3.75rem] shrink-0 bg-paper lg:w-12" />
          <div className="grid flex-1 gap-x-1.5" style={{ gridTemplateColumns: `repeat(${courts.length}, minmax(6.5rem, 1fr))` }}>
            {courts.map((c) => courtHead(c, "min-h-9"))}
          </div>
        </div>
      </div>
      {/* desktop: the grid uses the width, and the booking summary sits beside it (review of 7d00dac) */}
      <div className="lg:mt-3 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6">
      {/* WS5 (11 Dec): late in the day every time is past (disabled buttons): the sideways-scrolling grid then had nothing a
          keyboard could reach (axe scrollable-region-focusable). It is a named region that takes focus itself. */}
      <div tabIndex={0} role="region" aria-label="Courts and times" className={`card mx-2 mt-2 flex-1 overflow-x-auto pb-4 ps-0 pe-2 pt-1 mb-28 lg:mx-0 lg:mb-10 lg:mt-0 lg:ps-2 lg:pt-3 ${known ? "" : "opacity-60"}`} onScroll={(e) => { if (namesRef.current) namesRef.current.scrollLeft = e.currentTarget.scrollLeft; }}>
        <div className="flex min-w-max">
          {/* time axis: pinned on the left while the courts scroll sideways */}
          <div className="sticky start-0 z-[8] w-[3.75rem] shrink-0 bg-white lg:mt-11 lg:w-14" style={{ height: times.length * ROW_PX }}>
            {times.map((t, i) => i % labelEvery === 0 && <div key={t} className="absolute end-2 -translate-y-1/2 whitespace-nowrap text-[12px] font-medium tabular-nums text-muted" style={{ top: i * ROW_PX }}>{t}</div>)}
          </div>
          <div className="grid flex-1 gap-x-1.5" style={{ gridTemplateColumns: `repeat(${courts.length}, minmax(6.5rem, 1fr))` }}>
            {courts.map((c) => courtHead(c, "h-11 max-lg:sr-only"))}
            {courts.map((c) => (
              <div key={c.id} className="relative overflow-hidden rounded-xl border border-[#e3e8e4] bg-[#f3f8f5]" style={{ height: times.length * ROW_PX }}>
                {times.map((t, i) => {
                  const taken = isTaken(c.id, t);
                  const past = isPast(t);
                  const mine = myHoldAt(c.id, t);
                  if (mine) {
                    return (
                      <button key={t} onClick={() => router.push(`/pay/${mine.id}`)} aria-label={`${c.name}, ${t}, your hold: pay`} className="absolute inset-x-0 border-t border-dashed border-turf bg-turf-soft text-xs font-medium text-turf" style={{ top: i * ROW_PX, height: ROW_PX }}>
                        {i % labelEvery === 0 ? "Your hold · pay" : ""}
                      </button>
                    );
                  }
                  const selected = pick?.courtId === c.id && toMin(t) >= toMin(pick.time) && toMin(t) < toMin(pick.time) + slots * club.slot_minutes;
                  const bookable = known && !taken && !past && freeRun(c.id, t) >= minSlots;
                  // a screen reader hears what the colour shows (axe "button-name"; the Courts sheet already names its times)
                  const state = selected ? "selected" : taken ? takenWord(c.id, t).toLowerCase() : past ? "past" : !known ? "checking" : bookable ? "free" : "too short to book";
                  return (
                    <button key={t} disabled={!bookable} aria-label={`${c.name}, ${t}, ${state}`} aria-pressed={bookable ? selected : undefined}
                      onClick={() => { setPick({ courtId: c.id, time: t }); setSlots(Math.min(startSlots, freeRun(c.id, t))); setQuote({ state: "loading" }); setPriceChange(null); setError(null); setNotice(null); }}
                      className={`absolute inset-x-0 border-t text-xs first:border-t-0 ${i % labelEvery === 0 ? "border-grid" : "border-dashed border-grid/50"} ${
                        selected ? "bg-turf font-semibold text-white" : taken ? "hatch bg-slate-soft text-muted" : past ? "bg-[#eef0ed] text-muted/60" : bookable ? "hover:bg-turf-soft active:bg-turf-soft focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-turf" : "bg-white text-muted/60"}`}
                      style={{ top: i * ROW_PX, height: ROW_PX }}>
                      {taken && i % labelEvery === 0 ? takenWord(c.id, t) : selected && t === pick?.time ? `${t}–${endLabel(t, slots)}` : ""}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {pick ? (
        <div ref={dialogRef} role="dialog" aria-modal="false" aria-label="Book this time" className="sheet-enter fixed inset-x-0 bottom-0 z-30 mx-auto max-h-[calc(100dvh-0.5rem)] max-w-lg overflow-y-auto overscroll-contain rounded-t-[22px] lg:max-h-none lg:overflow-visible bg-white px-5 pb-8 pt-3 shadow-[0_-12px_40px_rgba(0,42,25,0.16)] lg:sticky lg:inset-x-auto lg:bottom-auto lg:top-32 lg:z-0 lg:mx-0 lg:max-w-none lg:rounded-[20px] lg:px-6 lg:pb-6 lg:pt-6 lg:shadow-[var(--shadow-card)]">
          <span aria-hidden="true" className="mx-auto mb-3 block h-1 w-10 rounded-full bg-[#d5d9d6] lg:hidden" />
          {error && <p role="alert" className="mb-3 rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger">{error}</p>}
          {changed && <p role="alert" className="mb-3 rounded-xl bg-sand-soft px-3.5 py-2.5 text-sm">{changed}</p>}
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">Your booking</p>
              <h2 className="mt-1 text-[20px] font-bold tabular-nums">{pick.time}–{endLabel(pick.time, slots)} · {allCourts.find((c) => c.id === pick.courtId)?.name}</h2>
            </div>
            <button disabled={busy} onClick={() => setPick(null)} className="min-h-11 px-1 text-sm font-semibold text-muted disabled:opacity-50">Close</button>
          </div>
          <p className="text-[14px] text-muted">{date === today ? "Today" : formatInTimeZone(dayOf(date), club.timezone, "EEEE d MMMM")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {lengths.map((m) => m / club.slot_minutes).filter((n) => n <= maxSlotsHere).map((n) => (
              <button key={n} onClick={() => { setSlots(n); setQuote({ state: "loading" }); setPriceChange(null); }} aria-pressed={slots === n} className={`chip ${slots === n ? "chip-on" : ""}`}>{fmtDur(n * club.slot_minutes)}</button>
            ))}
          </div>
          {quote.state === "error" ? (
            <p className="mt-4 flex items-center justify-between rounded-xl bg-[#fdf2f2] px-3.5 py-2.5 text-sm text-danger">{quote.message}{quote.message.startsWith("Could") && <button onClick={() => { setQuote({ state: "loading" }); setPriceChange(null); setQuoteTick((n) => n + 1); }} className="font-medium underline">Retry</button>}</p>
          ) : (
            <div className="mt-4 flex items-center justify-between border-t border-grid pt-3 text-[15px]">
              <span className="text-muted">{panel.priceLine}</span>
              <span className="text-[20px] font-bold">{panel.total}</span>
            </div>
          )}
          <button disabled={busy || !!panel.blocked || quote.state !== "ok" || !known || slots < minSlots || slots > maxSlotsHere} onClick={reserve} className="btn btn-primary mt-3 disabled:opacity-50">
            {changed && !busy ? "Accept the new price and reserve" : panel.button}
          </button>
          <p className="mt-2 text-center text-[13px] text-muted">{panel.footnote}</p>
        </div>
      ) : (
        <aside className="card hidden p-6 lg:sticky lg:top-32 lg:block" aria-label="Your booking">
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">Your booking</p>
          <p className="mt-2 text-[18px] font-bold">Choose a time</p>
          <p className="mt-1 text-[14px] text-muted">Tap an available time on any court. You can then choose how long to play and see the price before you reserve.</p>
          <p className="mt-4 border-t border-grid pt-3 text-[13px] text-muted">{panelText({ mode: club.payment_mode ?? null, courtUsd: null, serviceFeeUsd: club.service_fee_usd, holdMinutes: club.hold_minutes, cutoffHours: club.cancel_cutoff_hours, signedIn, busy: false, onlineOff }).footnote}</p>
        </aside>
      )}
      </div>
    </>
  );
}
