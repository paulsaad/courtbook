import { useCallback, useEffect, useRef, useState } from "react";
import { connectivity } from "./connectivityLive";
import { supabase } from "./supabase";
import { classify } from "./errors";
import { recoverFromAuthFailure } from "./authRecovery";
import { limited } from "./reserve";
import { useMyId } from "./bookings";

export type CancelPhase = "idle" | "sending" | "uncertain" | "checking";

export const CANCEL_MESSAGES = {
  offline: "You're offline, so nothing was sent. Your booking is unchanged.",
  uncertain: "We couldn't confirm the cancellation yet. We'll check your booking as soon as you're back online.",
  checking: "Checking your booking…",
  stillActive: "Your booking is still active. It was not cancelled. You can try again.",
  /** M1: the server refused because the booking is not this account's (not_found after 0126, forbidden before) */
  notYours: "This booking isn't in your account. Nothing was cancelled.",
} as const;

/**
 * Cancelling a booking when the connection may drop. cancel_booking decides (refund, cutoff); the
 * phone only asks. If no answer comes back, the booking is re-read and the screen shows whatever
 * status the database has — never "cancelled" because we asked, never "still booked" because we
 * timed out. `read` re-reads the booking: its status, or "unreachable".
 */
export function useCancellation({ bookingId, read }: { bookingId: string; read: () => Promise<string | null | "unreachable"> }) {
  // M1, account-bound: a cancellation belongs to the account that opened the booking and confirmed. If another account
  // is signed in by the time it would be sent, nothing is sent; if it changes while the answer is on its way, the answer
  // is not applied to this screen (the new account's screen reads its own data).
  const me = useMyId();
  const meRef = useRef(me);
  meRef.current = me;
  const [phase, setPhase] = useState<CancelPhase>("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const phaseRef = useRef<CancelPhase>("idle");
  const go = (p: CancelPhase) => { phaseRef.current = p; setPhase(p); };
  const readRef = useRef(read);
  readRef.current = read;

  const check = useCallback(async () => {
    if (phaseRef.current === "checking") return;
    go("checking");
    setProblem(CANCEL_MESSAGES.checking);
    const status = await readRef.current();
    if (status === "unreachable") {
      setProblem(CANCEL_MESSAGES.uncertain);
      return go("uncertain");
    }
    setProblem(status === "confirmed" ? CANCEL_MESSAGES.stillActive : null);
    go("idle");
  }, []);

  const submit = useCallback(async (owner: string | null) => {
    if (phaseRef.current !== "idle") return;
    if (!owner || meRef.current !== owner) return;   // another account now: nothing is sent
    if (!connectivity.reachableNow()) {
      setProblem(CANCEL_MESSAGES.offline);
      return;
    }
    go("sending");
    setProblem(null);
    let error: unknown = null;
    try {
      ({ error } = await limited(supabase.rpc("cancel_booking", { p_booking: bookingId, p_club_caused: false })));
    } catch (thrown) {
      error = thrown;
    }
    if (meRef.current !== owner) { go("idle"); return; }   // the account changed while waiting: not applied here
    if (!error) {
      go("idle");
      void readRef.current();
      return;
    }
    const f = classify(error);
    if (f.kind === "refused" && f.reason === "not_confirmed") {
      // Already not active — most likely an earlier attempt of ours did go through. Show the truth.
      go("idle");
      return void check();
    }
    if (f.kind === "refused" && (f.reason === "not_found" || f.reason === "forbidden")) {
      setProblem(CANCEL_MESSAGES.notYours);   // M1: both answers mean the same to the player; nothing is retried
      return go("idle");
    }
    if (f.kind === "refused" || f.kind === "auth") {
      setProblem(f.message);
      // the session ended (nothing was cancelled): sign out on this phone and sign in over this booking, as every
      // read does; the message alone gave no way to sign in again while the phone still showed the old session
      if (f.kind === "auth") void recoverFromAuthFailure();
      return go("idle");
    }
    setProblem(CANCEL_MESSAGES.uncertain);
    go("uncertain");
    if (connectivity.reachableNow()) void check();
  }, [bookingId, check]);

  useEffect(
    () => connectivity.subscribeReachable((online) => {
      if (online && phaseRef.current === "uncertain") void check();
    }),
    [check],
  );

  return { phase, problem, submit, check };
}
