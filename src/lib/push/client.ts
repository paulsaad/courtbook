import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/**
 * 0124: the push sender's database client. It authenticates as the database role push_sender (a JWT whose `role` claim
 * is push_sender, kept in the server-only variable SUPABASE_PUSH_SENDER_JWT), NOT as the service role: that role can
 * execute the sender's seven functions and nothing else (supabase/tests/push/push.sh, P-ROLE checks). Missing
 * configuration answers null: the sender then does not run. There is deliberately no fallback to the service-role key
 * (docs/notifications/PUSH-SENDER.md).
 */
export function createPushSenderClient(timeoutMs: number) {
  const jwt = process.env.SUPABASE_PUSH_SENDER_JWT;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const apikey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!jwt || !url || !apikey) return null;
  return createSupabaseClient(url, apikey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: `Bearer ${jwt}` },
      fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(timeoutMs) }),
    },
  });
}
