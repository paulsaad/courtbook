/** Test helpers for the 0130 booking calls (component tests mock the database client).
 *  testQuote: what booking_quote answers for the asked court and time under a payment mode.
 *  quotedAnswer: what reserve_quoted answers when the reservation went through at the accepted quote, from the
 *  pre-0130 answer shapes the tests already use ([{ booking_id, payment_id? }] or an error). */
type Res = { data: unknown; error: unknown };

export function testQuote(a: Record<string, unknown>, mode: string, court = 20, fee = mode === "at_desk" ? 0 : 1) {
  return {
    v: 1, court_id: a.p_court, start_at: a.p_start, end_at: a.p_end, payment_mode: mode, currency: "USD",
    court_price: court, platform_fee: fee,
    online_amount: mode === "simulated" ? court + fee : mode === "fee_online" ? fee : 0,
    at_club_amount: mode === "simulated" ? 0 : court, total: court + fee,
  };
}

export function quotedAnswer(r: Res, a: Record<string, unknown>): Res {
  if (r.error) return r;
  const row = (Array.isArray(r.data) ? r.data[0] : r.data) as { booking_id: string; payment_id?: string | null };
  const pay = row.payment_id ?? null;
  return { data: { result: pay ? "held" : "booked", booking_id: row.booking_id, payment_id: pay, status: pay ? "pending" : "confirmed",
    replayed: false, quote: a.p_quote }, error: null };
}
