"use client";
import AudienceSwitch from "@/components/AudienceSwitch";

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
import { IconChevronDown, IconCoach, IconPin, IconSearch, IconUsers } from "./Icons";
import { SportIcon } from "./SportIcon";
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

  // Direction A+ (approved 13 Dec): a light header on the cool page. Phone: the compact identity (emblem 64, MatchSlot,
  // FIND • BOOK • PLAY) with the Bell and Messages buttons beside it (TabBar), then the supporting line and the search.
  // Desktop: the top bar carries the identity, so the header opens with the slogan. Then three action tiles (Book a
  // court, Find a game, Find a coach), the next booking as a ticket, games, clubs.
  const tile = "card flex min-h-[112px] flex-col items-center justify-center gap-2.5 px-2 py-4 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf lg:min-h-[132px] lg:flex-row lg:justify-start lg:gap-4 lg:px-6 lg:text-left";
  const iconTile = "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-turf-soft text-turf";
  const container = "mx-auto w-full max-w-md px-5 md:max-w-2xl lg:max-w-[1200px] lg:px-10";

  return (
    <div className="flex flex-col">
      <section data-testid="home-hero">
        <div className={`${container} grid gap-6 pb-2 pt-4 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-center lg:gap-16 lg:pb-6 lg:pt-12`}>
          <div className="flex min-w-0 flex-col gap-5 lg:gap-6">
            {/* the Bell and Messages buttons sit fixed at the top right (TabBar); below 360 px wide (large text) the lockup
                moves under them instead of beside them, so nothing overlaps */}
            <div className="min-h-[64px] pr-[112px] max-[359px]:pr-0 max-[359px]:pt-[52px] lg:hidden"><HomeLockup /></div>
            <Slogan className="hidden text-[14px] tracking-[0.22em] text-turf lg:block" />
            <AudienceSwitch current="player" />
            <div className="flex flex-col gap-1.5 lg:gap-4">
              <h1 className="text-[27px] font-semibold leading-[1.15] tracking-[-0.022em] lg:text-[52px] lg:leading-[1.05]">Your game. Your court. <br className="hidden lg:block" />Your time.</h1>
              <p className="text-[15px] text-muted lg:text-[17px]">
                <span className="lg:hidden">Courts, players and coaches across Lebanon.</span>
                <span className="hidden lg:inline">Discover courts, find players and connect with coaches across Lebanon.</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 rounded-[14px] border border-grid bg-white p-1.5 text-ink shadow-[var(--shadow-card)] lg:max-w-[640px]">
              <form role="search" onSubmit={(e) => { e.preventDefault(); window.location.href = `/courts?q=${encodeURIComponent(q.trim())}`; }} className="flex min-w-[9rem] flex-1 items-center gap-2 pl-2">
                <IconSearch size={20} className="shrink-0 text-subtle" />
                <input name="q" aria-label="Search clubs or towns" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Club or town" className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-subtle" />
                <button className="hidden h-11 rounded-[14px] bg-turf px-6 text-[15px] font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf lg:block">Search</button>
              </form>
              <AreaPicker areas={areas} value={{ gov: prefs.gov, district: prefs.district }} onChange={(a) => update({ ...prefs, gov: a.gov, district: a.district, town: null, townName: null })}
                trigger={(open, label) => (
                  <button type="button" onClick={open} aria-label={`Area: ${prefs.townName ?? label}. Change`} className="ml-auto flex h-11 max-w-full shrink-0 items-center gap-1.5 rounded-[10px] border border-grid bg-surface-2 px-3 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-turf">
                    <IconPin size={18} filled className="shrink-0 text-cedar" /><span className="truncate">{prefs.townName ?? label}</span><IconChevronDown size={16} className="shrink-0 text-turf" />
                  </button>
                )} />
            </div>
          </div>
          {next && <div className="hidden lg:block">{next}</div>}
        </div>
      </section>

      <div className={`${container} flex flex-col gap-6 py-5 lg:gap-12 lg:py-12`}>
        {notice}
        <div className="-mx-5 empty:hidden lg:mx-0"><SavedAreaChips prefs={playing.prefs} govs={areas} current={areaFromPrefs(prefs)} onPick={pickArea} /></div>

        <div className="grid grid-cols-3 gap-3 lg:gap-6" data-testid="home-actions">
          <Link href="/courts" data-testid="home-book-a-court" className={tile}>
            <span className={iconTile}><SportIcon sport="padel" size={26} /></span>
            <span className="flex min-w-0 flex-col gap-0.5"><span className="text-[15px] font-semibold leading-tight text-ink lg:text-[20px]">Book a court</span><span className="hidden text-[14px] text-muted lg:block">Free times, today and this week</span></span>
          </Link>
          <Link href="/play" className={tile} data-testid="home-find-a-game">
            <span className={iconTile}><IconUsers size={26} /></span>
            <span className="flex min-w-0 flex-col gap-0.5"><span className="text-[15px] font-semibold leading-tight text-ink lg:text-[20px]">Find a game</span><span className="hidden text-[14px] text-muted lg:block">Players wanted</span></span>
          </Link>
          <Link href="/coaches" className={tile} data-testid="home-coaches">
            <span className={iconTile}><IconCoach size={26} /></span>
            <span className="flex min-w-0 flex-col gap-0.5"><span className="text-[15px] font-semibold leading-tight text-ink lg:text-[20px]">Find a coach</span><span className="hidden text-[14px] text-muted lg:block">Lessons at your club</span></span>
          </Link>
        </div>

        {next && <div className="lg:hidden">{next}</div>}

        {playing.prefs && !playing.prefs.asked && (
          <AreasQuestion govs={areas} onSave={async (a) => { const n = await playing.saveAreas(a); if (n.areas[0]) pickArea(n.areas[0]); }} onDismiss={playing.dismissQuestion} />
        )}

        {signedIn && (
          <section className="flex flex-col gap-3 lg:gap-5">
            <div className="flex items-baseline justify-between"><h2 className="text-[18px] font-semibold lg:text-[24px]">Games that need players</h2><Link href="/play" className="text-sm font-semibold text-turf">See all<span className="hidden lg:inline"> games</span></Link></div>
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
                        <span className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.08em] text-turf"><SportIcon sport={m.sport} size={16} />{sportName(m.sport)}</span>
                        {m.i_joined ? <span className="text-[12px] font-semibold text-turf">You&apos;re in</span>
                          : <span className={`flex items-center gap-1.5 text-[12px] font-semibold ${urgent ? "text-cedar" : "text-muted"}`}>{urgent && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cedar" />}{spots === 0 ? "Full" : urgent ? "1 spot left" : `${spots} spots open`}</span>}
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
