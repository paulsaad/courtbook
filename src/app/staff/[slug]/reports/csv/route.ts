import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { csvCell } from "@/lib/club/portal";

/**
 * CSV of the usage report (and, where the database allows the caller, the money report) for one club and period.
 * The database decides access (club_usage_report: manager and up; club_period_report: owner or manager, the last 93
 * club days, D-M1): a refusal is a 403 with no data. Every text cell is defused so a spreadsheet never runs it as a formula.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(req.url);
  const from = url.searchParams.get("from") ?? "", to = url.searchParams.get("to") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return NextResponse.json({ error: "bad_range" }, { status: 400 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const { data: clubs } = await supabase.rpc("my_clubs");
  const club = ((clubs ?? []) as { club_id: string; slug: string }[]).find((c) => c.slug === slug);
  if (!club) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { data, error } = await supabase.rpc("club_usage_report", { p_club: club.club_id, p_from: from, p_to: to });
  if (error) return NextResponse.json({ error: error.message?.includes("forbidden") ? "forbidden" : "failed" }, { status: error.message?.includes("forbidden") ? 403 : 500 });
  const u = data as { days: { day: string; bookings: number; cancelled: number; booked_min: number; available_min: number; occupancy: number | null }[] };
  const { data: m } = await supabase.rpc("club_period_report", { p_club: club.club_id, p_from: from, p_to: to });
  const money = new Map(((m ?? []) as { day: string; cash_received_cents: number; card_received_cents: number; waived_cents: number; outstanding_cents: number; earned_cents: number; reserved_future_cents: number }[]).map((r) => [r.day, r]));
  const head = ["day", "bookings", "cancelled", "booked_minutes", "available_minutes", "occupancy", "earned_usd", "booked_ahead_usd", "cash_recorded_usd", "card_recorded_usd", "waived_usd", "still_owed_usd"];
  const lines = [head.map(csvCell).join(",")];
  for (const d of u.days) {
    const r = money.get(d.day);
    lines.push([d.day, d.bookings, d.cancelled, Number(d.booked_min), Number(d.available_min), d.occupancy == null ? null : Number(d.occupancy),
      r ? r.earned_cents / 100 : null, r ? r.reserved_future_cents / 100 : null, r ? r.cash_received_cents / 100 : null, r ? r.card_received_cents / 100 : null,
      r ? r.waived_cents / 100 : null, r ? r.outstanding_cents / 100 : null]
      .map(csvCell).join(","));
  }
  return new NextResponse(lines.join("\r\n") + "\r\n", {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${slug}-${from}-${to}.csv"`, "cache-control": "private, no-store" },
  });
}
