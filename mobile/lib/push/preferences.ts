import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "../supabase";

/**
 * Three push preferences (Paul, P3c): Messages, Games, Bookings. Push only: in-app notices, the Bell, Messages and
 * Activity are never filtered (P3d). CONTRACT-080 §3: push_preferences() / set_push_preferences(...) → the same row.
 */
export type PushPrefs = { messages: boolean; games: boolean; bookings: boolean };
export function parsePrefs(data: unknown): PushPrefs {
  const r = (Array.isArray(data) ? data[0] : data) as Partial<PushPrefs> | null;
  if (!r || typeof r.messages !== "boolean" || typeof r.games !== "boolean" || typeof r.bookings !== "boolean") throw new Error("push_preferences: unexpected answer");
  return { messages: r.messages, games: r.games, bookings: r.bookings };
}
export const prefsKey = (me: string) => ["push-prefs", me] as const;

export function usePushPrefs(me: string | null) {
  return useQuery({
    queryKey: prefsKey(me ?? ""), enabled: !!me,
    queryFn: async () => { const { data, error } = await supabase.rpc("push_preferences"); if (error) throw error; return parsePrefs(data); },
  });
}

/** Saves all three at once (the server's answer is what is shown); only for the account that changed them. */
export function useSetPushPrefs(me: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: PushPrefs) => {
      const { data, error } = await supabase.rpc("set_push_preferences", { p_messages: p.messages, p_games: p.games, p_bookings: p.bookings });
      if (error) throw error;
      return parsePrefs(data);
    },
    onSuccess: (saved) => { if (me) qc.setQueryData(prefsKey(me), saved); },
  });
}
