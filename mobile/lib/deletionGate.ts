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
 *  - whenever any call answers `account_closed` (lib/accountClosedSignal.ts watchGateRefusals reports it here);
 *    held data read before that refusal is then not believed (effectiveView);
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

import { isAccountClosed, noteAccountClosed, clearAccountClosed, subscribeRefused, refusalFor, readSeq } from "./accountClosedSignal";
export { isAccountClosed, noteAccountClosed, clearAccountClosed, readSeq };
/** What the state query holds: the view, and the refusal number when its read started (readSeq). */
export type DeletionRead = { view: DeletionView; seq: number };

export const deletionKey = (userId: string) => ["account-deletion", userId] as const;
const rpc = bearerRpc((fn, a) => supabase.rpc(fn, a));

/** The signed-in account's deletion view (only mounted for a signed-in account: components/DeletionGate.tsx). */
export function useDeletionView(userId: string): { userId: string; view: DeletionView; refusedHere: boolean; checking: boolean; refetch: () => void } {
  const qc = useQueryClient();
  const refusal = useSyncExternalStore(subscribeRefused, () => refusalFor(userId));
  const q = useQuery({
    queryKey: deletionKey(userId),
    staleTime: 60_000,
    retry: 1,
    queryFn: async (): Promise<DeletionRead> => {
      const started = readSeq();                 // taken BEFORE the read: a refusal during it is newer than its answer
      const r = await ownDeletion(rpc, supabase.auth, userId);
      if (!r.ok) throw new Error("deletion_state_unknown");
      return { view: viewOf(r.data), seq: started };
    },
  });
  const refusedHere = !!refusal;
  // an account_closed answer for this account: read the state again at once
  useEffect(() => {
    if (refusedHere) void qc.invalidateQueries({ queryKey: deletionKey(userId) });
  }, [refusal, refusedHere, userId, qc]);
  // back in the foreground: the 24 hours may have passed, or the account was kept on the website
  useEffect(() => {
    if (!userId) return;
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") void qc.invalidateQueries({ queryKey: deletionKey(userId) }); });
    return () => sub.remove();
  }, [userId, qc]);
  const view = effectiveView(q.data, q.isError, refusedHere ? refusal : null);
  // Main (minor): while the read after a refusal is in flight the state is being checked, not "couldn't be checked"
  const checking = view.kind === "unknown" && q.isFetching;
  return { userId, view, refusedHere, checking, refetch: () => void q.refetch() };
}

/**
 * Paul, 28 Dec: the view the gate decides on. An `account_closed` refusal OVERRIDES held data at once: data read before
 * the refusal (seq < refusal's) counts for nothing — the state is unknown (the screen shows, with Try again) until a
 * read that started after the refusal answers, whether the next read fails or never comes. Exported for tests.
 */
export function effectiveView(data: DeletionRead | undefined, isError: boolean, refusal: { seq: number } | null): DeletionView {
  if (data && (!refusal || data.seq >= refusal.seq)) return data.view;
  if (data && refusal && data.view.kind !== "open") return data.view;   // already blocked: keep what it says (Keep, the closed text)
  if (refusal) return { kind: "unknown" };
  return data?.view ?? { kind: isError ? "unknown" : "open" };
}

/** Whether the pending-deletion screen replaces the app. */
export function gateShows(v: { view: DeletionView; refusedHere: boolean } | null): boolean {
  if (!v) return false;
  if (v.view.kind === "requested" || v.view.kind === "closed") return true;
  return v.view.kind === "unknown" && v.refusedHere;
}
