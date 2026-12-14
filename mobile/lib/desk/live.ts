import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { isAccessRefusal } from "./access";
import { useFocusEffect } from "expo-router";
import type { DeskSource } from "./source";

/**
 * Live desk (Main's draft 0143): desk_day_version(p_club, p_from, p_to) is a fingerprint of the range's bookings,
 * holds, blocks, marks and latest money entry. Poll it every few seconds while the screen is in front and the app is
 * active; re-read the day only when it changes. The screen's own periodic re-read stays (the version is a hint).
 *
 * Rules (tested in deskLive.test.ts):
 *  - the first answer only records the version (the screen has just read the day);
 *  - a change triggers exactly one re-read, even if several polls see it before the re-read finishes;
 *  - an answer for an earlier club or range (the screen moved on while it was in flight) is ignored;
 *  - errors and "unavailable" (server without 0143) never trigger anything and never stop the polling of a later range;
 *  - "unavailable" stops polling for that range (nothing to ask).
 */
export const LIVE_POLL_MS = 3000;

export type LiveTick = { key: string; version: string | null; kind: "ok" | "error" | "unavailable" };
export function liveDecider(onChange: () => void) {
  let key: string | null = null;
  let last: string | null = null;
  return {
    /** The screen now shows this club and range; a different key starts again (the first answer only records). */
    track(k: string) { if (k !== key) { key = k; last = null; } },
    /** Feed one answer. Returns true when it triggered a re-read. */
    answer(t: LiveTick): boolean {
      if (t.key !== key || t.kind !== "ok" || t.version === null) return false;
      if (last === null) { last = t.version; return false; }
      if (t.version === last) return false;
      last = t.version;
      onChange();
      return true;
    },
  };
}

/** One shared poller per source (server or sample): screens watching the same key share one request stream. */
const pollers = new WeakMap<DeskSource, ReturnType<typeof import("./livePoller").createLivePoller>>();
function pollerFor(source: DeskSource, every: number) {
  let p = pollers.get(source);
  if (!p) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createLivePoller } = require("./livePoller") as typeof import("./livePoller");
    p = createLivePoller(async (key) => {
      const [, clubId, fromIso, toIso] = key.split("|");
      const r = await source.dayVersion(clubId, fromIso, toIso);
      if (r.kind === "error" && isAccessRefusal(r.message)) return { kind: "refused" };
      return r.kind === "ok" ? { kind: "ok", value: r.value } : r.kind === "unavailable" ? { kind: "unavailable" } : { kind: "error" };
    }, { every, active: AppState.currentState === "active" || AppState.currentState == null });
    pollers.set(source, p);
    const poller = p;
    AppState.addEventListener("change", (st) => poller.setActive(st === "active"));
  }
  return p;
}

/**
 * Poll the live version while this screen is in front. `scope` is the signed-in account (or "sample"): part of the key,
 * so after an account change no answer for the previous account reaches the screen. See livePoller.ts for the rules.
 */
export function useLiveDay(source: DeskSource, clubId: string, fromIso: string, toIso: string, onChange: () => void, every = LIVE_POLL_MS, scope = "", onRefused?: () => void) {
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const cb = useRef(onChange);
  cb.current = onChange;
  const refused = useRef(onRefused);
  refused.current = onRefused;
  useEffect(() => {
    if (!focused) return;
    return pollerFor(source, every).subscribe(`${scope}|${clubId}|${fromIso}|${toIso}`, () => cb.current(), () => refused.current?.());
  }, [source, clubId, fromIso, toIso, focused, every, scope]);
}
