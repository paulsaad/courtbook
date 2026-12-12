import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { isMissingFunction } from "@/lib/missingFunction";
import NewClubForm from "../NewClubForm";
import WorkNav from "@/components/WorkNav";
import { STATE_LABEL } from "@/lib/club/onboarding";

/** D9 (approved 6 Dec): the clubs list and "new club", moved from /admin, which is now the dashboard. */
export default async function AdminClubs() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/clubs");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  const { data: clubs } = loaded(await supabase.from("clubs").select("id, name, slug, active, service_fee_usd, courts(count)").order("name"), "the clubs");
  // WS6 (0153): every club's onboarding at a glance (state, owner, what is missing); absent before 0153
  // a failed read is a failed page (W1), never an empty overview; only "not there yet" (before 0153) is shown as nothing
  const onbRes = await supabase.rpc("admin_clubs_onboarding");
  const onbRows = onbRes.error && isMissingFunction(onbRes.error) ? [] : loaded(onbRes, "the clubs").data ?? [];
  const onb = new Map((onbRows as { club_id: string; state: string; owner_count: number; missing_required: string | null; waiting_for_an_owner: string | null }[]).map((o) => [o.club_id, o]));
  return (
    <>
    <WorkNav area="admin" active="clubs" />
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5">
      <h1 className="text-2xl font-semibold tracking-tight">Clubs & Courts</h1>
      <ul className="divide-y divide-grid rounded-2xl border border-grid bg-white">
        {(clubs ?? []).map((c) => (
          <li key={c.id}>
            <Link href={`/admin/clubs/${c.slug}`} className="flex min-h-11 items-center justify-between px-4 py-3">
              <div>
                <div className="font-medium">{c.name}</div>
                <div className="text-sm text-muted">{((n) => `${n} ${n === 1 ? "court" : "courts"}`)((c.courts as unknown as { count: number }[])[0]?.count ?? 0)} · fee ${Number(c.service_fee_usd).toFixed(2)}{c.active ? "" : " · inactive"}</div>
              </div>
              {onb.get(c.id) && (
                <div className="ml-3 max-w-[50%] text-right text-xs">
                  <div className="font-semibold">{STATE_LABEL[onb.get(c.id)!.state] ?? onb.get(c.id)!.state}</div>
                  {onb.get(c.id)!.owner_count === 0 && <div className="text-sand-deep">No owner yet</div>}
                  {onb.get(c.id)!.missing_required && <div className="text-muted">Missing: {onb.get(c.id)!.missing_required}</div>}
                </div>
              )}
              <span className="text-muted" aria-hidden="true">›</span>
            </Link>
          </li>
        ))}
      </ul>
      <NewClubForm />
    </main>
    </>
  );
}
