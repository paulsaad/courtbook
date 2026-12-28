import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { accountStatus, signOutIfClosed } from "./accountClosing";
import { forgetAccountOnPhone, markClosing, settleClosing } from "./forgetOnPhone";
import { onLocalSessionRemoved } from "./localSession";
import { nextCacheGeneration } from "./cacheGeneration";
import { settleAccountRecords } from "./accountRecords";

export type SessionState =
  | { status: "loading" }
  | { status: "signed-out" }
  | { status: "signed-in"; session: Session };

const SessionContext = createContext<SessionState>({ status: "loading" });

/**
 * Whose data the cache may hold. `undefined` = not known yet (cold start), `null` = nobody.
 * The cache must be emptied whenever this changes between two known values: signing out,
 * a session that expired or was revoked on the server, or a different account signing in.
 * A token refresh keeps the same user and keeps the cache.
 */
export function cacheOwnerChanged(previous: string | null | undefined, next: string | null): boolean {
  return previous !== undefined && previous !== next;
}

/**
 * One subscription to Supabase auth for the whole app; screens read it with useSession().
 *
 * "loading" is the window in which the session is read back out of SecureStore after the app was
 * killed; treating it as signed-out would bounce the person to sign-in on every cold start.
 *
 * Every auth change goes through here — explicit sign-out, expiry, revocation (Supabase emits
 * SIGNED_OUT), and a different account signing in — so this is also where the cached data of the
 * previous person is dropped. It happens in the auth callback, before the new state renders, so
 * no screen can show one person's bookings to another for even a frame.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const owner = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;

    function apply(session: Session | null) {
      if (!alive) return;
      const next = session?.user.id ?? null;
      const previous = owner.current;
      if (cacheOwnerChanged(previous, next)) { queryClient.clear(); nextCacheGeneration(); }
      owner.current = next;
      setState(session ? { status: "signed-in", session } : { status: "signed-out" });
      // M2 (0086): an account closed on another device is signed out here too (cold start or sign-in), not only when
      // its refresh fails. Only when the person changes, so a token refresh asks nothing.
      if (next && next !== previous && session) {
        // Final release gate 5: every check below asks about `next` with ITS OWN token, so an answer that arrives after a
        // switch to another account is still about `next`, and is never applied to whoever is signed in by then.
        const token = session.access_token;
        type Answer = PromiseLike<{ data: unknown; error: { message?: string } | null }>;
        const rpcAs = (fn: string, a: Record<string, unknown>): Answer => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          // Review 8 Dec (finding 3): FAIL CLOSED. If the account's own token cannot be put on the request, the request is
          // not sent at all (it could go out with another account's credentials); the check answers "unknown".
          if (!token) return Promise.resolve({ data: null, error: { message: "account_token_unavailable" } });
          const call = (supabase.rpc as any)(fn, a) as Answer & { setHeader?: (k: string, v: string) => Answer };
          if (typeof call.setHeader !== "function") {
            // review 8 Dec night: the unbound request is never awaited, resolved or then'ed (a lazy supabase-js builder
            // would execute on resolution, with whatever credentials the client holds); the check answers "unknown"
            return Promise.resolve({ data: null, error: { message: "account_token_unbound" } });
          }
          return call.setHeader("Authorization", `Bearer ${token}`);
        };
        const stillCurrent = () => owner.current === next;
        void Promise.resolve()
          .then(() => signOutIfClosed(rpcAs, (o) => supabase.auth.signOut(o), async () => { if (!(await forgetAccountOnPhone(next))) await markClosing(next); }, stillCurrent))   // a failed removal leaves a marker: retried
          .then(() => settleAccountRecords(next).catch(() => undefined))   // closed test: records qualified by database
          .then(() => settleClosing(next, () => accountStatus(rpcAs)))
          .catch(() => {});
      } else if (!next) {
        // nobody signed in (the close revoked the session, or a sign-out): an old closing marker may be settled by age
        void settleClosing(null, async () => "unknown").catch(() => {});
      }
    }

    supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => apply(session));
    // 28 Dec: a deletion's bound local removal (lib/localSession.ts) emits no auth event; read the session again
    const offRemoved = onLocalSessionRemoved(() => { void supabase.auth.getSession().then(({ data }) => { if (alive) apply(data.session); }).catch(() => {}); });

    return () => {
      alive = false;
      sub.subscription.unsubscribe();
      offRemoved();
    };
  }, [queryClient]);

  return <SessionContext.Provider value={state}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  return useContext(SessionContext);
}
