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
import { IconCalendar, IconChevron, IconChevronDown, IconPin, IconRacket, IconSearch, IconUsers } from "./Icons";
import { HomeLockup, Slogan } from "./Brand";
import type { OpenMatch } from "./Discover";
import { fitLabel, rangeLabel } from "@/lib/levels";
import { sportLabel } from "@/lib/labels";

const TZ = "Asia/Beirut";

/** Home: area row (with the player's saved areas), search, three actions, your clubs, matches for you. The next-game card is
 *  rendered by the server page above this. Signed in, the area browsed last comes from the account (0088), so it is the
 *  same on every device; the first-use question "Where do you usually play?" is asked once. */
export default function HomeClient({ areas, sports, initialMatches, signedIn, next = null, notice = null }: { areas: Governorate[]; sports: Sport[]; initialMatches: OpenMatch[]; signedIn: boolean; next?: React.ReactNode; notice?: React.ReactNode }) {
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

  // Website visual design v1 (approved 4 Dec): a dark-emerald hero with the red brand rule beneath. Phone: the Home
  // header carries the identity (emblem 100, MatchSlot, FIND • BOOK • PLAY). Desktop: the top bar carries it, so the hero
  // opens with the slogan. Then Book a court (the one dominant card), Find a game and Find a coach, as in the app.
  const secondary = "card flex min-h-[72px] items-center gap-3.5 p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf lg:min-h-[100px] lg:px-6";
  const iconDot = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-turf-soft lg:h-12 lg:w-12";
  const container = "mx-auto w-full max-w-md px-5 md:max-w-2xl lg:max-w-[1200px] lg:px-10";

  return (
    <div className="flex flex-col">
      <section className="border-b-[3px] border-signature bg-night text-white" data-testid="home-hero">
        <div className={`${container} grid gap-8 pb-6 pt-[50px] lg:grid-cols-[minmax(0,1fr)_420px] lg:items-center lg:gap-16 lg:pb-[72px] lg:pt-16`}>
          <div className="flex min-w-0 flex-col gap-5 lg:gap-6">
            <div className="lg:hidden"><HomeLockup /></div>
            <Slogan className="hidden text-[16px] tracking-[0.26em] lg:block" />
            <div className="flex flex-col gap-2 lg:gap-4">
              <h1 className="text-[28px] font-bold leading-[1.12] tracking-[-0.02em] lg:text-[56px] lg:leading-[1.04]">Your game. Your court. <br className="hidden lg:block" />Your time.</h1>
              <p className="text-[15px] text-[#b9d6c7] lg:text-[17px] lg:text-white/85">
                <span className="lg:hidden">Courts, players and coaches across Lebanon.</span>
                <span className="hidden lg:inline">Discover courts, find players and connect with coaches across Lebanon.</span>
              </p>
            </div>
            <div className="flex items-center gap-1.5 rounded-2xl bg-white p-1.5 text-ink lg:max-w-[640px]">
              <AreaPicker areas={areas} value={{ gov: prefs.gov, district: prefs.district }} onChange={(a) => update({ ...prefs, gov: a.gov, district: a.district, town: null, townName: null })}
                trigger={(open, label) => (
                  <button type="button" onClick={open} aria-label={`Area: ${prefs.townName ?? label}. Change`} className="flex h-11 max-w-[50%] shrink-0 items-center gap-1.5 rounded-xl border border-[#d5ded8] bg-[#f2f6f3] px-3 text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-turf">
                    <IconPin size={18} className="shrink-0 text-signature" /><span className="truncate">{prefs.townName ?? label}</span><IconChevronDown size={16} className="shrink-0 text-turf" />
                  </button>
                )} />
              <form role="search" onSubmit={(e) => { e.preventDefault(); window.location.href = `/courts?q=${encodeURIComponent(q.trim())}`; }} className="flex min-w-0 flex-1 items-center gap-2 pl-2">
                <IconSearch size={20} className="hidden shrink-0 text-muted sm:block" />
                <input name="q" aria-label="Search clubs or towns" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Clubs or towns" className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted" />
                <button className="hidden h-11 rounded-xl bg-turf px-6 text-[15px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf lg:block">Search</button>
              </form>
            </div>
          </div>
          {next && <div className="hidden lg:block">{next}</div>}
        </div>
      </section>

      <div className={`${container} flex flex-col gap-5 py-5 lg:gap-12 lg:py-12`}>
        {notice}
        <div className="-mx-5 empty:hidden lg:mx-0"><SavedAreaChips prefs={playing.prefs} govs={areas} current={areaFromPrefs(prefs)} onPick={pickArea} /></div>

        <div className="flex flex-col gap-3 lg:grid lg:grid-cols-3 lg:gap-6" data-testid="home-actions">
          <Link href="/courts" data-testid="home-book-a-court"
            className="flex min-h-[72px] items-center gap-3.5 rounded-2xl bg-turf p-4 text-white shadow-[var(--shadow-card)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf lg:min-h-[100px] lg:rounded-[20px] lg:px-6">
            <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/10 lg:flex"><IconCalendar size={24} /></span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[20px] font-bold leading-tight">Book a court</span>
              <span className="text-[14px] text-[#cfe6d8]">Free times, today and this week</span>
            </span>
            <IconChevron size={22} className="shrink-0 lg:hidden" />
          </Link>
          <div className="grid grid-cols-2 gap-3 lg:contents">
            <Link href="/play" className={secondary} data-testid="home-find-a-game">
              <span className={`${iconDot} hidden lg:flex`}><IconUsers size={24} className="text-turf" /></span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="text-[17px] font-bold leading-tight text-ink lg:text-[20px]">Find a game</span><span className="text-[13px] text-muted lg:text-[14px]">Players wanted</span></span>
            </Link>
            <Link href="/coaches" className={secondary} data-testid="home-coaches">
              <span className={`${iconDot} hidden lg:flex`}><IconRacket size={24} className="text-turf" /></span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="text-[17px] font-bold leading-tight text-ink lg:text-[20px]">Find a coach</span><span className="text-[13px] text-muted lg:text-[14px]">Lessons at your club</span></span>
            </Link>
          </div>
        </div>

        {next && <div className="lg:hidden">{next}</div>}

        {playing.prefs && !playing.prefs.asked && (
          <AreasQuestion govs={areas} onSave={async (a) => { const n = await playing.saveAreas(a); if (n.areas[0]) pickArea(n.areas[0]); }} onDismiss={playing.dismissQuestion} />
        )}

        {signedIn && (
          <section className="flex flex-col gap-3 lg:gap-5">
            <div className="flex items-baseline justify-between"><h2 className="text-[18px] font-bold lg:text-[24px]">Games that need players</h2><Link href="/play" className="text-sm font-semibold text-turf">See all<span className="hidden lg:inline"> games</span></Link></div>
            {failed ? (
              <p role="alert" className="card p-5 text-center text-sm text-danger">
                Couldn&apos;t load open games for this area.{" "}
                <button type="button" onClick={() => setAttempt((n) => n + 1)} className="min-h-11 font-semibold underline">Try again</button>
              </p>
            ) : matches.length === 0 ? (
              <p className="card p-5 text-center text-sm text-muted">No open games in this area yet. <Link href="/play" className="font-semibold text-turf">Post a game</Link></p>
            ) : (
              <div className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-6 lg:overflow-visible lg:px-0">
                {matches.slice(0, 6).map((m) => {
                  const spots = Math.max(0, m.players_needed - m.joined);
                  const urgent = !m.i_joined && spots === 1;
                  const fit = !m.i_joined && m.level_min != null ? fitLabel(m.my_level, m.level_min, m.level_max) : null;
                  return (
                    <Link key={m.match_id} href={`/matches/${m.match_id}`} className="card flex min-w-[250px] flex-col gap-1.5 p-4 lg:min-w-0 lg:p-6">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-turf">{sportName(m.sport)}</span>
                        {m.i_joined ? <span className="text-[12px] font-semibold text-turf">You&apos;re in</span>
                          : <span className={`flex items-center gap-1.5 text-[12px] font-semibold ${urgent ? "text-cedar" : "text-muted"}`}>{urgent && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-signature" />}{spots === 0 ? "Full" : urgent ? "1 spot left" : `${spots} spots open`}</span>}
                      </div>
                      <div className="text-[17px] font-bold lg:text-[20px]">{formatInTimeZone(new Date(m.start_at), TZ, "EEE d MMM · HH:mm")}</div>
                      <div className="text-[14px] text-muted">{m.club_name}{m.town ? `, ${m.town}` : ""}</div>
                      <div className="mt-1 flex items-center justify-between gap-2 border-t border-grid pt-2.5 text-[13px] text-muted lg:mt-3 lg:pt-4 lg:text-[14px]">
                        <span>{rangeLabel(m.level_min, m.level_max, m.level_legacy)}{fit ? ` · ${fit.text}` : ""}{m.join_mode === "approval" ? " · organiser approves" : ""}</span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <FavouriteClubsRow signedIn={signedIn} />
      </div>
    </div>
  );
}
