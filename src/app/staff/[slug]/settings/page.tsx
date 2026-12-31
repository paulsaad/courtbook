import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { allLoaded, loaded } from "@/lib/load";
import type { ClubMedia } from "@/lib/media";
import ClubSettings from "@/components/ClubSettings";
import type { ReadinessRow } from "@/components/ClubReadiness";
import { isMissingFunction } from "@/lib/missingFunction";
import { loadRefDataChecked as loadRefData, loadTownChecked as loadTown, courtSports } from "@/lib/refData";
import WorkNav from "@/components/WorkNav";
import PortalShell, { Empty } from "@/components/club/PortalShell";
import { can, type MyClub } from "@/lib/club/portal";

export default async function StaffSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: club } = loaded(await supabase.from("clubs").select("*").eq("slug", slug).single(), "this club's settings");
  if (!club) notFound();
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "this club's settings");
  const isAdmin = me?.roles?.includes("admin") ?? false;
  const { count } = loaded(await supabase.from("club_staff").select("*", { count: "exact", head: true }).eq("club_id", club.id).eq("profile_id", user.id), "this club's settings");
  if (!isAdmin && !count) return <main className="p-6">You are not staff at {club.name}.</main>;
  // B9 (0.9.0): a club member edits inside the club workspace; the club list (my_clubs, draft 0142) only chooses the
  // frame: if it cannot be read, or for a platform administrator, the 0.8.0 frame is kept (the editor is never hidden)
  const { data: mine } = await supabase.rpc("my_clubs");
  const myClubs = (mine ?? []) as MyClub[];
  const member = myClubs.find((c) => c.slug === slug);
  // 15 Dec (0.9.0 acceptance): courts, prices, hours, rules, information, photos and coaches are the owner's and the
  // manager's (docs/club/ROLES-AND-EMERGENCY-9DEC.md; D-R1, enforced by the database at rank 2). A receptionist is told
  // so, instead of being given an editor whose every save is refused.
  if (member && !can(member.rank, "setup"))
    return <PortalShell club={member} clubs={myClubs} active="setup" title="Club settings"><Empty title="Club settings are for managers and owners" /></PortalShell>;

  const [{ data: courts }, { data: rules }, { data: staff }, { data: coachReqs }, ref, town] = allLoaded(await Promise.all([
    supabase.from("courts").select("*").eq("club_id", club.id).order("sort"),
    supabase.from("price_rules").select("*").eq("club_id", club.id).order("start_time"),
    supabase.rpc("club_staff_list", { p_club: club.id }),
    supabase.rpc("club_coach_requests", { p_club: club.id }),
    loadRefData(supabase),
    loadTown(supabase, club.town_id ?? null),
  ]), "this club's settings");
  // M8 (0081): the readiness checklist; before 0081 the function is missing and no checklist is shown
  const readinessRes = await supabase.rpc("club_readiness", { p_club: club.id });
  const readiness = readinessRes.error && isMissingFunction(readinessRes.error) ? null : ((loaded(readinessRes, "this club's settings").data ?? []) as ReadinessRow[]);
  const { data: media } = loaded(await supabase.from("club_media")
    .select("id, kind, path, external_url, caption, sort, width, height").eq("club_id", club.id).order("sort"), "this club's settings");

  const editor = <ClubSettings club={club} courts={courts ?? []} rules={rules ?? []} staff={(staff ?? []) as { profile_id: string; name: string | null; email: string }[]} coaches={(coachReqs ?? []) as { coach_id: string; name: string | null; sports: string[]; price_usd: number; status: string }[]} isAdmin={isAdmin} backHref={`/staff/${slug}`} areas={ref.areas} sports={courtSports(ref.sports)} town={town} media={(media ?? []) as ClubMedia[]} readiness={readiness} />;
  if (member) return <PortalShell club={member} clubs={myClubs} active="setup" title="Edit club settings" subtitle="Changes apply at once; set-up shows what is still missing">{editor}</PortalShell>;
  return <><WorkNav area="staff" slug={slug} clubName={club.name} active="settings" />{editor}</>;
}
