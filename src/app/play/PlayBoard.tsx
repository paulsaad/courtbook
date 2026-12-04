"use client";
import { spotsLabel } from "@/lib/spots";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import type { Governorate, Sport } from "@/lib/geo";
import { EMPTY, readPrefs, writePrefs, type Prefs } from "@/lib/prefs";
import AreaPicker from "@/components/AreaPicker";
import type { OpenMatch } from "@/components/Discover";
import { fitLabel, rangeLabel } from "@/lib/levels";
import { playWindowEnd } from "@/lib/playWindow";
import { sportLabel } from "@/lib/labels";

const TZ = "Asia/Beirut";
const chip = (on: boolean) => `min-h-11 shrink-0 rounded-full border px-4 text-sm ${on ? "border-turf bg-turf text-white" : "border-grid bg-white"}`;

export default function PlayBoard({ areas, sports, initial, clubs }: { areas: Governorate[]; sports: Sport[]; initial: OpenMatch[]; clubs: { id: string; name: string; slug: string }[] }) {
  const [prefs, setPrefs] = useState<Prefs>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [fit, setFit] = useState<"mine" | null>(null);
  const [when, setWhen] = useState<"today" | "week" | "any">("any");
  const [rows, setRows] = useState(initial);
  const [busy, setBusy] = useState(false);
  // a failed read is said as such, never shown as "no open matches" (W1, audit B2); Try again re-runs it
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const sportName = (code: string) => sportLabel(code, sports.find((s) => s.code === code)?.name_en);

  // restore remembered filters after hydration (deferred so server and first client render match)
  useEffect(() => { const t = setTimeout(() => { setPrefs(readPrefs()); setLoaded(true); }, 0); return () => clearTimeout(t); }, []);
  useEffect(() => {
    if (!loaded) return;
    let alive = true;
    (async () => {
      setBusy(true);
      const now = new Date();
      const { data, error } = await createClient().rpc("open_matches", { p_sport: prefs.sport, p_fit: fit, p_to: playWindowEnd(when, now, TZ), p_governorate: prefs.gov, p_district: prefs.district, p_limit: 50 });
      if (!alive) return;
      if (error) { setFailed(true); setBusy(false); return; }
      setFailed(false); setRows((data ?? []) as OpenMatch[]); setBusy(false);
    })();
    return () => { alive = false; };
  }, [prefs, fit, when, loaded, attempt]);
  const update = (p: Prefs) => { setPrefs(p); writePrefs(p); };

  return (
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-3xl flex-col gap-4 p-5 pt-8 lg:py-12">
      <header className="flex items-center justify-between">
        <h1 className="text-[28px] font-bold tracking-[-0.02em] lg:text-[36px]">Find a game</h1>
        <AreaPicker areas={areas} value={{ gov: prefs.gov, district: prefs.district }} onChange={(a) => update({ ...prefs, gov: a.gov, district: a.district })} />
      </header>
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5">
        <button onClick={() => update({ ...prefs, sport: null })} aria-pressed={!prefs.sport} className={chip(!prefs.sport)}>All sports</button>
        {sports.filter((s) => s.code !== "other").map((s) => <button key={s.code} onClick={() => update({ ...prefs, sport: prefs.sport === s.code ? null : s.code })} aria-pressed={prefs.sport === s.code} className={chip(prefs.sport === s.code)}>{s.name_en}</button>)}
      </div>
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5">
        {(["today", "week", "any"] as const).map((w) => <button key={w} onClick={() => setWhen(w)} aria-pressed={when === w} className={chip(when === w)}>{w === "today" ? "Today" : w === "week" ? "This week" : "Any day"}</button>)}
        <span className="w-px shrink-0 bg-grid" aria-hidden="true" />
        <button onClick={() => setFit(fit ? null : "mine")} aria-pressed={!!fit} className={chip(!!fit)}>My level</button>
      </div>

      <section className={`flex flex-col gap-3 ${busy ? "opacity-60" : ""}`}>
        {failed ? (
          <p role="alert" className="rounded-2xl border border-danger/40 bg-red-50 p-6 text-center text-sm text-danger">
            Couldn&apos;t load the games for these filters.{" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="min-h-11 font-semibold underline">Try again</button>
          </p>
        ) : rows.length === 0 && <p className="card p-6 text-center text-sm text-muted">No open games here. Widen the area or day, or post one below.</p>}
        {!failed && rows.map((m) => {
          const spots = m.players_needed - m.joined;
          return (
            <Link key={m.match_id} href={`/matches/${m.match_id}`} className="block rounded-2xl border border-grid bg-white p-4 active:bg-paper">
              <div className="flex items-baseline justify-between">
                <span className="font-medium">{formatInTimeZone(new Date(m.start_at), TZ, "EEE d MMM · HH:mm")}</span>
                {(() => { const l = spotsLabel(spots, m.i_joined); return <span className={`flex shrink-0 items-center gap-1.5 text-[12px] font-semibold ${l.urgent ? "text-cedar" : m.i_joined ? "text-turf" : "text-muted"}`}>{l.urgent && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-signature" />}{l.text}</span>; })()}
              </div>
              <div className="mt-1 text-sm">{sportName(m.sport)} · {rangeLabel(m.level_min, m.level_max, m.level_legacy)} · {m.club_name}{m.town ? ` · ${m.town}` : ""}</div>
              {!m.i_joined && m.level_min != null && (() => { const f = fitLabel(m.my_level, m.level_min, m.level_max); return <div className={`text-xs ${f.tone === "ok" ? "text-turf" : f.tone === "warn" ? "text-sand" : "text-muted"}`}>{f.text}</div>; })()}
              <div className="text-sm text-muted">by {m.organizer_name ?? "player"}{m.join_mode === "approval" ? " · organiser approves" : ""}</div>
            </Link>
          );
        })}
      </section>

      <section className="card p-4 lg:p-6">
        <h2 className="text-[18px] font-bold">Post a game</h2>
        <p className="mt-1 text-sm text-muted">Pick the club you&apos;ll play at. You can choose who joins: anyone, or players you approve.</p>
        <ul className="mt-2 flex flex-wrap gap-2">
          {clubs.map((c) => <li key={c.id}><Link href={`/club/${c.slug}/matches`} className="chip">{c.name}</Link></li>)}
        </ul>
      </section>
    </main>
  );
}
