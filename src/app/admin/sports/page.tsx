import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { sportsInOrder } from "@/lib/labels";
import WorkNav from "@/components/WorkNav";
import SportsAdmin, { type SportRow } from "./SportsAdmin";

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
  const { data } = loaded(await supabase.from("sports").select("code, name_en, name_ar, aliases, active"), "the sports");
  const rows = sportsInOrder((data ?? []) as SportRow[]);
  return (
    <>
      <WorkNav area="admin" active="sports" />
      <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-4 p-5">
        <Link href="/admin" className="text-sm text-muted">‹ Admin</Link>
        <h1 className="text-2xl font-semibold tracking-tight">Sports</h1>
        <p className="text-sm text-muted">
          Players and clubs see active sports in alphabetical order (Other last). Turning a sport off hides it from new
          courts, games and profiles; existing courts, bookings, games and levels keep it.
        </p>
        <SportsAdmin rows={rows} />
      </main>
    </>
  );
}
