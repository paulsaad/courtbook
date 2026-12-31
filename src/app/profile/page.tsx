import { redirect } from "next/navigation";
import { safeNextPath } from "@/lib/safeNext";
import { createClient } from "@/lib/supabase/server";
import { allLoaded } from "@/lib/load";
import { sportsInOrder } from "@/lib/labels";
import ProfileForm from "./ProfileForm";
import { loadRefDataChecked as loadRefData } from "@/lib/refData";
import { loadMyPhoto, loadPhotoRulesAccepted } from "@/lib/playerPhoto/myPhoto";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/profile");
  const [{ data: p }, { data: sports }, { count: staffCount }, { count: coachCount }, { data: lv }] = allLoaded(await Promise.all([
    supabase.from("profiles").select("name, phone, level, sports, email_notifications, roles").eq("id", user.id).single(),
    supabase.from("sports").select("code, name_en").eq("active", true).neq("code", "other").order("name_en"),   // "Other" is a court type, not a player's sport (as the app)
    supabase.from("club_staff").select("*", { count: "exact", head: true }).eq("profile_id", user.id),
    supabase.from("coaches").select("*", { count: "exact", head: true }).eq("profile_id", user.id),
    supabase.rpc("my_levels"),
  ]), "your profile");
  const ref = await loadRefData(supabase);
  // Optional, and outside allLoaded on purpose: until the photo schema is applied these calls fail, and the profile
  // must still load exactly as before (initials, no photo controls). my_photo (0111, pre-approval) gives the state;
  // before 0111 only the approved version exists (my_photo_version, 0101).
  const [photo, rulesAccepted] = await Promise.all([loadMyPhoto(supabase), loadPhotoRulesAccepted(supabase)]);
  const levels = Object.fromEntries(((lv ?? []) as { sport: string; level: number }[]).map((r) => [r.sport, r.level]));
  const isAdmin = p?.roles?.includes("admin") ?? false;
  // 0154 (Paul's acceptance, 17 Dec): an admin sees the club applications waiting, one tap from Profile (best effort)
  const pendingApplications = isAdmin ? await supabase.rpc("admin_club_applications", { p_status: "submitted" })
    .then((r) => (Array.isArray(r.data) ? r.data.length : null), () => null) : null;
  const safeNext = safeNextPath(next);
  return (
    <ProfileForm
      initial={{ name: p?.name ?? "", phone: p?.phone ?? user.phone ?? "", level: p?.level ?? "", sports: p?.sports ?? [], email_notifications: p?.email_notifications ?? true }}
      next={safeNext}
      firstTime={!p?.name}
      asked={!!next}
      sports={sportsInOrder(sports)}
      levels={levels}
      areas={ref.areas}
      photo={photo ? { userId: user.id, ...photo, rulesAccepted } : undefined}
      manage={{ staffHref: isAdmin || (staffCount ?? 0) > 0 ? "/staff" : null, isAdmin, pendingApplications, isCoach: (coachCount ?? 0) > 0, email: user.email ?? user.phone ?? "" }}
    />
  );
}
