import { useEffect, useState } from "react";
import { DevSettings, I18nManager, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as Updates from "expo-updates";
import { isArabic } from "./i18n";

/**
 * Screen direction (Paul, 21 Dec: an Arabic interface is required for the public launch).
 *
 * Until the Arabic release, the interface is English and always left to right. Builds 4/5 and c5 got that natively
 * (android:supportsRtl="false", plugin withLtrLayout), which also makes right-to-left impossible for any later update:
 * React Native's isRTL is applicationHasRtlSupport && (forceRTL || (allowRTL && the phone's language is RTL)).
 * From staging build 6/7 on, the manifest allows right to left again and THIS module decides, in JavaScript, so the
 * Arabic interface can arrive by an update instead of a new native build:
 *   - the wanted direction is compared with I18nManager.isRTL before anything is drawn (the splash stays up);
 *   - on a mismatch (an Arabic-language Android phone on its first start), allowRTL/forceRTL are set (stored by React
 *     Native on the phone) and the app restarts once, so the first screen is already the right way round;
 *   - a restart that did not change the direction is never repeated: the attempt is stored with its time, and a
 *     second mismatch within RETRY_MS draws the app anyway (mirrored but usable) instead of restarting in a loop.
 * iOS: the app declares an English localization only, so isRTL stays false on an Arabic iPhone; forceRTL(true) alone
 * turns it right to left when the Arabic release asks for it. Nothing native is needed on iOS for the direction.
 */
export const RETRY_MS = 60_000;
const ATTEMPT_KEY = "matchslot.direction-attempt.v1";

/** The interface language (lib/i18n) decides the direction: Arabic right to left, English left to right. */
export function wantRtl(): boolean {
  return isArabic;
}

export type DirectionState = { isRTL: boolean; want: boolean; attempt: { want: boolean; at: number } | null; now: number };
export type DirectionStep = "ok" | "restart" | "draw-anyway";

/** Pure decision: draw now, restart once to change direction, or give up on a restart that did not work. */
export function directionStep(s: DirectionState): DirectionStep {
  if (s.isRTL === s.want) return "ok";
  const recent = s.attempt !== null && s.attempt.want === s.want && s.now - s.attempt.at >= 0 && s.now - s.attempt.at < RETRY_MS;
  return recent ? "draw-anyway" : "restart";
}

export type DirectionDeps = {
  /** Only a phone app restarts for its direction: a browser build (layout checks) never does. */
  native: boolean;
  isRTL: () => boolean;
  setDirection: (rtl: boolean) => void;
  readAttempt: () => string | null;
  writeAttempt: (v: string | null) => void;
  restart: () => Promise<void>;
  now: () => number;
};

function parseAttempt(raw: string | null): DirectionState["attempt"] {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { want?: unknown; at?: unknown };
    return typeof v.want === "boolean" && typeof v.at === "number" ? { want: v.want, at: v.at } : null;
  } catch { return null; }
}

const live: DirectionDeps = {
  native: Platform.OS === "ios" || Platform.OS === "android",
  isRTL: () => I18nManager.isRTL === true,
  setDirection: (rtl) => { I18nManager.allowRTL(rtl); I18nManager.forceRTL(rtl); },
  readAttempt: () => { try { return SecureStore.getItem(ATTEMPT_KEY); } catch { return null; } },
  writeAttempt: (v) => {
    try { if (v === null) void SecureStore.deleteItemAsync(ATTEMPT_KEY).catch(() => {}); else SecureStore.setItem(ATTEMPT_KEY, v); } catch { /* best effort */ }
  },
  restart: async () => { if (__DEV__) DevSettings.reload(); else await Updates.reloadAsync(); },
  now: () => Date.now(),
};

/**
 * Called once, before the first screen. True: draw the app. False: a restart is under way (keep the splash up).
 * A failed restart draws the app rather than leaving the person on the splash.
 */
export function settleDirection(want: boolean = wantRtl(), d: DirectionDeps = live): { draw: boolean; restarting?: Promise<void> } {
  const step = directionStep({ isRTL: d.isRTL(), want, attempt: parseAttempt(d.readAttempt()), now: d.now() });
  if (step === "ok") {
    if (d.readAttempt() !== null) d.writeAttempt(null);
    return { draw: true };
  }
  if (step === "draw-anyway" || !d.native) return { draw: true };
  // the loop guard must be on the phone BEFORE any restart: if the attempt cannot be stored and read back, no restart
  const mark = JSON.stringify({ want, at: d.now() });
  d.writeAttempt(mark);
  if (d.readAttempt() !== mark) return { draw: true };
  d.setDirection(want);
  return { draw: false, restarting: d.restart() };
}

/** If the restart fails, or the app is still running RESTART_WAIT_MS after asking for it, the app is drawn anyway. */
export const RESTART_WAIT_MS = 3_000;
let settled: ReturnType<typeof settleDirection> | null = null;
export function useDirectionReady(): boolean {
  if (settled === null) settled = settleDirection();
  const [draw, setDraw] = useState(settled.draw);
  useEffect(() => {
    if (draw) return;
    let done = false;
    const give = () => { if (!done) { done = true; setDraw(true); } };
    settled?.restarting?.catch(give);
    const t = setTimeout(give, RESTART_WAIT_MS);
    return () => { done = true; clearTimeout(t); };
  }, [draw]);
  return draw;
}
