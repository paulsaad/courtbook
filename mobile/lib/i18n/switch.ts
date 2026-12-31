import * as SecureStore from "expo-secure-store";
import { LANG, LANGUAGE_KEY, type Lang } from "./index";
import { settleDirection, type DirectionDeps } from "../direction";

/**
 * Profile → Language. The choice is stored on the phone FIRST and read back; only then does the app restart (once) into
 * the new language and direction. A choice that could not be stored never restarts the app (no loop, no surprise):
 * the person is told and stays in the current language.
 */
export type SwitchDeps = {
  current: Lang;
  write: (v: Lang) => void;
  read: () => string | null;
  /** settles the direction for the new language; with a restart under way, `restarting` is set */
  settle: (rtl: boolean) => { draw: boolean; restarting?: Promise<void> };
  restart: () => Promise<void>;
};

const live: SwitchDeps = {
  current: LANG,
  write: (v) => SecureStore.setItem(LANGUAGE_KEY, v),
  read: () => { try { return SecureStore.getItem(LANGUAGE_KEY); } catch { return null; } },
  settle: (rtl) => settleDirection(rtl),
  restart: async () => { const Updates = await import("expo-updates"); await Updates.reloadAsync(); },
};

export type SwitchResult = "same" | "restarting" | "not-saved";

export async function switchLanguage(to: Lang, d: SwitchDeps = live): Promise<SwitchResult> {
  if (to === d.current) return "same";
  try { d.write(to); } catch { return "not-saved"; }
  if (d.read() !== to) return "not-saved";
  const s = d.settle(to === "ar");
  // the direction changed: settleDirection already set it and is restarting; otherwise the words still need a restart
  if (s.restarting) { await s.restarting.catch(() => {}); return "restarting"; }
  await d.restart().catch(() => {});
  return "restarting";
}
export type { DirectionDeps };
