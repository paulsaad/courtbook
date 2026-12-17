import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { nowMs } from "@/lib/time";
import { readAdminCounts } from "@/lib/adminCounts";
import AdminCards from "@/components/admin/AdminCards";
import WorkNav from "@/components/WorkNav";
import Link from "next/link";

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
      {/* 0154 (Paul's acceptance, 17 Dec): new club applications are the first thing an admin sees */}
      {!!counts.applications && (
        <Link href="/admin/applications?s=submitted" data-testid="applications-banner"
          className="flex items-center justify-between gap-3 rounded-2xl border-2 border-cedar bg-cedar/5 p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-turf">
          <span className="min-w-0">
            <span className="block text-lg font-semibold text-ink">{counts.applications === 1 ? "1 club application is waiting" : `${counts.applications} club applications are waiting`}</span>
            <span className="block text-sm text-muted">New clubs and ownership claims to review</span>
          </span>
          <span className="btn btn-primary shrink-0">Review</span>
        </Link>
      )}
      <AdminCards counts={counts} />
    </main>
    </>
  );
}
