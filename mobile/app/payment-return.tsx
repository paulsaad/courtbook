import { useEffect, useRef } from "react";
import { router } from "expo-router";
import { Loading } from "../components/StateView";
import { useSession } from "../lib/session";
import { payController } from "../lib/payments";

/**
 * courtbook://payment-return (courtbook-staging:// in the staging app): where the payment page hands back when the
 * app was not waiting for it (it had been closed or killed). The link carries nothing; this screen opens the payment
 * this account was in the middle of, whose screen then asks the server. Nothing here is proof of payment.
 */
export default function PaymentReturn() {
  const session = useSession();
  const me = session.status === "signed-in" ? session.session.user.id : null;
  const latest = useRef(me);
  latest.current = me;
  useEffect(() => {
    if (session.status === "loading") return;
    if (session.status !== "signed-in") { router.replace("/sign-in"); return; }
    const who = session.session.user.id;
    // only this account's own remembered payments (stored per account); an answer after an account change opens nothing
    void payController().toRecover(who).then((s) => {
      if (latest.current !== who) return;
      if (s) router.replace({ pathname: "/pay/[id]", params: { id: s.bookingId } });
      else router.replace("/bookings");
    });
  }, [session]);
  return <Loading label="Checking your payment" />;
}
