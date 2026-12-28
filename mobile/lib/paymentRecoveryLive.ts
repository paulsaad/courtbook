import { supabase } from "./supabase";
import { connectivity } from "./connectivityLive";
import { limited } from "./reserve";
import { fetchMyBooking, fetchMyPayment } from "./myBookings";
import { readStatus } from "./feePayment";
import { payController, paymentPost } from "./payments";
import type { ReconcileDeps } from "./paymentRecovery";

export const HOLDS_READ_UNAVAILABLE = "no owner-bound list of held bookings yet (my_held_bookings, Main)";

const bearer = (t: string) => `Bearer ${t}`;

/** Payment recovery, wired to the server: every read carries the reviewing account's own token; no cache. */
export const liveReconcileDeps: ReconcileDeps = {
  session: async () => {
    const s = (await supabase.auth.getSession()).data.session;
    return s?.user?.id && s.access_token ? { userId: s.user.id, token: s.access_token } : null;
  },
  isOnline: () => connectivity.reachableNow(),
  now: () => Date.now(),
  // Main P1-1: my_agenda never lists a held booking. The complete list is the player's own pending `bookings` rows, but
  // the app reads no table directly (CONTRACT-080 §1; m1OwnerReads static guard), and no owner-bound function lists
  // them all (my_active_hold: one, unexpired only). Until Main provides one (requested on #517: my_held_bookings), this
  // read FAILS, so reconcile is "failed" and payment stays paused — fail closed, the same as before recovery existed.
  readMyHolds: async () => { throw new Error(HOLDS_READ_UNAVAILABLE); },
  readBooking: (auth, id) => fetchMyBooking((a) => limited(supabase.rpc("my_booking", { p_booking: a.p_booking }).setHeader("Authorization", bearer(auth.token))), auth.userId, id),
  readPayment: (auth, id) => fetchMyPayment((a) => limited(supabase.rpc("my_booking_payment", { p_booking: a.p_booking }).setHeader("Authorization", bearer(auth.token))), auth.userId, id),
  readStatus: async (auth, paymentId) => {
    const res = await paymentPost("/api/native/pay/status", { paymentId }, auth.token);
    return res ? readStatus(res.status, res.body) : { kind: "unknown" };
  },
  unresolvedTaps: (userId) => payController().unresolvedTaps(userId),
};
