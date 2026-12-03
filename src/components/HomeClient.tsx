"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import type { Governorate, Sport } from "@/lib/geo";
import { EMPTY, readPrefs, writePrefs, type Prefs } from "@/lib/prefs";
import AreaPicker from "./AreaPicker";
import { AreasQuestion, SavedAreaChips } from "./SavedAreas";
import FavouriteClubsRow from "./FavouriteClubsRow";
import { areaFromPrefs, prefsFromArea, usePlaying } from "@/lib/playing";
import type { PlayingArea } from "@/lib/places";
import { IconCourt, IconPin, IconRacket, IconSearch, IconUsers } from "./Icons";
import type { OpenMatch } from "./Discover";
import { fitLabel, rangeLabel } from "@/lib/levels";
import { sportLabel } from "@/lib/labels";

const TZ = "Asia/Beirut";

/** Home: area row (with the player's saved areas), search, three actions, your clubs, matches for you. The next-game card is
 *  rendered by the server page above this. Signed in, the area browsed last comes from the account (0088), so it is the
 *  same on every device; the first-use question "Where do you usually play?" is asked once. */
export default function HomeClient({ areas, sports, initialMatches, signedIn }: { areas: Governorate[]; sports: Sport[]; initialMatches: OpenMatch[]; signedIn: boolean }) {
  const [prefs, setPrefs] = useState<Prefs>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [matches, setMatches] = useState(initialMatches);
  // a failed area read is said as such, never shown as another area's games or "no open matches" (W1, audit B2)
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [q, setQ] = useState("");
  const sportName = (code: string) => sportLabel(code, sports.find((s) => s.code === code)?.name_en);
  const playing = usePlaying(signedIn);
  // the account's last area wins over this browser's, once, when it arrives (the player may have moved device)
  const [fromAccount, setFromAccount] = useState(false);
  useEffect(() => {
    if (fromAccount || !loaded || !playing.prefs) return;
    const t = setTimeout(() => {
      setFromAccount(true);
      const last = playing.prefs?.last ?? null;
      if (last) setPrefs((p) => { const n = { ...p, ...prefsFromArea(last) }; writePrefs(n); return n; });
    }, 0);
    return () => clearTimeout(t);
  }, [playing.prefs, loaded, fromAccount]);

  useEffect(() => { const t = setTimeout(() => { setPrefs(readPrefs()); setLoaded(true); }, 0); return () => clearTimeout(t); }, []);
  useEffect(() => {
    if (!loaded || !signedIn) return;
    let alive = true;
    if (!prefs.gov && !prefs.district) { Promise.resolve().then(() => { if (alive) { setFailed(false); setMatches(initialMatches); } }); return () => { alive = false; }; }
    createClient().rpc("open_matches", { p_governorate: prefs.gov, p_district: prefs.district, p_limit: 6 }).then(({ data, error }) => {
      if (!alive) return;
      if (error) { setFailed(true); return; }
      setFailed(false); setMatches((data ?? []) as OpenMatch[]);
    });
    return () => { alive = false; };
  }, [prefs, loaded, signedIn, initialMatches, attempt]);
  const update = (p: Prefs) => {
    if (p.gov !== prefs.gov || p.district !== prefs.district || p.town !== prefs.town) playing.rememberArea(p);
    setPrefs(p); writePrefs(p);
  };
  const pickArea = (a: PlayingArea | null) => update({ ...prefs, ...prefsFromArea(a) });

  const action = "flex flex-col items-center gap-2 text-[13px] font-bold text-ink";
  const circle = "flex h-[68px] w-[68px] items-center justify-center rounded-full";

  return (
    <div className="flex flex-col gap-4">
      <AreaPicker areas={areas} value={{ gov: prefs.gov, district: prefs.district }} onChange={(a) => update({ ...prefs, gov: a.gov, district: a.district, town: null, townName: null })}
        trigger={(open, label) => (
          <button onClick={open} className="flex w-full items-center justify-between rounded-full border border-grid bg-white px-4 py-2.5 text-left">
            <span className="flex min-w-0 items-center gap-2"><IconPin size={20} className="shrink-0 text-cedar" /><span className="truncate text-[15px] font-semibold"><span className="font-normal text-muted">Playing in </span>{prefs.townName ?? label}</span></span>
            <span className="shrink-0 text-sm font-semibold text-turf">Change</span>
          </button>
        )} />
      <div className="-mx-5"><SavedAreaChips prefs={playing.prefs} govs={areas} current={areaFromPrefs(prefs)} onPick={pickArea} /></div>
      {playing.prefs && !playing.prefs.asked && (
        <AreasQuestion govs={areas} onSave={async (a) => { const next = await playing.saveAreas(a); if (next.areas[0]) pickArea(next.areas[0]); }} onDismiss={playing.dismissQuestion} />
      )}

      <form onSubmit={(e) => { e.preventDefault(); window.location.href = `/courts?q=${encodeURIComponent(q.trim())}`; }} className="flex items-center gap-2.5 rounded-full border border-grid bg-white px-4 py-3">
        <IconSearch size={20} className="text-muted" />
        <input name="q" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clubs or towns" className="min-w-0 flex-1 bg-transparent text-base outline-none" />
      </form>

      <div className="grid grid-cols-3 gap-3">
        <Link href="/courts" className={action}><span className={`${circle} bg-turf-soft`}><IconCourt size={30} className="text-turf" /></span>Book a court</Link>
        <Link href="/play" className={action}><span className={`${circle} bg-cedar-soft`}><IconUsers size={30} className="text-cedar" /></span>Find a game</Link>
        <Link href="/coaches" className={action}><span className={`${circle} bg-sand-soft`}><IconRacket size={30} className="text-sand" /></span>Coaches</Link>
      </div>

      <FavouriteClubsRow signedIn={signedIn} />

      {signedIn && (
        <section className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between"><h2 className="text-xl font-bold">Matches for you</h2><Link href="/play" className="text-sm font-semibold text-turf">See all</Link></div>
          {failed ? (
            <p role="alert" className="card p-5 text-center text-sm text-danger">
              Couldn&apos;t load open matches for this area.{" "}
              <button type="button" onClick={() => setAttempt((n) => n + 1)} className="min-h-11 font-semibold underline">Try again</button>
            </p>
          ) : matches.length === 0 ? (
            <p className="card p-5 text-center text-sm text-muted">No open matches in this area yet. <Link href="/play" className="font-semibold text-turf">Post one</Link></p>
          ) : (
            <div className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1">
              {matches.slice(0, 6).map((m) => {
                const spots = Math.max(0, m.players_needed - m.joined);
                return (
                  <Link key={m.match_id} href={`/matches/${m.match_id}`} className={`card flex min-w-[230px] flex-col gap-3 p-3.5 ${spots > 0 && !m.i_joined ? "border-[#f3d4d9] bg-[#fff8f9]" : ""}`}>
                    <div><div className="text-[15px] font-bold">{sportName(m.sport)} · {rangeLabel(m.level_min, m.level_max, m.level_legacy)}</div><div className="text-[13px] text-muted">{m.club_name}{m.town ? ` · ${m.town}` : ""}</div></div>
                    <div className="flex items-center gap-1">
                      {Array.from({ length: Math.min(m.joined + 1, 4) }, (_, i) => <span key={i} className="inline-flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-turf text-xs font-bold text-white shadow-[0_0_0_1px_#e6e8e5]" aria-hidden="true">{i === 0 ? (m.organizer_name ?? "P").slice(0, 1).toUpperCase() : "·"}</span>)}
                      {Array.from({ length: Math.min(spots, 3) }, (_, i) => <span key={`s${i}`} className="inline-flex h-9 w-9 items-center justify-center rounded-full border-2 border-dashed border-cedar font-bold text-cedar" aria-hidden="true">+</span>)}
                    </div>
                    <div className="text-sm font-semibold">{formatInTimeZone(new Date(m.start_at), TZ, "EEE d MMM · HH:mm")} {m.i_joined ? <span className="text-turf">· you&apos;re in</span> : <span className="text-cedar">· {spots} spot{spots === 1 ? "" : "s"}</span>}</div>
                    {!m.i_joined && m.level_min != null && (() => { const f = fitLabel(m.my_level, m.level_min, m.level_max); return <div className={`text-xs ${f.tone === "ok" ? "text-turf" : f.tone === "warn" ? "text-sand" : "text-muted"}`}>{f.text}</div>; })()}
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
