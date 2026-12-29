import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { report } from "@/lib/report";
import { simulatedProvider } from "@/lib/payments/simulated";
import { paymentCode } from "@/lib/payments/attempts";
import { isUuid } from "@/lib/payments/urls";
import { accountOpen, accountRefusal } from "@/lib/supabase/accountOpen";

/**
 * Start (or resume) payment for a pending payment the caller owns.
 * - Eligibility: payment pending AND booking pending (hold still live). Otherwise 409.
 * - 0110: simulated only. A court-and-fee payment is never sent to a real provider (CourtBook does not take the court
 *   price online); the gateway-session branch that could have done so is removed.
 * - Model 1 only (court + fee online, demo clubs). A fee-only payment (fee_online clubs, M12.1) is paid through
 *   /api/pay/start, by attempts; confirm_payment refuses it anyway.
 * - M12.1 review fixes: no database text and no user or payment id is returned or logged; return URLs come from
 *   PAYMENT_SITE_URL, never from this request's host.
 */
export async function POST(request: Request) {
  const { paymentId } = (await request.json().catch(() => ({}))) as { paymentId?: string };
  if (!isUuid(paymentId)) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const state = await accountOpen(user.id);
  if (state !== "open") { const r = accountRefusal(state); return NextResponse.json({ error: r.error }, { status: r.status }); }   // 28 Dec

  const { data: payment, error: lookupError } = await supabase
    .from("payments")
    .select("id, total_usd, status, provider, kind, session_ref, session_url, bookings!inner(status, hold_expires_at)")
    .eq("id", paymentId)
    .eq("profile_id", user.id)
    .single();
  if (!payment) {
    // an RLS or privilege problem looks like "not found": it is reported by its code only, never with ids or text
    if (lookupError && lookupError.code !== "PGRST116") await report("paymentLookup", "payment", { code: lookupError.code });
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (payment.kind === "fee_only") return NextResponse.json({ error: "use_payment_attempts" }, { status: 409 });
  const booking = payment.bookings as unknown as { status: string; hold_expires_at: string | null };
  if (payment.status !== "pending" || booking.status !== "pending") {
    return NextResponse.json({ error: "not_payable" }, { status: 409 });
  }

  // 0110: Model 1 is simulated only. CourtBook never takes the court price online (Model 2: the club collects it at its
  // desk), so this route never asks a real provider for a court-and-fee payment, whatever provider the deployment uses.
  // The protections are this refusal and hold_slot (0110), which writes every Model 1 payment as 'simulated'. There is
  // no table constraint: a court-and-fee row under a real provider written outside hold_slot is refused here, not by
  // the database.
  if (payment.provider !== "simulated") return NextResponse.json({ error: "court_price_not_online" }, { status: 409 });
  const provider = simulatedProvider;
  const admin = createAdminClient();

  // simulated: no gateway, no session, no URL used; confirm server-side with the DB amount
  const started = await provider.start({
    paymentId: payment.id, totalUsd: Number(payment.total_usd), currency: "USD", description: "MatchSlot court booking",
    returnUrl: "", failUrl: "",
  });
  if (started.kind !== "immediate") return NextResponse.json({ error: "unexpected_provider_result" }, { status: 500 });

  const { data, error } = await admin.rpc("confirm_payment", {
    p_payment: payment.id,
    p_provider_ref: started.providerRef,
    p_total_usd: payment.total_usd,
  });
  if (error) {
    const code = paymentCode(error, "payment_failed");
    if (code === "payment_failed") await report("paymentLookup", "payment", { code: error.code });
    return NextResponse.json({ error: code }, { status: 409 });
  }
  return NextResponse.json({ outcome: data as string });
}
