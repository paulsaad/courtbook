import { supabase } from "./supabase";
import { connectivity } from "./connectivityLive";
import { limited } from "./reserve";
import { fetchMyBooking, fetchMyPayment } from "./myBookings";
import { readStatus } from "./feePayment";
import { payController, paymentPost } from "./payments";
import type { ReconcileDeps } from "./paymentRecovery";

const bearer = (t: string) => `Bearer ${t}`;

/** Payment recovery, wired to the server: every read carries the reviewing account's own token; no cache. */
export const liveReconcileDeps: ReconcileDeps = {
  session: async () => {
    const s = (await supabase.auth.getSession()).data.session;
    return s?.user?.id && s.access_token ? { userId: s.user.id, token: s.access_token } : null;
  },
  isOnline: () => connectivity.reachableNow(),
  now: () => Date.now(),
  readMyBookings: async (auth) => {
    const { data, error } = await limited(supabase.rpc("my_agenda").setHeader("Authorization", bearer(auth.token)));
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("my_agenda: unexpected answer");
    return (data as { kind: string; id: string; status: string; start_at: string; end_at: string | null; club_name: string }[])
      .filter((r) => r.kind === "booking").map((r) => ({ id: r.id, status: r.status, start_at: r.start_at, end_at: r.end_at, club_name: r.club_name }));
  },
  readBooking: (auth, id) => fetchMyBooking((a) => limited(supabase.rpc("my_booking", a).setHeader("Authorization", bearer(auth.token))), auth.userId, id),
  readPayment: (auth, id) => fetchMyPayment((a) => limited(supabase.rpc("my_booking_payment", a).setHeader("Authorization", bearer(auth.token))), auth.userId, id),
  readStatus: async (auth, paymentId) => {
    const res = await paymentPost("/api/native/pay/status", { paymentId }, auth.token);
    return res ? readStatus(res.status, res.body) : { kind: "unknown" };
  },
  unresolvedTaps: (userId) => payController().unresolvedTaps(userId),
};
