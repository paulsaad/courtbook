import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { nowMs } from "@/lib/time";
import { readAdminCounts } from "@/lib/adminCounts";
import AdminCards from "@/components/admin/AdminCards";
import WorkNav from "@/components/WorkNav";

/**
 * D9 (Paul's staging test, 6 Dec; approved): the admin dashboard. Seven cards, each one large link; live counts where
 * useful (open reports, photos waiting, deletions in progress, escalated notices). A count that cannot be read hides
 * only its badge. The clubs list moved to /admin/clubs. Every destination keeps its own admin check.
 */
export default async function AdminDashboard() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  const counts = await readAdminCounts(supabase as never, nowMs());
  return (
    <>
    <WorkNav area="admin" active="dashboard" />
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[880px] flex-col gap-5 p-5">
      <h1 className="text-2xl font-semibold tracking-tight">Admin dashboard</h1>
      <AdminCards counts={counts} />
    </main>
    </>
  );
}
