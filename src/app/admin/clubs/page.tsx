import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import NewClubForm from "../NewClubForm";
import WorkNav from "@/components/WorkNav";

/** D9 (approved 6 Dec): the clubs list and "new club", moved from /admin, which is now the dashboard. */
export default async function AdminClubs() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin/clubs");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;
  const { data: clubs } = loaded(await supabase.from("clubs").select("id, name, slug, active, service_fee_usd, courts(count)").order("name"), "the clubs");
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
