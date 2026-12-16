import { notFound, redirect } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/server";
import { dayBounds, nowMs, shiftDate, todayIn } from "@/lib/time";
import { loadClubHead } from "@/lib/clubHead";
import { loaded } from "@/lib/load";
import { clubReturnPath, playerGatePath } from "@/lib/playerGate";
import type { Club, Court } from "@/lib/types";
import ClubReport from "./ClubReport";
import ClubEssentials from "./ClubEssentials";
import { directionsUrl } from "@/lib/places";
import type { ClubMedia } from "@/lib/media";
import { feeSummary } from "@/lib/fees";
import ClubHeader from "./ClubHeader";
import PlayerGrid, { type Occ } from "./PlayerGrid";
import { onlinePaymentOff } from "@/lib/payments/onlineReady";

type ClubRow = Club & { booking_window_days: number; service_fee_usd: number; location_url: string | null; hold_minutes: number; town_id: string | null; address: string | null; lat: number | string | null; lng: number | string | null; is_demo?: boolean | null };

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
    .select("id, name, slug, timezone, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, booking_window_days, service_fee_usd, location_url, hold_minutes, town_id, payment_mode, is_demo, lat, lng, has_parking, has_changing_rooms, has_showers, has_equipment_rental, has_cafe, has_floodlights, has_drinking_water, address")
    .eq("slug", slug).eq("active", true).single<ClubRow>(), "this club");
  if (!club) notFound();

  // ?at=<ISO>&court=<id> (from Home's next-free pill) opens that day with the slot selected
  const atOk = at && !Number.isNaN(Date.parse(at)) ? new Date(at) : null;
  const durN = dur && /^\d{1,3}$/.test(dur) ? Number(dur) : null;
  const preselect = atOk && court ? { date: formatInTimeZone(atOk, club.timezone, "yyyy-MM-dd"), time: formatInTimeZone(atOk, club.timezone, "HH:mm"), courtId: court, minutes: durN } : null;
  const date = qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : preselect?.date ?? todayIn(club.timezone);
  const { dayStart, dayEnd } = dayBounds(date, club.timezone);

  // occupancy keeps its own in-page message (occError: booking is disabled); every other read must succeed
  const today = todayIn(club.timezone);
  const [courtsRes, { data: occ, error: occError }, holdRes, head, sportRes, slotsToday, slotsTomorrow, mediaRes] = await Promise.all([
    supabase.from("courts").select("id, name, sport, surface, sort, active").eq("club_id", club.id).eq("active", true).order("sort"),
    user
      ? supabase.from("occupancy").select("id, court_id, start_at, end_at, status, mine, kind").eq("club_id", club.id).lt("start_at", dayEnd).gt("end_at", dayStart)
      : supabase.from("public_occupancy").select("court_id, start_at, end_at, kind").eq("club_id", club.id).lt("start_at", dayEnd).gt("end_at", dayStart),
    user ? supabase.rpc("my_active_hold") : Promise.resolve({ data: [] }),
    loadClubHead(supabase, club),
    supabase.from("sports").select("code, name_en"),
    // B10: the next free times (the public availability API, 0129). Optional: if it cannot be read the shortcuts are
    // left out; the grid below stays the booking path and keeps its own state.
    supabase.rpc("club_slots", { p_club: club.id, p_date: today, p_sport: null }),
    supabase.rpc("club_slots", { p_club: club.id, p_date: shiftDate(today, 1), p_sport: null }),
    // review 10 Dec: the club's photos lead the page. Optional: if they cannot be read the page goes on without them.
    supabase.from("club_media").select("id, kind, path, external_url, caption, sort, width, height").eq("club_id", club.id)
      .in("kind", ["cover", "gallery"]).order("sort"),
  ]);
  const { data: courts } = loaded(courtsRes, "this club");
  const { data: holdRows } = "error" in holdRes ? loaded(holdRes, "this club") : holdRes;
  const { data: sportRows } = loaded(sportRes, "this club");
  const hold = ((holdRows ?? []) as { booking_id: string; court_name: string; start_at: string; end_at: string; hold_expires_at: string }[])[0] ?? null;
  const sportNames = Object.fromEntries(((sportRows ?? []) as { code: string; name_en: string }[]).map((s) => [s.code, s.name_en]));

  const courtList = (courts ?? []) as Court[];
  const courtName = new Map(courtList.map((c) => [c.id, c.name]));
  const slotRows = slotsToday.error || slotsTomorrow.error ? null
    : ([...(slotsToday.data ?? []), ...(slotsTomorrow.data ?? [])] as { court_id: string; start_at: string; free_minutes: number }[]);
  const next = slotRows === null ? null : slotRows
    .filter((x) => x.free_minutes >= club.min_booking_minutes && Date.parse(x.start_at) > nowMs() + 15 * 60_000 && courtName.has(x.court_id))
    .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))
    .filter((x, i, all) => all.findIndex((y) => y.start_at === x.start_at) === i)        // one court per time
    .slice(0, 8).map((x) => ({ court_id: x.court_id, court: courtName.get(x.court_id)!, start_at: x.start_at }));
  const fees = feeSummary(club.payment_mode ?? null, club.service_fee_usd);
  // WS5 (device test 12 Dec): a real club while online payment is off never offers it (lib/payments/onlineReady.ts)
  const onlineOff = onlinePaymentOff(club.is_demo);
  const paysOnline = (club.payment_mode === "fee_online" && Number(club.service_fee_usd) > 0) || club.payment_mode === "simulated";
  const media = mediaRes.error ? [] : (mediaRes.data ?? []) as ClubMedia[];
  const photos = [...media.filter((m) => m.kind === "cover"), ...media.filter((m) => m.kind === "gallery")];
  const place = [head.town, head.district].filter(Boolean).join(", ") || null;
  return (
    <main className="mx-auto flex min-h-screen max-w-[1200px] flex-col lg:px-10">
      <ClubHeader club={head} tab="" signedIn={!!user} />
      <ClubEssentials slug={club.slug} timezone={club.timezone} courts={courtList} sportNames={sportNames}
        paymentLine={club.payment_mode === "at_desk" ? "Pay at the club" : onlineOff && paysOnline ? "Online payment not available" : (fees.payment ?? "Paid in the app").split(".")[0]}
        cancelLine={`Free cancellation until ${club.cancel_cutoff_hours} h before`} windowDays={club.booking_window_days}
        minMinutes={club.min_booking_minutes} facilities={club as unknown as Record<string, boolean | null>} next={next}
        clubName={club.name} photos={photos} place={place} address={club.address} directions={directionsUrl(club.lat, club.lng, club.location_url)} />
      {/* B10: a next-free-time shortcut navigates to this same page with ?at=&court=: the key makes the grid start again
          from that choice (its state would otherwise keep the previous one) */}
      <PlayerGrid key={preselect ? `${preselect.courtId}|${preselect.date}|${preselect.time}` : "grid"} signedIn={!!user} club={club} courts={(courts ?? []) as Court[]} occ={(occ ?? []) as Occ[]} occError={!!occError} date={date} hold={hold} preselect={preselect} sportNames={sportNames} onlineOff={onlineOff} />
      {/* 0152 (Paul, 16 Dec): "Report this club" for signed-in players; the server refuses the club's own staff */}
      {user && <div className="px-4 pb-8 pt-2 lg:px-0"><ClubReport clubId={club.id} name={club.name} /></div>}
    </main>
  );
}
