"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isNoAnswer } from "@/lib/actionError";
import { areasPayload, parsePlayingPrefs, type PlayingArea, type PlayingPrefs } from "@/lib/places";
import type { Prefs } from "@/lib/prefs";

/**
 * Saved playing areas and the last browsing area, on the account (0088). `prefs` is null while loading, when signed
 * out, or when the database does not have 0088 yet (the screens then behave exactly as before).
 */
const missingFunction = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "PGRST202" || /could not find the function/i.test(e.message ?? ""));

export function usePlaying(signedIn: boolean) {
  const [prefs, setPrefs] = useState<PlayingPrefs | null>(null);
  const [available, setAvailable] = useState(false);
  const [reads, setReads] = useState(0);   // bumped to re-read what the account holds (after a save got no answer)
  useEffect(() => {
    if (!signedIn) return;
    let alive = true, failed = false;
    // a failed read leaves the screens as they were; a read with no answer is tried again when the browser is back
    // online (the same rule as favourites: what was shown stays, and is corrected on reconnection)
    const again = () => { if (alive && failed) setReads((n) => n + 1); };
    window.addEventListener("online", again);
    createClient().rpc("my_playing_prefs").then(({ data, error }) => {
      if (!alive) return;
      if (error) { failed = !missingFunction(error); setAvailable(failed); return; }
      setAvailable(true);
      setPrefs(parsePlayingPrefs(data));
    }, () => { failed = true; });   // the request itself threw: same as no answer
    return () => { alive = false; window.removeEventListener("online", again); };
  }, [signedIn, reads]);
  /** The answer to a save never arrived ("Failed to fetch", a timeout): it may have been saved. Re-read the account, so
   *  the screen ends showing what is really saved, and throw "no_answer" (never "failed": that would claim it wasn't). */
  const noAnswer = (error: { message?: string } | null) => {
    if (!error || !isNoAnswer(error.message)) return false;
    setReads((n) => n + 1);
    return true;
  };

  /** Replace the saved list (in order). Throws a short code on refusal, "no_answer" when the answer was lost. */
  const saveAreas = useCallback(async (areas: PlayingArea[]) => {
    let res: { data: unknown; error: { message?: string } | null };
    try { res = await createClient().rpc("set_playing_areas", { p_areas: areasPayload(areas) }); }
    catch { res = { data: null, error: { message: "Failed to fetch" } }; }
    const { data, error } = res;
    if (noAnswer(error)) throw new Error("no_answer");
    if (error) throw new Error(/^[a-z_]+$/.test(error.message ?? "") ? error.message! : "failed");
    const next = parsePlayingPrefs(data);
    setPrefs(next);
    return next;
  }, []);
  /** "Not now": hidden only once the account has recorded it (M14 review C). Throws a short code on failure, and the
   *  question stays, so a failed save is never shown as done. */
  const dismissQuestion = useCallback(async () => {
    let error: { message?: string } | null = null;
    try { ({ error } = await createClient().rpc("dismiss_areas_question")); }
    catch { error = { message: "Failed to fetch" }; }
    if (noAnswer(error)) throw new Error("no_answer");
    if (error) throw new Error(/^[a-z_]+$/.test(error.message ?? "") ? error.message : "failed");
    setPrefs((p) => (p ? { ...p, asked: true } : p));
  }, []);
  /** Remember the area being browsed; best effort (the browser keeps its own copy). */
  const rememberArea = useCallback((p: Pick<Prefs, "gov" | "district" | "town">) => {
    if (!signedIn || !available) return;
    void createClient().rpc("set_last_area", { p_governorate: p.gov, p_district: p.gov ? p.district : null, p_town: p.gov && p.district ? p.town : null });
  }, [signedIn, available]);
  return { prefs, available, saveAreas, dismissQuestion, rememberArea };
}

/** An area as the filters hold it. */
export function prefsFromArea(a: PlayingArea | null): Pick<Prefs, "gov" | "district" | "town" | "townName"> {
  if (!a) return { gov: null, district: null, town: null, townName: null };
  return { gov: a.governorate, district: a.district, town: a.district ? a.town : null, townName: a.district && a.town ? a.label ?? null : null };
}
export function areaFromPrefs(p: Pick<Prefs, "gov" | "district" | "town">): PlayingArea | null {
  return p.gov ? { governorate: p.gov, district: p.district, town: p.district ? p.town : null } : null;
}
