export type AgendaRow = { kind: "booking" | "match"; id: string; start_at: string; end_at: string | null; club_name: string; club_slug: string; timezone: string; title: string | null; status: string; role: string | null };

/** Status pill, the same words as the app (Paul, 4 Dec): Confirmed, You're organising, Joined, Requested, Cancelled, No-show. */
export function agendaPill(r: AgendaRow): [string, string] {
  const cancelled = "bg-cedar-soft text-[#A51C20]", requested = "bg-sand-soft text-[#6b5214]", ok = "bg-turf-soft text-turf-ink";
  if (r.kind === "booking") return r.status === "confirmed" ? ["Confirmed", ok] : r.status === "no_show" ? ["No-show", "bg-slate-soft text-muted"] : ["Cancelled", cancelled];
  if (r.status === "cancelled") return ["Cancelled", cancelled];
  if (r.role === "organizer") return ["You're organising", ok];
  if (r.role === "pending") return ["Requested", requested];
  return ["Joined", ok];
}
