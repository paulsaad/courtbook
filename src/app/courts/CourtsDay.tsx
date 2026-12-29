"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import type { Governorate, Sport } from "@/lib/geo";
import { EMPTY, readPrefs, writePrefs, type Prefs } from "@/lib/prefs";
import { shiftDate } from "@/lib/time";
import AreaPicker from "@/components/AreaPicker";
import { SavedAreaChips } from "@/components/SavedAreas";
import FavouriteHeart, { FavouriteMessage } from "@/components/FavouriteHeart";
import { areaFromPrefs, prefsFromArea, usePlaying } from "@/lib/playing";
import { clubPoint, coarsen, distanceLabel, sortByDistance, type LatLng, type PlayingArea } from "@/lib/places";
import { IconChevron, IconSearch } from "@/components/Icons";
import { SportIcon } from "@/components/SportIcon";
import { ClubLogo, useClubLogos } from "@/components/ClubLogo";
import BookSheet, { type SheetClub } from "./BookSheet";
import { placeLine } from "@/app/club/[slug]/ClubHeader";
import { sportLabel } from "@/lib/labels";
import { CARD_TIMES, courtsAt, fetchClubTimes, fetchDayPage, fetchRest, fromLegacy, hasMore, mergePages, sortedTimes, type ClubDay, type CourtAt, type DayPage, type DaySlot, type Filters, type Times } from "./availability";

export type { DaySlot } from "./availability";
type Resume = { at: string; court: string; dur: number | null; club?: SheetClub | null } | null;
type Sheet = { club: SheetClub; at: string; courts: CourtAt[]; courtId: string; minutes: number | null };
const sheetClub = (c: ClubDay): SheetClub => ({ id: c.club_id, name: c.club_name, slug: c.slug, slot_minutes: c.slot_minutes, min_minutes: c.min_minutes, max_minutes: c.max_minutes,
  service_fee_usd: Number(c.service_fee_usd), hold_minutes: c.hold_minutes, cancel_cutoff_hours: c.cancel_cutoff_hours, timezone: c.timezone, is_demo: c.is_demo === true });

const TZ = "Asia/Beirut";
const reqKey = (d: string, q: string, p: Prefs) => `${d}|${q}|${p.gov ?? ""}|${p.district ?? ""}|${p.sport ?? ""}`;   // a town narrows the district's answer on the page

/**
 * Near me (website). The position is read only when the player taps "Near me" (or, when they chose it before and the
 * browser already allows it, without asking again). It is rounded to about 1 km, kept in this page's memory, and never
 * sent anywhere: distances are computed here against the clubs' public map points. Only the choice is remembered.
 */
type Near = { status: "off" | "locating" | "on" | "denied" | "unavailable"; origin: LatLng | null };
const NEAR_KEY = "cb_near";
const rememberNear = (on: boolean) => { try { if (on) localStorage.setItem(NEAR_KEY, "1"); else localStorage.removeItem(NEAR_KEY); } catch {} };
const nearChosen = () => { try { return localStorage.getItem(NEAR_KEY) === "1"; } catch { return false; } };
function locate(): Promise<LatLng | "denied" | "unavailable"> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) { resolve("unavailable"); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve(coarsen({ lat: p.coords.latitude, lng: p.coords.longitude })),
      (e) => resolve(e.code === 1 ? "denied" : "unavailable"),
      { enableHighAccuracy: false, timeout: 8_000, maximumAge: 10 * 60_000 },
    );
  });
}

