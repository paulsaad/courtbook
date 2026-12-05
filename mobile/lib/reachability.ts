/**
 * NetInfo's reachability probe (iPhone 11, 5 Dec; lib/connectivity.ts). On iOS it is the ONLY source of
 * `isInternetReachable`; by default it asks clients3.google.com. It now asks our own server's health address, the one
 * thing the app needs to reach. Any HTTP answer counts as reachable: a 5xx or 401 still proves the network path works
 * (a server problem is a different message, shown by the screen that hit it, never "You're offline").
 * Android keeps its native reachability (useNativeReachability), as before; this probe is used there only when the
 * system gives no answer.
 */
export function reachabilityConfig(origin: string, anonKey: string) {
  return {
    reachabilityUrl: `${origin}/auth/v1/health`,
    reachabilityMethod: "GET" as const,
    reachabilityHeaders: { apikey: anonKey },
    reachabilityTest: async (response: { status: number }) => response.status >= 100 && response.status < 600,
  };
}

/**
 * The Supabase client's fetch, reporting every HTTP answer (any status) as evidence that our server is reachable.
 * A failed request is only counted for the test-build log: one failure is never shown as "offline" (NetInfo decides that).
 */
export function observedFetch(base: typeof fetch, answered: () => void, failed: () => void = () => {}): typeof fetch {
  return (async (...args: Parameters<typeof fetch>) => {
    let res: Response;
    try { res = await base(...args); } catch (e) { try { failed(); } catch { /* log only */ } throw e; }
    try { answered(); } catch { /* evidence is best effort; the response is what matters */ }
    return res;
  }) as typeof fetch;
}
