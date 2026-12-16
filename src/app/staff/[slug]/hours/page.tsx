import PortalShell, { Empty, Problem } from "@/components/club/PortalShell";
import { can, portalContext } from "@/lib/club/portal";
import { todayIn } from "@/lib/time";
import HoursEditor, { type Exception, type Outside, type Series, type WeekRow } from "./HoursEditor";

/** 0.9.0 (draft 0143): opening hours by weekday with several periods a day, special days and holidays, recurring
 *  court blocks. Managers and owners. Every change is checked first: bookings it would leave outside the hours are
 *  listed and must be confirmed; they are kept as they are (never cancelled by a change of hours). */
export default async function HoursPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { club, clubs, supabase } = await portalContext(slug, "hours");
  const title = "Hours & closures";
  if (!can(club.rank, "setup")) return <PortalShell club={club} clubs={clubs} active="hours" title={title}><Empty title="Hours are set by managers and owners" /></PortalShell>;
  const today = todayIn(club.timezone);
  const [weekRes, exRes, outRes, courtsRes, seriesRes, clubRes] = await Promise.all([
    supabase.rpc("club_hours_week", { p_club: club.club_id }),
    supabase.rpc("club_date_exceptions", { p_club: club.club_id }),
    supabase.rpc("club_bookings_outside_hours_list", { p_club: club.club_id }),
    supabase.from("courts").select("id, name, sort").eq("club_id", club.club_id).eq("active", true).order("sort"),
    supabase.from("block_series").select("id, court_ids, isodow, start_min, end_min, from_date, until_date, reason, ended_from")
      .eq("club_id", club.club_id).gte("until_date", today).order("from_date"),
    supabase.from("clubs").select("slot_minutes").eq("id", club.club_id).single(),
  ]);
  if (weekRes.error || exRes.error || courtsRes.error || clubRes.error) {
    return <PortalShell club={club} clubs={clubs} active="hours" title={title}><Problem what="the opening hours" /></PortalShell>;
  }
  return (
    <PortalShell club={club} clubs={clubs} active="hours" title={title} subtitle="Opening hours, special days, holidays and recurring blocks">
      <HoursEditor clubId={club.club_id} slug={slug} timezone={club.timezone} today={today}
        slotMinutes={(clubRes.data as { slot_minutes: number }).slot_minutes}
        week={(weekRes.data ?? []) as WeekRow[]} exceptions={(exRes.data ?? []) as Exception[]}
        outside={(outRes.data ?? []) as Outside[]} courts={(courtsRes.data ?? []) as { id: string; name: string }[]}
        series={(seriesRes.data ?? []) as Series[]} />
    </PortalShell>
  );
}
