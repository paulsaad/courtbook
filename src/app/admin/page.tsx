import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/load";
import { isMissingFunction } from "@/lib/missingFunction";
import { nowMs } from "@/lib/time";
import { backlogText, photoBacklog } from "@/lib/photoBacklog";
import NewClubForm from "./NewClubForm";
import WorkNav from "@/components/WorkNav";

export default async function AdminHome() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/admin");
  const { data: me } = loaded(await supabase.from("profiles").select("roles").eq("id", user.id).single(), "your profile");
  if (!me?.roles?.includes("admin")) return <main className="p-6">Admins only.</main>;

  // open reports and feedback (0074); before 0074 the function is missing and no count is shown
  const { data: open } = loaded(await supabase.rpc("admin_reports", { p_status: "open" }), "the reports");
  const openCount = Array.isArray(open) ? open.length : null;
  // 0111: the photo moderation backlog, for photo moderators only (counts; no player, no image). Before 0101/0111 the
  // functions are missing and nothing is shown; any other failure stops the page (W1), never "nothing waiting".
  const modRes = await supabase.rpc("is_photo_moderator");
  const isMod = !(modRes.error && isMissingFunction(modRes.error)) && loaded(modRes, "the photo queue").data === true;
  const queueRes = isMod ? await supabase.rpc("photo_review_queue") : null;
  const backlog = queueRes && !(queueRes.error && isMissingFunction(queueRes.error))
    ? photoBacklog((loaded(queueRes, "the photo queue").data ?? []) as { uploaded_at: string }[], nowMs()) : null;
  const { data: clubs } = loaded(await supabase.from("clubs").select("id, name, slug, active, service_fee_usd, courts(count)").order("name"), "the clubs");

  return (
    <>
    <WorkNav area="admin" active="clubs" />
    <main className="mx-auto flex min-h-screen max-w-md md:max-w-2xl lg:max-w-[720px] flex-col gap-5 p-5">
      <Link href="/" className="text-sm text-muted">‹ Home</Link>
      {backlog && (
        <Link href="/admin/photos" data-testid="photo-backlog"
          className={`rounded-2xl border px-4 py-3 text-sm ${backlog.late ? "border-danger/40 bg-red-50 text-danger" : backlog.count ? "border-grid bg-white" : "border-grid bg-white text-muted"}`}>
          {backlogText(backlog)}{backlog.late ? ". Over a day: please review" : ""} ›
        </Link>
      )}
      <h1 className="text-2xl font-semibold tracking-tight">Clubs</h1>
      <ul className="divide-y divide-grid rounded-2xl border border-grid bg-white">
        {(clubs ?? []).map((c) => (
          <li key={c.id}>
            <Link href={`/admin/clubs/${c.slug}`} className="flex items-center justify-between px-4 py-3">
              <div>
                <div className="font-medium">{c.name}</div>
                <div className="text-sm text-muted">{((n) => `${n} ${n === 1 ? "court" : "courts"}`)((c.courts as unknown as { count: number }[])[0]?.count ?? 0)} · fee ${Number(c.service_fee_usd).toFixed(2)}{c.active ? "" : " · inactive"}</div>
              </div>
              <span className="text-muted">›</span>
            </Link>
          </li>
        ))}
      </ul>
      <NewClubForm />
      <div className="flex gap-4">
        <Link href="/admin/payments" className="text-sm text-action underline">Payments</Link>
        <Link href="/admin/reports" className="text-sm text-action underline">Reports{openCount ? ` (${openCount} open)` : ""}</Link>
        <Link href="/admin/sports" className="text-sm text-action underline">Sports</Link>
      </div>
    </main>
    </>
  );
}
