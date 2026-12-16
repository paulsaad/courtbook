import { useCallback, useEffect, useState } from "react";
import * as SecureStore from "expo-secure-store";
import { welcomeKey } from "./accountKeys";

/**
 * The optional welcome (approved 4 Dec): shown once per account on this phone, after the 18+ question, only to someone
 * with no name yet. "Save and continue" and "Skip for now" both finish it; nothing is ever required here (a name is
 * asked again only at the action that needs it: join, post, chat, book). The flag is local and holds no personal data.
 */
const key = (userId: string) => welcomeKey(userId);   // database-qualified (lib/accountKeys.ts)

export function useWelcomeDone(userId: string | null) {
  const [done, setDone] = useState<boolean | null>(null);   // null: not read yet (never shown while unknown)
  useEffect(() => {
    let live = true;
    setDone(null);
    if (!userId) return;
    SecureStore.getItemAsync(key(userId)).then((v) => { if (live) setDone(v === "1"); }, () => { if (live) setDone(true); });
    return () => { live = false; };
  }, [userId]);
  const finish = useCallback(async () => {
    setDone(true);
    if (userId) { try { await SecureStore.setItemAsync(key(userId), "1"); } catch { /* shown again next launch at worst */ } }
  }, [userId]);
  return { done, finish };
}
