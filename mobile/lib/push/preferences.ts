import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../supabase";
import { cacheGeneration } from "../cacheGeneration";

/** PostgREST: the function does not exist on this server (PGRST202), or Postgres 42883. */
const isMissingFunction = (e: unknown) => { const c = (e as { code?: string } | null)?.code; return c === "PGRST202" || c === "42883"; };

/**
 * Three push preferences (Paul, P3c): Messages, Games, Bookings. Push only: in-app notices, the Bell, Messages and
 * Activity are never filtered (P3d). CONTRACT-080 §3: push_preferences() / set_push_preferences(...) → the same row.
 */
import { parsePrefs, type PushPrefs } from "./prefsParse";
export { parsePrefs, type PushPrefs };
export const prefsKey = (me: string) => ["push-prefs", me] as const;

export function usePushPrefs(me: string | null) {
  return useQuery({
    queryKey: prefsKey(me ?? ""), enabled: !!me,
    // s12 (0160, Main 3bb2a770): push_preferences_all() has the fourth switch, Lessons; push_preferences() keeps three.
    // A server without it (before s12) answers "missing function": the three switches then, and no Lessons row.
    queryFn: async () => {
      const all = await supabase.rpc("push_preferences_all");
      if (!all.error) return parsePrefs(all.data);
      if (!isMissingFunction(all.error)) throw all.error;
      const { data, error } = await supabase.rpc("push_preferences");
      if (error) throw error;
      return parsePrefs(data);
    },
  });
}

/**
 * Saves all three at once; the server's answer is what is shown. Overnight review §12:
 *  - saves run one after another (one queue per account), so rapid changes are applied in the order made and the
 *    last answer shown is the last change's;
 *  - an answer is applied only to the account, and the session generation, that made the change: after a switch it
 *    is dropped (the next account reads its own preferences).
 */
export function useSetPushPrefs(me: string | null) {
  const qc = useQueryClient();
  return useMutation({
    scope: { id: `push-prefs:${me ?? ""}` },
    mutationFn: async (p: PushPrefs) => {
      const owner = me, gen = cacheGeneration();
      // s12: four switches when the server reported Lessons; otherwise the three-switch call (Lessons untouched)
      const { data, error } = typeof p.lessons === "boolean"
        ? await supabase.rpc("set_push_preferences", { p_messages: p.messages, p_games: p.games, p_bookings: p.bookings, p_lessons: p.lessons })
        : await supabase.rpc("set_push_preferences", { p_messages: p.messages, p_games: p.games, p_bookings: p.bookings });
      if (error) throw error;
      return { owner, gen, saved: parsePrefs(data) };
    },
    onSuccess: (r) => { if (r.owner && r.gen === cacheGeneration()) qc.setQueryData(prefsKey(r.owner), r.saved); },
  });
}
