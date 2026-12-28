import "react-native-url-polyfill/auto";
import { AppState } from "react-native";
import { ChunkedSecureStore } from "./secureStorage";
import { createClient } from "@supabase/supabase-js";
import * as Application from "expo-application";
import * as Updates from "expo-updates";
import { checkConnection, type Variant } from "./variant";
import { settleEnvironment } from "./environmentReset";
import { connectivity } from "./connectivityLive";
import { observedFetch } from "./reachability";
import { watchGateRefusals } from "./accountClosedSignal";

// These two reads must stay exactly this shape — a static dotted property of
// process.env. Expo only inlines that form at build time; destructuring, or
// process.env["..."], is not inlined and arrives undefined on the device.
const rawUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

// Fail at startup with a readable message rather than a null-pointer deep inside a screen.
if (!rawUrl || !anonKey) {
  throw new Error(
    "Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY. " +
      "Set both as EAS environment variables (or in mobile/.env for a local run)."
  );
}

/**
 * supabase-js builds every request as `<url>/rest/v1/...`, so it wants the bare
 * project origin. A value carrying the REST path produces
 * `/rest/v1/rest/v1/rpc/<fn>` and a 404 that looks like a missing function
 * rather than a wrong setting — which is exactly how it presented the first
 * time: "the function exists and the grants are right", and yet 404.
 *
 * The origin is taken and anything else is reported. The app still works with a
 * misconfigured value instead of failing opaquely, and `configNote` carries the
 * reason to the screen, because there is no console on a phone.
 */
function readUrl(value: string): { url: string; note: string | null } {
  const trimmed = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { url: trimmed, note: `EXPO_PUBLIC_SUPABASE_URL is not a URL: "${trimmed}"` };
  }
  // A bare trailing slash is harmless and common, so it is removed quietly.
  // Anything else on the end is a real misconfiguration and is reported.
  const extra = parsed.pathname.replace(/\/+$/, "") + parsed.search;
  if (extra === "") {
    return { url: parsed.origin, note: null };
  }
  return {
    url: parsed.origin,
    note:
      `EXPO_PUBLIC_SUPABASE_URL should be just ${parsed.origin} — ` +
      `it currently ends with "${extra}". Using ${parsed.origin} anyway; ` +
      `fix the value in the Expo preview environment and rebuild.`,
  };
}

const { url: configuredUrl, note } = readUrl(rawUrl);

// The staging app may only use the staging database, the live app only the live one.
const check = checkConnection(Application.applicationId, configuredUrl, Updates.channel ?? null);   // closed test: lib/variant.ts
/** Non-null when this app was given the wrong database: the app shows this and connects nowhere. */
export const connectionBlocked: string | null = check.ok ? null : check.message;
/** Which app this is (null outside a native build). */
export const appVariant: Variant | null = check.ok ? check.variant : null;
// When blocked, the client points at an address that cannot resolve, so not a single request can
// reach either database, whatever a screen does.
const url = check.ok ? configuredUrl : "https://connection-blocked.invalid";
// WS11: a token kept for another database (closed test on staging, then production on live) is removed at start.
// Different storage keys already keep it unread; this removes it. Fire and forget: the live key is never touched.
if (check.ok) void settleEnvironment(configuredUrl).catch(() => undefined);

/** Non-null when the Supabase URL was not what it should have been. Shown on screen. */
export const configNote = note;

/** The project origin (https://<ref>.supabase.co), for public storage addresses. */
export const supabaseOrigin = url;

/** The public anon key (not a secret: it ships in every app), for the few auth requests made with an explicit token. */
export const supabaseAnonKey = anonKey;

/** The project host, for error messages. Not a secret — the anon key is, and is never shown. */
export const supabaseHost = url.replace(/^https?:\/\//, "");

export const supabase = createClient(url, anonKey, {
  // every answer from our server is evidence it is reachable (lib/connectivity.ts serverAnswered; iPhone 11, 5 Dec)
  // ONE retry layer for reads: React Query's (lib/query.ts shouldRetryRead: never auth or a refusal, back-off). The
  // client library also retries every GET three times (1 s, 2 s, 4 s) by default; stacked under React Query, a dead
  // network kept a GET screen on "Loading" for 24 s and 12 requests before saying "No connection" (WS9, 8 Dec,
  // e2e/journeys/poor-network.journey.tsx). Writes were never retried by it (POST), so booking safety is unchanged.
  db: { retry: false },
  global: { fetch: observedFetch(watchGateRefusals((...a) => fetch(...a)), () => connectivity.serverAnswered(), () => connectivity.serverFailed()) },
  auth: {
    storage: ChunkedSecureStore,
    autoRefreshToken: true,
    persistSession: true,
    // There is no browser URL to read a session out of on a device.
    detectSessionInUrl: false,
    // The OAuth round trip leaves the app for a browser and comes back through
    // the matchslot:// scheme, so the code is exchanged explicitly on return.
    flowType: "pkce",
  },
});

// Supabase refreshes tokens on a timer. The timer does not run while the app is
// backgrounded, so it is stopped and restarted with the app to avoid firing a
// refresh with a stale token on resume.
AppState.addEventListener("change", (state) => {
  if (state === "active") void supabase.auth.startAutoRefresh();
  else void supabase.auth.stopAutoRefresh();
});
