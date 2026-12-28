import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { bearerRpc, ownDeletion, type OwnState } from "./accountClosing";

/**
 * Paul, 28 Dec (with Main's draft 128, "deleted accounts read nothing"): an account whose deletion is pending (the
 * reversible 24 hours, `requested`) or under way (`closing` … `done`, or `held`) sees one screen only — the
 * pending-deletion screen — and the app makes no other call for it. Draft 128 refuses every other call for such an
 * account with `account_closed` (HTTP 403); the app must treat that as this state, not as an error.
 *
 * The state is read with `my_account_deletion`, which 128 allows, bound to the account's own token (ownDeletion):
 *  - at sign-in and on every return to the foreground;
 *  - whenever any call answers `account_closed` (lib/query.ts reports it here);
 *  - after "Keep my account".
 * A read that fails is UNKNOWN: it blocks nothing by itself (an offline start keeps the app usable). Only after an
 * `account_closed` answer does an unknown state show the screen (with Try again and Sign out): the server has said the
 * account is blocked, so the app does not carry on as if it were open.
 */
export type DeletionView =
  | { kind: "open" }
  | { kind: "requested"; requestedAt: string | null }
  | { kind: "closed"; status: string }
  | { kind: "unknown" };

const BLOCKED = new Set(["closing", "closed", "held", "data_removed", "done"]);

export function viewOf(state: OwnState): DeletionView {
  if (state === null) return { kind: "open" };
  if (state.status === "requested") return { kind: "requested", requestedAt: state.requested_at ?? null };
  if (state.status === "cancelled") return { kind: "open" };
  if (BLOCKED.has(state.status) || state.closed === true) return { kind: "closed", status: state.status };
  return { kind: "unknown" };   // a status this app does not know: never treated as open
}

import { isAccountClosed, noteAccountClosed, clearAccountClosed, subscribeRefused, refusedAccount } from "./accountClosedSignal";
export { isAccountClosed, noteAccountClosed, clearAccountClosed };

export const deletionKey = (userId: string) => ["account-deletion", userId] as const;
const rpc = bearerRpc((fn, a) => supabase.rpc(fn, a));

/** The signed-in account's deletion view (only mounted for a signed-in account: components/DeletionGate.tsx). */
export function useDeletionView(userId: string): { userId: string; view: DeletionView; refusedHere: boolean; refetch: () => void } {
  const qc = useQueryClient();
  const refusedId = useSyncExternalStore(subscribeRefused, refusedAccount);
  const q = useQuery({
    queryKey: deletionKey(userId),
    staleTime: 60_000,
    retry: 1,
    queryFn: async () => {
      const r = await ownDeletion(rpc, supabase.auth, userId);
      if (!r.ok) throw new Error("deletion_state_unknown");
      return viewOf(r.data);
    },
  });
  // an account_closed answer for this account: read the state again at once
  useEffect(() => {
    if (userId && refusedId === userId) void qc.invalidateQueries({ queryKey: deletionKey(userId) });
  }, [refusedId, userId, qc]);
  // back in the foreground: the 24 hours may have passed, or the account was kept on the website
  useEffect(() => {
    if (!userId) return;
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") void qc.invalidateQueries({ queryKey: deletionKey(userId) }); });
    return () => sub.remove();
  }, [userId, qc]);
  const refusedHere = refusedId === userId;
  const view: DeletionView = q.data ?? { kind: q.isError ? "unknown" : "open" };
  return { userId, view, refusedHere, refetch: () => void q.refetch() };
}

/** Whether the pending-deletion screen replaces the app. */
export function gateShows(v: { view: DeletionView; refusedHere: boolean } | null): boolean {
  if (!v) return false;
  if (v.view.kind === "requested" || v.view.kind === "closed") return true;
  return v.view.kind === "unknown" && v.refusedHere;
}
