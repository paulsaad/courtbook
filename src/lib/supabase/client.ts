import { createBrowserClient } from "@supabase/ssr";
import { ACCOUNT_PENDING_PATH, closedAwareFetch } from "@/lib/deletion/blocked";

// Draft 128: a call refused because this account's deletion is pending or under way sends the browser to the page that
// explains it (and offers "Keep my account" while it can be kept), instead of leaving an empty or failed screen.
// Only while this browser is still that account's: a refusal can arrive after somebody else signed in here, and must not
// move them (Paul, 28 Dec). An unreadable session moves nobody; the next page load decides.
type SessionRead = () => Promise<{ data: { session: { user?: { id?: string } } | null }; error: unknown }>;
async function toPending(session: SessionRead | null, account: string | null) {
  if (!account || !session || typeof window === "undefined" || window.location.pathname === ACCOUNT_PENDING_PATH) return;
  try {
    const { data, error } = await session();
    if (error || data.session?.user?.id !== account || window.location.pathname === ACCOUNT_PENDING_PATH) return;
    window.location.assign(ACCOUNT_PENDING_PATH);
  } catch { /* unknown session */ }
}

export function createClient() {
  let session: SessionRead | null = null;
  const client = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: closedAwareFetch((...a) => fetch(...a), (account) => { void toPending(session, account); }) } }
  );
  session = () => client.auth.getSession();
  return client;
}
