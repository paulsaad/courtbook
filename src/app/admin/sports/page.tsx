import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { sportsInOrder } from "@/lib/labels";
import WorkNav from "@/components/WorkNav";
import SportsAdmin, { type SportRow, type SportUsage } from "./SportsAdmin";

/**
 * F15 (0100): admins manage the sports catalogue. Every write is the admin's own, under the database's rules: only an
 * admin may write `sports` (RLS "sports: admin"); a sport's code never changes (sports_guard); names are unique and
 * trimmed; a sport in use cannot be deleted, so this page never deletes: it deactivates. Deactivating hides a sport
 * from new choices (courts, games, profiles, coaches, discovery) and never changes history.
 */
export default async function AdminSports() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/sports");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  // M11/M12: capabilities, icon and usage once the activities stage is applied; before it, the same page as today
  const full = await supabase.from("sports").select("code, name_en, name_ar, aliases, active, facility, has_lessons, has_games, has_levels, icon");
  const { data } = full.error?.code === "42703"
    ? loaded(await supabase.from("sports").select("code, name_en, name_ar, aliases, active"), "the sports")
    : loaded(full, "the sports");
  const usage = full.error ? null : await supabase.rpc("admin_sport_usage");
  const byCode = new Map(((usage && !usage.error ? usage.data : null) as ({ code: string } & SportUsage)[] | null ?? []).map((u) => [u.code, u]));
  const rows = sportsInOrder(((data ?? []) as SportRow[]).map((r) => ({ ...r, usage: byCode.get(r.code) ?? null })));
  return (
    <>
      <WorkNav area="admin" active="sports" />
      <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5">
        <h1 className="text-2xl font-semibold tracking-tight">Sports</h1>
        <p className="text-sm text-muted">
          Players and clubs see active sports and activities in alphabetical order (Other last). Turning one off hides it
          from new courts, games, lessons and profiles; existing courts, bookings, games, lessons and levels keep it. Its
          code never changes.
        </p>
        <SportsAdmin rows={rows} />
      </main>
    </>
  );
}