export default function CourtsDay({ areas, sports, today, date: initialDate, query: initialQuery, initial, initialError, signedIn, resume, realOnline = false }: {
  areas: Governorate[]; sports: Sport[]; today: string; date: string; query: string;
  /** the server's first answer: a page of the new list, or the old call's rows (a database before 0129) */
  initial: DayPage | DaySlot[]; initialError: boolean; signedIn: boolean; resume: Resume;
  /** WS5: a real club can take money online on this deployment (a real provider configured); false today */
  realOnline?: boolean;
}) {
  // remembered sport/area are read synchronously on the client so the chips never flash back to the default
  const [prefs, setPrefs] = useState<Prefs>(() => (typeof window === "undefined" ? EMPTY : readPrefs()));
  const [loaded, setLoaded] = useState(false);
  const [date, setDate] = useState(initialDate);
  const [query, setQuery] = useState(initialQuery);
  const [typed, setTyped] = useState(initialQuery);
  // results are tagged with the request they answer; anything else is "loading" and never tappable
  const [result, setResult] = useState<{ key: string; page: DayPage | null }>({ key: reqKey(initialDate, initialQuery, EMPTY),
    page: initialError ? null : Array.isArray(initial) ? fromLegacy(initial) : initial });
  // a club's full times for the shown day, read on a tap (club_slots) or carried by the old call; keyed by request
  const [clubTimes, setClubTimes] = useState<{ key: string; times: Record<string, Times> }>({ key: "", times: {} });
  const [more, setMore] = useState<"idle" | "loading" | "failed">("idle");
  const [tapping, setTapping] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});
  const stripRef = useRef<HTMLDivElement>(null);
  const sportName = (code: string) => sportLabel(code, sports.find((s) => s.code === code)?.name_en);
  const playing = usePlaying(signedIn);
  const [fromAccount, setFromAccount] = useState(false);
  const [near, setNear] = useState<Near>({ status: "off", origin: null });
  // M14 review B (same rule as the app): while Near me is on, the area being browsed never narrows the list; it is
  // kept and comes back when Near me is turned off. Choosing an area turns Near me off, and a location answer that
  // arrives after that (or after Near me was turned off) is dropped.
  const nearSeq = useRef(0);
  const nearOn = near.status === "on";
  const view: Prefs = nearOn ? { ...prefs, gov: null, district: null, town: null, townName: null } : prefs;
  const [points, setPoints] = useState<Map<string, LatLng> | null>(null);
  // the club points could not be read: the list is then not sorted, and must not say "Nearest first"
  const [pointsFailed, setPointsFailed] = useState(false);
  const days = Array.from({ length: 15 }, (_, i) => shiftDate(today, i));
  const dayOf = (d: string) => new Date(`${d}T12:00:00+02:00`);

  const key = reqKey(date, query, view);
  const filters: Filters = { date, sport: view.sport, gov: view.gov, district: view.district, query };
  const page: DayPage | null | undefined = result.key === key ? result.page : undefined;   // undefined = loading, null = failed
  const loading = page === undefined;
  const timesOf = (clubId: string): Times | null => (clubTimes.key === key ? clubTimes.times[clubId] : undefined) ?? page?.slots?.[clubId] ?? null;

  useEffect(() => { const t = setTimeout(() => { setPrefs(readPrefs()); setLoaded(true); }, 0); return () => clearTimeout(t); }, []);
  // the account's last area wins over this browser's, once (0088: the player may come from another device)
  useEffect(() => {
    if (fromAccount || !loaded || !playing.prefs) return;
    const t = setTimeout(() => {
      setFromAccount(true);
      const last = playing.prefs?.last ?? null;
      if (last && !query) setPrefs((p) => { const n = { ...p, ...prefsFromArea(last) }; writePrefs(n); return n; });
    }, 0);
    return () => clearTimeout(t);
  }, [playing.prefs, loaded, fromAccount, query]);
  // "Near me" chosen before: resume only if the browser already allows it (never a prompt on load)
  useEffect(() => {
    if (!loaded || !nearChosen() || typeof navigator === "undefined" || !navigator.permissions) return;
    let alive = true;
    const mine = ++nearSeq.current;
    navigator.permissions.query({ name: "geolocation" as PermissionName }).then((st) => {
      if (!alive || st.state !== "granted" || mine !== nearSeq.current) return;
      setNear({ status: "locating", origin: null });
      locate().then((r) => { if (alive && mine === nearSeq.current) setNear(typeof r === "string" ? { status: r, origin: null } : { status: "on", origin: r }); });
    }).catch(() => {});
    return () => { alive = false; };
  }, [loaded]);
  // the clubs' public map points, once, when Near me is on
  useEffect(() => {
    if (near.status !== "on" || points || pointsFailed) return;
    let alive = true;
    createClient().from("clubs").select("id, lat, lng").eq("active", true).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data) { setPointsFailed(true); return; }
      const m = new Map<string, LatLng>();
      for (const r of (data ?? []) as { id: string; lat: unknown; lng: unknown }[]) { const p = clubPoint(r.lat, r.lng); if (p) m.set(r.id, p); }
      setPoints(m);
    });
    return () => { alive = false; };
  }, [near.status, points, pointsFailed]);
  useEffect(() => { stripRef.current?.querySelector<HTMLElement>("[data-on=true]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [date]);
  // keep the address bar honest without a navigation (refresh lands on the same day)
  useEffect(() => {
    if (!loaded) return;
    const u = new URL(window.location.href);
    u.searchParams.set("date", date); if (query) u.searchParams.set("q", query); else u.searchParams.delete("q");
    u.searchParams.delete("at"); u.searchParams.delete("court"); u.searchParams.delete("dur");
    window.history.replaceState(null, "", u.toString());
  }, [date, query, loaded]);

  // fetch whenever the request changes (or Retry); the answer is stored under its own key
  useEffect(() => {
    if (!loaded) return;
    if (result.key === key && retry === 0) return;
    let alive = true;
    (async () => {
      setBusy(true);
      const p = await fetchDayPage(createClient(), filters);
      if (!alive) return;
      setBusy(false); setMore("idle");
      setResult({ key, page: p });
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, loaded, retry]);
  // Near me sorts and a saved town filters the WHOLE list: read the remaining pages (at most MAX_PAGES) for them
  const needAll = (near.status === "on" && !!near.origin) || !!view.townName;
  useEffect(() => {
    if (!needAll || !page || !hasMore(page) || page.slots || more === "loading") return;
    let alive = true;
    const t = setTimeout(async () => {
      setMore("loading");
      const r = await fetchRest(createClient(), filters, page, Math.ceil(page.clubs.length / 50));
      if (!alive) return;
      if (!r) { setMore("failed"); return; }
      setResult((cur) => (cur.key === key ? { key, page: r.page } : cur));
      setMore("idle");
    }, 0);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needAll, page, key]);
  const loadMore = async () => {
    if (!page || more === "loading") return;
    setMore("loading");
    const next = await fetchDayPage(createClient(), filters, page);
    if (!next) { setMore("failed"); return; }
    setResult((cur) => (cur.key === key && cur.page ? { key, page: mergePages(cur.page, next) } : cur));
    setMore("idle");
  };
  /** A club's full times for this day: carried, or read now (club_slots). */
  const loadTimes = async (clubId: string): Promise<Times | null> => {
    const known = timesOf(clubId);
    if (known) return known;
    const t = await fetchClubTimes(createClient(), clubId, date, view.sport);
    if (t) setClubTimes((cur) => ({ key, times: { ...(cur.key === key ? cur.times : {}), [clubId]: t } }));
    return t;
  };
  /** A time tapped: the courts free then, read fresh unless the list carries them; a time just taken says so. */
  const openAt = async (c: ClubDay, at: string) => {
    if (tapping) return;
    setTapping(`${c.club_id}|${at}`);
    const fresh = page?.slots?.[c.club_id] ?? (clubTimes.key === key ? clubTimes.times[c.club_id] : undefined) ?? await fetchClubTimes(createClient(), c.club_id, date, view.sport);
    setTapping(null);
    if (!fresh) { setNotice("Could not check that time. Try again."); return; }
    if (!page?.slots?.[c.club_id]) setClubTimes((cur) => ({ key, times: { ...(cur.key === key ? cur.times : {}), [c.club_id]: fresh } }));
    const courts = courtsAt(fresh, at);
    if (!courts.length) { setNotice(`That time at ${c.club_name} was just taken. Its times are updated.`); return; }
    setSheet({ club: sheetClub(c), at, courts, courtId: courts[0].id, minutes: null });
  };
  // any change of day / area / sport / search closes an open booking panel
  useEffect(() => { const t = setTimeout(() => setSheet(null), 0); return () => clearTimeout(t); }, [key]);

  const update = (p: Prefs) => {
    if (p.gov !== prefs.gov || p.district !== prefs.district || p.town !== prefs.town) {
      playing.rememberArea(p);
      if (near.status !== "off") { nearSeq.current++; setNear({ status: "off", origin: null }); rememberNear(false); }   // an area replaces Near me
    }
    setPrefs(p); writePrefs(p);
  };
  const pickArea = (a: PlayingArea | null) => update({ ...prefs, ...prefsFromArea(a) });
  const startNear = async () => {
    if (near.status === "on") { nearSeq.current++; setNear({ status: "off", origin: null }); rememberNear(false); return; }
    const mine = ++nearSeq.current;
    setNear({ status: "locating", origin: null });
    const r = await locate();
    if (mine !== nearSeq.current) return;   // an area was chosen meanwhile: stay off
    if (typeof r === "string") { setNear({ status: r, origin: null }); rememberNear(false); return; }
    rememberNear(true);
    setNear({ status: "on", origin: r });   // the area is kept (not cleared, not sent to the account); `view` ignores it
  };

  // the clubs of the loaded pages (a saved town narrows its district's answer by name), nearest first when asked
  const clubs = useMemo(() => {
    const list = (page?.clubs ?? []).filter((c) => !view.townName || c.town === view.townName);
    if (near.status !== "on" || !near.origin || !points) return list.map((c) => ({ ...c, km: null as number | null }));
    return sortByDistance(list.map((c) => ({ ...c, id: c.club_id })), points, near.origin).map(({ item, km }) => ({ ...item, km }));
  }, [page, view.townName, near, points]);
  const sportsPresent = useMemo(() => new Set((page?.clubs ?? []).flatMap((c) => c.sports)), [page]);
  const logos = useClubLogos(clubs.map((c) => c.club_id));
  const chips = sports.filter((s) => sportsPresent.has(s.code) || s.code === prefs.sport || (prefs.sport === null && sportsPresent.size === 0));

  // coming back from sign-in: reopen the panel on the slot the player had chosen — once, when the first answer arrives
  const [resumed, setResumed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!resume || resumed || page === undefined) return;
    const t = setTimeout(async () => {
      setResumed(true);
      const c = page?.clubs.find((x) => x.club_id === resume.club?.id || Object.values(page?.slots?.[x.club_id] ?? {}).flat().some((k) => k.id === resume.court));
      const club = c ? sheetClub(c) : resume.club ?? null;
      if (page === null || !club) { setNotice(page === null ? "Could not check that slot. Pick a time below." : "That slot is no longer free. Pick another time."); return; }
      const times = await loadTimes(club.id);
      if (!times) { setNotice("Could not check that slot. Pick a time below."); return; }
      const at = sortedTimes(times).find((x) => Date.parse(x) === Date.parse(resume.at));
      const courts = at ? times[at] : [];
      if (at && courts.some((k) => k.id === resume.court)) setSheet({ club, at, courts, courtId: resume.court, minutes: resume.dur });
      else setNotice("That slot is no longer free. Pick another time.");
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, resumed]);

  const chip = (on: boolean) => `chip ${on ? "chip-on" : ""}`;
  // how many clubs the list has: the server's total, unless a saved town narrows it here
  const listed = view.townName || !page ? clubs.length : Math.max(page.total, clubs.length);

  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-3xl flex-col lg:pt-6">
      {/* Website visual design v1: title and area; the full booking window stays in the day strip */}
      <div className="flex items-center justify-between gap-3 px-5 pt-8">
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] lg:text-[36px]">Courts</h1>
        <AreaPicker areas={areas} value={{ gov: view.gov, district: view.district }} onChange={(a) => update({ ...prefs, gov: a.gov, district: a.district, town: null, townName: null })} />
      </div>
      <div className="px-5 pt-3 text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{formatInTimeZone(dayOf(date), TZ, "MMMM yyyy")} · book up to {days.length - 1} days ahead</div>
      <div className="flex items-center gap-2 overflow-x-auto px-5 pt-1">
        <button type="button" onClick={startNear} aria-pressed={near.status === "on"} disabled={near.status === "locating"} className={`chip shrink-0 ${near.status === "on" ? "chip-on" : ""}`}>
          {near.status === "locating" ? "Finding you…" : "Near me"}
        </button>
        {view.townName && <span className="shrink-0 text-[13px] text-muted">Town: {view.townName}</span>}
      </div>
      {(near.status === "denied" || near.status === "unavailable") && (
        <p className="mx-5 mt-2 rounded-xl bg-sand-soft px-3 py-2 text-sm">
          {near.status === "denied" ? "Location is off for MatchSlot in this browser. Choose an area instead, or allow location and tap Near me again." : "Couldn't find your location. Choose an area instead."}
        </p>
      )}
      <div className="pt-2"><SavedAreaChips prefs={playing.prefs} govs={areas} current={areaFromPrefs(prefs)} none={nearOn} onPick={pickArea} /></div>
      <FavouriteMessage signedIn={signedIn} />
      <div ref={stripRef} className="flex gap-2 overflow-x-auto px-5 pb-3 pt-2">
        {days.map((d) => {
          const on = d === date;
          return (
            <button key={d} data-on={on} aria-pressed={on} onClick={() => setDate(d)} className="flex w-[48px] shrink-0 flex-col items-center gap-1 text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-turf">
              <span className="uppercase tracking-[0.04em] text-subtle">{d === today ? "Today" : formatInTimeZone(dayOf(d), TZ, "EEE")}</span>
              <span className={`flex h-[44px] w-[44px] items-center justify-center rounded-[12px] text-[17px] font-semibold ${on ? "bg-turf text-white shadow-[0_2px_8px_rgba(6,61,48,.25)]" : "text-ink"}`}>{formatInTimeZone(dayOf(d), TZ, "d")}</span>
              <span aria-hidden="true" className={`h-1 w-1 rounded-full ${d === today ? "bg-cedar" : "bg-transparent"}`} />
            </button>
          );
        })}
      </div>
      <div className="flex gap-2 overflow-x-auto border-t border-grid px-5 py-3">
        <button onClick={() => update({ ...prefs, sport: null })} className={chip(!prefs.sport)}>All sports</button>
        {chips.map((s) => <button key={s.code} onClick={() => update({ ...prefs, sport: prefs.sport === s.code ? null : s.code })} className={chip(prefs.sport === s.code)}><SportIcon sport={s.code} size={16} />{s.name_en}</button>)}
      </div>
      <div className="flex items-baseline justify-between px-5 pt-1">
        <div className="text-lg font-bold">{date === today ? "Today" : formatInTimeZone(dayOf(date), TZ, "EEEE, d MMMM")}</div>
        <div className="text-[13px] text-muted">{loading ? "loading…" : `${prefs.sport ? `${sportName(prefs.sport)} · ` : ""}${listed} club${listed === 1 ? "" : "s"}`}</div>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); setQuery(typed.trim()); }} className="mx-5 mt-2 flex items-center gap-2 rounded-[14px] border border-grid bg-white px-4 py-2 text-sm shadow-[var(--shadow-card)]">
        <IconSearch size={18} className="text-muted" />
        <input value={typed} onChange={(e) => setTyped(e.target.value)} enterKeyHint="search" placeholder="Club or town" className="min-w-0 flex-1 bg-transparent text-base outline-none" />
        {typed && <button type="button" onClick={() => { setTyped(""); setQuery(""); }} aria-label="Clear" className="px-1 text-muted">✕</button>}
      </form>
      {query && <div className="px-5 pt-2 text-[13px] text-muted">Showing clubs matching “{query}”</div>}
      {near.status === "on" && points && <div className="px-5 pt-2 text-[13px] text-muted">Nearest first. Distances are straight-line, not by road.</div>}
      {near.status === "on" && pointsFailed && (
        <p className="mx-5 mt-2 flex items-center justify-between gap-2 rounded-xl bg-sand-soft px-3 py-2 text-sm">
          Couldn&apos;t load club locations, so the list isn&apos;t sorted by distance.
          <button type="button" onClick={() => setPointsFailed(false)} className="shrink-0 font-semibold underline">Try again</button>
        </p>
      )}
      {notice && <p className="mx-5 mt-3 flex items-center justify-between rounded-xl bg-sand-soft px-3 py-2 text-sm">{notice}<button onClick={() => setNotice(null)} aria-label="Dismiss" className="px-1 text-muted">✕</button></p>}

      <div className={`flex flex-col gap-3.5 px-5 pb-28 pt-3.5 ${busy || loading ? "opacity-60" : ""}`}>
        {page === null && <p className="flex items-center justify-between rounded-xl bg-red-50 px-3 py-2 text-sm text-danger">Could not load availability. <button onClick={() => setRetry((n) => n + 1)} className="font-semibold underline">Retry</button></p>}
        {loading && <p className="py-6 text-center text-sm text-muted">Loading availability…</p>}
        {page && clubs.length === 0 && <p className="card p-6 text-center text-sm text-muted">No available courts for this day{prefs.sport ? ` in ${sportName(prefs.sport)}` : ""}. Try another day, sport or area.</p>}
        {clubs.map((c) => {
          const full = timesOf(c.club_id);
          const times = full ? sortedTimes(full) : c.first_starts;
          const all = showAll[c.club_id] && !!full;
          const shown = all ? times : times.slice(0, CARD_TIMES);
          const hidden = (full ? times.length : c.start_times) - CARD_TIMES;
          return (
            <article key={c.club_id} className="card overflow-hidden">
              <div className="flex items-center pe-2">
              <Link href={`/club/${c.slug}?date=${date}`} className="flex min-w-0 flex-1 items-center gap-3 p-4">
                <ClubLogo name={c.club_name} url={logos[c.club_id]} size={48} />
                <div className="min-w-0 flex-1">
                  <div className="text-[17px] font-semibold leading-tight">{c.club_name}</div>
                  {/* Courts is its own list of clubs; the label has to reach it too, in words,
                      the same as Home and the club page. */}
                  {c.is_demo && (
                    <span className="mt-1 inline-block rounded-[7px] bg-sand-soft px-2 py-0.5 text-[12px] font-semibold text-sand-deep">Fictional demo club</span>
                  )}
                  <div className="text-sm text-muted">{c.km != null && <span aria-label={distanceLabel(c.km).a11y}>{distanceLabel(c.km).text} · </span>}{placeLine(c.town, c.district)}{c.price_from != null ? ` · from $${Number(c.price_from).toFixed(0)}/h` : ""}{!prefs.sport && c.sports.length > 1 && <>{" · "}{c.sports.map((s, i) => <span key={s}>{i > 0 ? ", " : ""}{sportName(s)}</span>)}</>}</div>
                </div>
                <IconChevron size={18} className="text-subtle" />
              </Link>
              <FavouriteHeart clubId={c.club_id} clubName={c.club_name} slug={c.slug} signedIn={signedIn} />
              </div>
              <div className="flex flex-wrap gap-2 border-t border-grid bg-surface-2 px-4 py-3.5">
                {times.length === 0 && <p className="text-sm text-muted">No free times this day.</p>}
                {shown.map((at) => (
                  <button key={at} disabled={loading || tapping !== null} aria-busy={tapping === `${c.club_id}|${at}`} onClick={() => openAt(c, at)} className="min-h-11 min-w-[72px] rounded-[12px] border border-turf-soft-2 bg-white px-3 py-3 text-[15px] font-semibold text-turf-ink disabled:opacity-50">{formatInTimeZone(new Date(at), c.timezone, "HH:mm")}</button>
                ))}
                {hidden > 0 && (
                  <button onClick={async () => { if (!all && !full && !(await loadTimes(c.club_id))) { setNotice("Could not load the other times. Try again."); return; } setShowAll({ ...showAll, [c.club_id]: !all }); }}
                    className="min-h-11 self-center px-2 text-sm font-semibold text-turf">{all ? "Show fewer" : `${hidden} more time${hidden === 1 ? "" : "s"}`}</button>
                )}
              </div>
            </article>
          );
        })}
        {page && !page.slots && hasMore(page) && !needAll && (
          <button type="button" onClick={loadMore} disabled={more === "loading"} className="btn-secondary min-h-11 self-center px-5 text-sm font-semibold">
            {more === "loading" ? "Loading…" : `Show more clubs (${page.clubs.length} of ${page.total})`}
          </button>
        )}
        {more === "loading" && needAll && <p className="text-center text-sm text-muted">Loading every club…</p>}
        {more === "failed" && <p className="flex items-center justify-between rounded-xl bg-red-50 px-3 py-2 text-sm text-danger">Could not load more clubs. <button onClick={() => (needAll ? setMore("idle") : loadMore())} className="font-semibold underline">Retry</button></p>}
      </div>

      {sheet && !loading && <BookSheet club={sheet.club} date={date} at={sheet.at} courts={sheet.courts} initialCourtId={sheet.courtId} initialMinutes={sheet.minutes} signedIn={signedIn} onlineOff={!sheet.club.is_demo && !realOnline} onClose={() => setSheet(null)} />}
    </main>
  );
}
