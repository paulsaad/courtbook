import { AppState, Platform } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { connectivity } from "./connectivityLive";
import { reachabilityConfig } from "./reachability";
import { focusManager, MutationCache, onlineManager, QueryCache, QueryClient } from "@tanstack/react-query";
import { classify } from "./errors";
import { recoverFromAuthFailure } from "./authRecovery";
import { isAccountClosed, noteAccountClosed } from "./accountClosedSignal";

/**
 * Retry policy for reads. Writes are never retried automatically: a booking retry must carry its
 * idempotency token and re-read the database (M2), and that is the screen's job, not a library's.
 */
export function shouldRetryRead(failureCount: number, error: unknown): boolean {
  const kind = classify(error).kind;
  if (kind === "auth" || kind === "refused") return false;
  return failureCount < 2;
}

function onFailure(error: unknown) {
  if (classify(error).kind === "auth") void recoverFromAuthFailure();
  // draft 128: the account is pending deletion or closed; the pending-deletion screen takes over (lib/deletionGate.ts)
  if (isAccountClosed(error)) {
    // loaded only here, so this module stays free of the client (tests and early start-up load it without one)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { supabase } = require("./supabase") as typeof import("./supabase");
    void supabase.auth.getSession().then(({ data }) => { const id = data.session?.user?.id; if (id) noteAccountClosed(id); }, () => {});
  }
}

export function makeQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({ onError: onFailure }),
    mutationCache: new MutationCache({ onError: onFailure }),
    defaultOptions: {
      queries: {
        retry: shouldRetryRead,
        retryDelay: (n) => Math.min(1000 * 2 ** n, 8000),
        // Availability goes stale quickly; anything older than this is refetched when the screen
        // is shown again, when the app returns to the foreground, or when the connection returns.
        staleTime: 30_000,
        refetchOnReconnect: true,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: false },
    },
  });
}

let wired = false;

/** Tell React Query when the app is in the foreground and when the phone is online. */
export function wireAppLifecycle() {
  if (wired) return;
  wired = true;

  // "Window focus" on a phone is the app coming back to the foreground.
  // 0.8.0 (plan §5): the resume grace starts on ANY change away from the background (iOS passes through "inactive",
  // and NetInfo's first reports can arrive before "active"), and again on "active"
  let lastState: string = AppState.currentState ?? "active";
  AppState.addEventListener("change", (status) => {
    if (status === "active" || (lastState === "background" && status !== "background")) connectivity.foreground();
    lastState = status;
    if (Platform.OS !== "web") focusManager.setFocused(status === "active");
  });

  // Every NetInfo report goes to lib/connectivity.ts. Queries pause while it *shows* offline and resume (and refetch)
  // when the connection returns; the reservation and cancellation safeguards read its strict signal instead.
  // iOS reachability comes only from NetInfo's probe: ask our own server, not a third party (lib/reachability.ts).
  // Configured before the first listener, so the first report already uses it.
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- read here, not at import: tests use makeQueryClient alone
  const { supabaseOrigin, supabaseAnonKey } = require("./supabase") as typeof import("./supabase");
  NetInfo.configure(reachabilityConfig(supabaseOrigin, supabaseAnonKey));
  NetInfo.addEventListener((state) => connectivity.report(state));
  onlineManager.setEventListener((setOnline) => {
    setOnline(connectivity.shownOnline());
    return connectivity.subscribeShown(setOnline);
  });
}

