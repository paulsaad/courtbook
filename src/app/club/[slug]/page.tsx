import { notFound, redirect } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/server";
import { dayBounds, todayIn } from "@/lib/time";
import { loadClubHead } from "@/lib/clubHead";
import { loaded } from "@/lib/load";
import { clubReturnPath, playerGatePath } from "@/lib/playerGate";
import type { Club, Court } from "@/lib/types";
import ClubHeader from "./ClubHeader";
import PlayerGrid, { type Occ } from "./PlayerGrid";
import { onlinePaymentOff } from "@/lib/payments/onlineReady";

type ClubRow = Club & { booking_window_days: number; service_fee_usd: number; location_url: string | null; hold_minutes: number; town_id: string | null; is_demo?: boolean | null };

export default async function ClubPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ date?: string; at?: string; court?: string; dur?: string }> }) {
  const { slug } = await params;
  const { date: qDate, at, court, dur } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    // browsing a club never asks for a name (Reserve asks for the name and contact phone); the 18+ step stays
    const gate = await playerGatePath(supabase, user.id, clubReturnPath(slug, { date: qDate, at, court, dur }), "this club", { requireName: false });
    if (gate) redirect(gate);
  }

  const { data: club } = loaded(await supabase
    .from("clubs")
    .select("id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, service_fee_usd, location_url, hold_minutes, town_id, payment_mode, is_demo, lat, lng")
    .eq("slug", slug).eq("active", true).single<ClubRow>(), "this club");
  if (!club) notFound();

  // ?at=<ISO>&court=<id> (from Home's next-free pill) opens that day with the slot selected
  const atOk = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : null;
  const durN = dur && /^\d{1,3}$/.test(dur) ? Number(dur) : null;
  const preselect = atOk && court ? { date: formatInTimeZone(atOk, club.timezone, "yyyy-MM-dd"), time: formatInTimeZone(atOk, club.timezone, "HH:mm"), courtId: court, minutes: durN } : null;
  const date = qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : preselect?.date ?? todayIn(club.timezone);
  const { dayStart, dayEnd } = dayBounds(date, club.timezone);

  // occupancy keeps its own in-page message (occError: booking is disabled); every other read must succeed
  const [courtsRes, { data: occ, error: occError }, holdRes, head, sportRes] = await Promise.all([
    supabase.from("courts").select("id, name, sport, surface, sort, active").eq("club_id", club.id).eq("active", true).order("sort"),
    user
      ? supabase.from("occupancy").select("id, court_id, start_at, end_at, status, mine, kind").eq("club_id", club.id).lt("start_at", dayEnd).gt("end_at", dayStart)
      : supabase.from("public_occupancy").select("court_id, start_at, end_at, kind").eq("club_id", club.id).lt("start_at", dayEnd).gt("end_at", dayStart),
    user ? supabase.rpc("my_active_hold") : Promise.resolve({ data: [] }),
    loadClubHead(supabase, club),
    supabase.from("sports").select("code, name_en"),
  ]);
  const { data: courts } = loaded(courtsRes, "this club");
  const { data: holdRows } = "error" in holdRes ? loaded(holdRes, "this club") : holdRes;
  const { data: sportRows } = loaded(sportRes, "this club");
  const hold = ((holdRows ?? []) as { booking_id: string; court_name: string; start_at: string; end_at: string; hold_expires_at: string }[])[0] ?? null;
  const sportNames = Object.fromEntries(((sportRows ?? []) as { code: string; name_en: string }[]).map((s) => [s.code, s.name_en]));

  return (
    <main className="mx-auto flex min-h-screen max-w-[1200px] flex-col lg:px-10">
      <ClubHeader club={head} tab="" signedIn={!!user} />
      <PlayerGrid signedIn={!!user} club={club} courts={(courts ?? []) as Court[]} occ={(occ ?? []) as Occ[]} occError={!!occError} date={date} hold={hold} preselect={preselect} sportNames={sportNames} onlineOff={onlinePaymentOff(club.is_demo)} />
    </main>
  );
}
