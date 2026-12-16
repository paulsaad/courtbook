import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { dayBounds, todayIn } from "@/lib/time";
import { loaded } from "@/lib/load";
import { paymentsByBooking } from "@/lib/staffPayments";
import { type Block, type Booking, type Club, type Court } from "@/lib/types";
import DayCalendar from "./DayCalendar";
import WorkNav from "@/components/WorkNav";
import PortalShell from "@/components/club/PortalShell";
import { type MyClub } from "@/lib/club/portal";

export default async function StaffClubPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string; view?: string; sport?: string; court?: string; time?: string }>;
}) {
  const { slug } = await params;
  const { date: qDate, view, sport, court, time } = await searchParams;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: club } = loaded(await supabase
    .from("clubs")
    .select("id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes")
    .eq("slug", slug)
    .single<Club>(), "the calendar");
  if (!club) notFound();

  // Staff check (RLS enforces anyway; this is for a clear message instead of empty data)
  const { data: profile } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "the calendar");
  const isAdmin = profile?.roles?.includes("admin") ?? false;
  const { count } = loaded(await supabase
    .from("club_staff")
    .select("*", { count: "exact", head: true })
    .eq("club_id", club.id)
    .eq("profile_id", user.id), "the calendar");
  if (!isAdmin && !count) {
    return (
      <main className="mx-auto max-w-md p-6 md:max-w-2xl lg:max-w-[720px]">
        <p>You are not staff at {club.name}.</p>
        <Link href="/" className="underline">Home</Link>
      </main>
    );
  }

  const date = qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : todayIn(club.timezone);
  const { dayStart, dayEnd } = dayBounds(date, club.timezone);

  // the day's bookings and blocks keep DayCalendar's own "couldn't load" state (loadFailed); courts and sports must succeed
  const [courtsRes, { data: bookings, error: bookingsError }, { data: blocks, error: blocksError }, sportRes] = await Promise.all([
    supabase.from("courts").select("id, name, sport, surface, sort, active").eq("club_id", club.id).eq("active", true).order("sort"),
    // M1 (0125): the desk reads bookings through desk_bookings, never the table (0126 narrows its policy to the owner)
    supabase.rpc("desk_bookings", { p_club: club.id, p_from: dayStart, p_to: dayEnd }),
    supabase
      .from("blocks")
      .select("id, court_id, start_at, end_at, reason")
      .eq("club_id", club.id)
      .lt("start_at", dayEnd)
      .gt("end_at", dayStart),
    supabase.from("sports").select("code, name_en"),
  ]);
  const { data: courts } = loaded(courtsRes, "the calendar");
  const { data: sportRows } = loaded(sportRes, "the calendar");
  const sportNames = Object.fromEntries(((sportRows ?? []) as { code: string; name_en: string }[]).map((s) => [s.code, s.name_en]));

  // Who booked, and how the desk reaches them. Staff-only, scoped to this club's own bookings.
  const dayRows = (bookings ?? []) as Booking[];
  const ids = dayRows.map((b) => b.id);
  const contacts = new Map<string, { name: string | null; phone: string | null }>();
  if (ids.length) {
    const { data } = loaded(await supabase.rpc("club_booking_contacts", { p_club: club.id, p_bookings: ids }), "the calendar");
    (data as { booking_id: string; name: string | null; phone: string | null }[] | null)
      ?.forEach((c) => contacts.set(c.booking_id, { name: c.name, phone: c.phone }));
  }
  const bookingsWithNames: Booking[] = await paymentsByBooking(supabase as never, dayRows.map((b) => ({
    ...b,
    player_name: contacts.get(b.id)?.name ?? null,
    contact_phone: contacts.get(b.id)?.phone ?? null,
  })) as Booking[]);

  // B4 (0.9.0): a club member sees the calendar inside the club workspace. The workspace's club list (my_clubs, draft
  // 0142) is not essential here: if it cannot be read, or for a platform administrator (not a member), the calendar
  // keeps the 0.8.0 frame (WorkNav) — it never hides the calendar.
  const { data: mine } = await supabase.rpc("my_clubs");
  const myClubs = (mine ?? []) as MyClub[];
  const member = myClubs.find((c) => c.slug === club.slug);
  const calendar = (
    <DayCalendar
      key={date}
      club={club}
      courts={(courts ?? []) as Court[]}
      bookings={bookingsWithNames}
      blocks={(blocks ?? []) as Block[]}
      date={date}
      // review 10 Dec: in the club workspace the reception's main view is every court side by side (Courts); "Now" stays a tab
      view={view === "list" ? "list" : view === "week" ? "week" : view === "grid" ? "grid" : view === "now" ? "now"
        : member ? "grid" : date === todayIn(club.timezone) ? "now" : "grid"}
      court={court ?? null}
      loadFailed={Boolean(bookingsError || blocksError)}
      sport={sport && /^[a-z_]+$/.test(sport) ? sport : null}
      sportNames={sportNames}
      explicit={Boolean(view || sport)}
      focusTime={time && /^\d{2}:\d{2}$/.test(time) ? time : null}
      staffId={user.id}
      inWorkspace={Boolean(member)}
      memberRank={member?.rank ?? 0}
    />
  );
  if (member) {
    return <PortalShell club={member} clubs={myClubs} active="calendar" title={`Calendar, ${club.name}`} fill>{calendar}</PortalShell>;
  }
  return (
    <>
    <WorkNav area="staff" slug={club.slug} clubName={club.name} active="calendar" known={{ member: null }} />   {/* not a member here: my_clubs was read above */}
    {calendar}
    </>
  );
}
