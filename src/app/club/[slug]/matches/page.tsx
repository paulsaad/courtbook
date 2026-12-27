import { notFound, redirect } from "next/navigation";
import { playerGatePath } from "@/lib/playerGate";
import { createClient } from "@/lib/supabase/server";
import { allLoaded, loaded } from "@/lib/load";
import { sportsInOrder } from "@/lib/labels";
import MatchBoard, { type MatchRow } from "@/components/MatchBoard";
import { loadClubHead } from "@/lib/clubHead";
import ClubHeader from "../ClubHeader";

export default async function ClubMatches({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=/club/${slug}/matches`);
  // approved onboarding (4 Dec): seeing a club's games needs no name; posting one does (MatchBoard asks then)
  const gate = await playerGatePath(supabase, user.id, `/club/${slug}/matches`, "this club", { requireName: false });
  if (gate) redirect(gate);
  const { data: club } = loaded(await supabase.from("clubs").select("id, name, slug, timezone, open_time, close_time, slot_minutes, location_url, town_id, is_demo, lat, lng").eq("slug", slug).single(), "this club");
  if (!club) notFound();
  const [{ data: rows }, { data: myBookings }, head, { data: clubSports }, { data: sportRows }, { data: me }] = allLoaded(await Promise.all([
    supabase.rpc("match_board", { p_club: club.id, p_days: 14 }),
    supabase.from("bookings").select("id, start_at, end_at, courts!bookings_court_id_fkey(name)").eq("player_id", user.id).eq("club_id", club.id).eq("status", "confirmed").gt("start_at", new Date().toISOString()).order("start_at"),
    loadClubHead(supabase, club),
    supabase.rpc("club_sports", { p_club: club.id }),
    supabase.from("sports").select("*"),   // names for every game; a NEW game offers active sports only (#66 review SF3), and (activities stage) only those with games
    supabase.from("profiles").select("name").eq("id", user.id).maybeSingle(),
  ]), "this club's games");
  const allSports = (sportRows ?? []) as { code: string; name_en: string; active: boolean; has_games?: boolean }[];
  const sportNames = Object.fromEntries(allSports.map((s) => [s.code, s.name_en]));
  const sportsHere = sportsInOrder(allSports.filter((s) => s.active && s.has_games !== false)).filter((s) => ((clubSports ?? []) as string[]).includes(s.code));
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col">
      <ClubHeader club={head} tab="/matches" signedIn={!!user} />
      <div className="mx-auto flex w-full max-w-md flex-col gap-5 p-5 pb-24">
      <MatchBoard hasName={!!(me as { name?: string | null } | null)?.name} club={club} rows={(rows ?? []) as MatchRow[]} sports={sportsHere} sportNames={sportNames} myBookings={(myBookings ?? []) as unknown as { id: string; start_at: string; end_at: string; courts: { name: string } | null }[]} />
      </div>
    </main>
  );
}
