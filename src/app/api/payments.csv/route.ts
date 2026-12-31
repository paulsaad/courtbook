import { createClient } from "@/lib/supabase/server";

// CSV of a club's payments for a month. Uses the caller's session: the RPC only returns
// rows for clubs the caller staffs.
//
// Every answer, success or error, is marked private and not to be stored: this is financial data for one signed-in
// staff member, and a shared cache or the browser's disk cache must not keep it. Database error text is neither sent to
// the client nor logged: the server log gets a fixed message and the error code.
const NO_STORE = { "cache-control": "private, no-store, max-age=0", pragma: "no-cache" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { ...NO_STORE, "content-type": "text/plain; charset=utf-8" } });

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const club = searchParams.get("club");
  const month = searchParams.get("month");
  if (!club || !month || !UUID.test(club) || !MONTH.test(month)) return text("club and month=YYYY-MM required", 400);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return text("not authenticated", 401);

  const { data, error } = await supabase.rpc("payments_list", { p_club: club, p_month: `${month}-01` });
  if (error) {
    // the code only: database error text can carry query details or data, and must not be kept in the logs either
    console.error(`payments.csv: payments_list failed (code ${error.code ?? "none"})`);
    return text("Could not load payments. Please try again.", 500);
  }

  const cols = ["payment_id", "booking_id", "status", "provider", "provider_ref", "player_name", "court_name", "start_at", "end_at", "amount_usd", "fee_usd", "total_usd", "paid_at", "refunded_at", "note"];
  const numeric = new Set(["amount_usd", "fee_usd", "total_usd"]);
  const esc = (v: unknown, col: string) => {
    let s = v === null || v === undefined ? "" : String(v);
    // spreadsheet formula injection: text that starts with = + - @ (after whitespace) gets a leading apostrophe
    if (!numeric.has(col) && /^\s*[=+\-@]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.join(","), ...((data ?? []) as Record<string, unknown>[]).map((r) => cols.map((c) => esc(r[c], c)).join(","))];
  return new Response(lines.join("\n"), {
    headers: {
      ...NO_STORE,
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="payments-${month}.csv"`,
      "x-content-type-options": "nosniff",
    },
  });
}
