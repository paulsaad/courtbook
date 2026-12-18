import { useCallback, useEffect, useState } from "react";
import * as SecureStore from "expo-secure-store";

/**
 * The first-launch choice (16 Dec, approved design: MatchSlot · FIND · BOOK · PLAY · Player · Club Owner): shown once on
 * this phone, before anyone has signed in on it. It only chooses which journey opens first; it grants nothing and is not
 * an account type. The flag is device-wide and holds no personal data. Someone already signed in never sees it.
 */
const KEY = "intro-choice-seen-v1";
export type IntroChoice = "player" | "coach" | "club_owner" | "sign_in";

export function useIntroSeen(signedIn: boolean | null) {
  const [seen, setSeen] = useState<boolean | null>(null);   // null: not read yet (never shown while unknown)
  useEffect(() => {
    let live = true;
    SecureStore.getItemAsync(KEY).then((v) => { if (live) setSeen(v === "1"); }, () => { if (live) setSeen(true); });
    return () => { live = false; };
  }, []);
  const finish = useCallback(async () => {
    setSeen(true);
    try { await SecureStore.setItemAsync(KEY, "1"); } catch { /* shown again next launch at worst */ }
  }, []);
  // an existing user (already signed in on this phone, e.g. after an update) is past onboarding
  useEffect(() => { if (signedIn && seen === false) void finish(); }, [signedIn, seen, finish]);
  return { seen, finish };
}
