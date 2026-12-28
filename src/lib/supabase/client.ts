import { createBrowserClient } from "@supabase/ssr";
import { ACCOUNT_PENDING_PATH, closedAwareFetch } from "@/lib/deletion/blocked";

// Draft 128: a call refused because this account's deletion is pending or under way sends the browser to the page that
// explains it (and offers "Keep my account" while it can be kept), instead of leaving an empty or failed screen.
const toPending = () => {
  if (typeof window !== "undefined" && window.location.pathname !== ACCOUNT_PENDING_PATH) window.location.assign(ACCOUNT_PENDING_PATH);
};

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { fetch: closedAwareFetch((...a) => fetch(...a), toPending) } }
  );
}
